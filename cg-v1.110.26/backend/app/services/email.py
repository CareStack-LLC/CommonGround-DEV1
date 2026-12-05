"""
Email notification service for transactional emails.

Delivery provider is configurable (settings.EMAIL_PROVIDER): Resend is the
default when RESEND_API_KEY is set; SendGrid remains supported. SendGrid
Marketing (contact lists) is independent of the transactional provider and
runs only when a SendGrid key + list ID are configured.

Uses Jinja2 templates for consistent, branded email rendering.
"""

import logging
from pathlib import Path
from typing import Optional, List, Dict, Any
from datetime import datetime, timedelta

from jinja2 import Environment, FileSystemLoader, select_autoescape

from app.core.config import settings
from app.templates.emails.images.email_icons import EMAIL_ICONS
from app.utils.sentry_helpers import capture_error

logger = logging.getLogger(__name__)

# Template directory
TEMPLATES_DIR = Path(__file__).parent.parent / "templates" / "emails"


class EmailService:
    """
    Service for sending transactional email notifications.

    In development mode (EMAIL_ENABLED=False), emails are logged to console.
    In production (EMAIL_ENABLED=True), emails are sent via the configured
    provider (Resend or SendGrid — see settings.EMAIL_PROVIDER).

    Uses Jinja2 templates from backend/app/templates/emails/ for rendering.
    """

    def __init__(self):
        """Initialize email service with Jinja2 environment."""
        self.enabled = settings.EMAIL_ENABLED
        self.from_email = settings.FROM_EMAIL
        self.from_name = getattr(settings, 'FROM_NAME', 'CommonGround')
        # SendGrid key also powers the (optional) marketing contact lists.
        self.api_key = settings.SENDGRID_API_KEY
        self.resend_api_key = getattr(settings, 'RESEND_API_KEY', None)
        self.frontend_url = getattr(settings, 'FRONTEND_URL', 'https://www.find-commonground.com')

        # Resolve transactional provider
        provider = (getattr(settings, 'EMAIL_PROVIDER', 'auto') or 'auto').lower()
        if provider == 'auto':
            provider = 'resend' if self.resend_api_key else 'sendgrid'
        self.provider = provider

        # Validate configuration
        provider_key = self.resend_api_key if self.provider == 'resend' else self.api_key
        if self.enabled and not provider_key:
            logger.warning(
                "EMAIL_ENABLED is True but no API key is set for provider "
                f"'{self.provider}' (need "
                f"{'RESEND_API_KEY' if self.provider == 'resend' else 'SENDGRID_API_KEY'}). "
                "Emails will be logged only."
            )
            self.enabled = False

        # Initialize Jinja2 environment
        self.jinja_env = Environment(
            loader=FileSystemLoader(str(TEMPLATES_DIR)),
            autoescape=select_autoescape(['html', 'xml']),
            trim_blocks=True,
            lstrip_blocks=True
        )

    def _render_template(self, template_path: str, context: Dict[str, Any]) -> str:
        """
        Render a Jinja2 email template with the given context.

        Args:
            template_path: Path to template relative to emails directory (e.g., 'onboarding/welcome.html')
            context: Dictionary of variables to pass to the template

        Returns:
            Rendered HTML string
        """
        # Always include icons in context
        context.setdefault('icons', EMAIL_ICONS)
        context.setdefault('frontend_url', self.frontend_url)
        context.setdefault('current_year', datetime.now().year)

        # UTM tracking for Google Analytics attribution
        campaign = template_path.replace('/', '_').replace('.html', '')
        context.setdefault('utm_params', f'utm_source=email&utm_medium=transactional&utm_campaign={campaign}')

        template = self.jinja_env.get_template(template_path)
        return template.render(**context)

    # ==================== Onboarding Emails ====================

    async def send_welcome_email(
        self,
        to_email: str,
        user_name: str,
        dashboard_url: Optional[str] = None
    ) -> bool:
        """
        Send welcome email to new users.

        Args:
            to_email: Recipient email
            user_name: User's name
            dashboard_url: Link to dashboard

        Returns:
            Success status
        """
        subject = "Welcome to CommonGround"

        html_body = self._render_template('onboarding/welcome.html', {
            'user_name': user_name,
            'dashboard_url': dashboard_url or f"{self.frontend_url}/dashboard"
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_getting_started_email(
        self,
        to_email: str,
        user_name: str,
        completed_steps: List[str],
        total_steps: int = 5,
        continue_url: Optional[str] = None
    ) -> bool:
        """
        Send getting started guide email.

        Args:
            to_email: Recipient email
            user_name: User's name
            completed_steps: List of completed step names
            total_steps: Total number of steps
            continue_url: Link to continue setup

        Returns:
            Success status
        """
        subject = "Complete Your CommonGround Setup"

        html_body = self._render_template('onboarding/getting_started.html', {
            'user_name': user_name,
            'completed_steps': completed_steps,
            'total_steps': total_steps,
            'progress_percent': int((len(completed_steps) / total_steps) * 100),
            'continue_url': continue_url or f"{self.frontend_url}/setup"
        })

        return await self._send_email(to_email, subject, html_body)

    # ==================== Invitation Emails ====================

    async def send_case_invitation(
        self,
        to_email: str,
        to_name: str,
        inviter_name: str,
        case_name: str,
        invitation_link: str,
        children_names: List[str]
    ) -> bool:
        """
        Send co-parent invitation email.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            inviter_name: Name of person sending invitation
            case_name: Name of the case/family file
            invitation_link: Link to accept invitation
            children_names: List of children's names

        Returns:
            Success status
        """
        subject = f"{inviter_name} invited you to collaborate on CommonGround"

        html_body = self._render_template('invitations/parent_invite.html', {
            'to_name': to_name,
            'inviter_name': inviter_name,
            'family_file_name': case_name,
            'accept_url': invitation_link,
            'invitation_link': invitation_link,
            'children_names': children_names,
            'expiry_days': 7
        })

        result = await self._send_email(to_email, subject, html_body, outbox_category="case_invitation")

        # Track invitee in SendGrid for pipeline visibility
        try:
            await self.add_marketing_contact(
                email=to_email,
                first_name=to_name.split()[0] if to_name else "",
                custom_fields={
                    "e1_T": "invitation_co_parent",   # signup_source
                    "e2_T": "parent",                  # user_type
                    "e6_T": "co_parent_invite",        # referral_source
                    "e7_T": "invited",                 # lifecycle_stage
                },
            )
        except Exception as e:
            logger.warning(f"Failed to track co-parent invitee {to_email} in SendGrid: {e}")

        return result

    async def send_professional_invitation(
        self,
        to_email: str,
        to_name: str,
        inviter_name: str,
        case_name: str,
        invitation_link: str,
        role: str,
        access_description: str,
        case_reference: Optional[str] = None
    ) -> bool:
        """
        Send professional (GAL/mediator/attorney) invitation email.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            inviter_name: Name of person sending invitation
            case_name: Name of the case
            invitation_link: Link to accept invitation
            role: Professional role (e.g., 'Guardian ad Litem', 'Mediator')
            access_description: Description of access level
            case_reference: Court case reference number

        Returns:
            Success status
        """
        subject = f"Professional Access Request - {case_name}"

        html_body = self._render_template('invitations/professional_invite.html', {
            'to_name': to_name,
            'inviter_name': inviter_name,
            'family_file_name': case_name,
            'invitation_link': invitation_link,
            'role': role,
            'access_description': access_description,
            'case_reference': case_reference,
            'expiry_days': 7
        })

        result = await self._send_email(to_email, subject, html_body, outbox_category="professional_invitation")

        # Track professional invitee in SendGrid
        try:
            pro_list_ids = []
            if settings.SENDGRID_PROFESSIONAL_LIST_ID:
                pro_list_ids = [settings.SENDGRID_PROFESSIONAL_LIST_ID]
            await self.add_marketing_contact(
                email=to_email,
                first_name=to_name.split()[0] if to_name else "",
                list_ids=pro_list_ids if pro_list_ids else None,
                custom_fields={
                    "e1_T": "invitation_professional",  # signup_source
                    "e2_T": "professional",              # user_type
                    "e3_T": role,                        # inquiry_type / role
                    "e6_T": "professional_invite",       # referral_source
                    "e7_T": "invited",                   # lifecycle_stage
                },
            )
        except Exception as e:
            logger.warning(f"Failed to track professional invitee {to_email} in SendGrid: {e}")

        return result

    async def send_circle_invitation(
        self,
        to_email: str,
        to_name: str,
        inviter_name: str,
        child_name: str,
        invitation_link: str,
        relationship: str
    ) -> bool:
        """
        Send My Circle invitation email.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            inviter_name: Name of parent sending invitation
            child_name: Name of the child
            invitation_link: Link to accept invitation
            relationship: Relationship to child (grandparent, aunt, etc.)

        Returns:
            Success status
        """
        subject = f"{inviter_name} invited you to connect with {child_name} on CommonGround"

        html_body = self._render_template('invitations/circle_invite.html', {
            'to_name': to_name,
            'inviter_name': inviter_name,
            'child_name': child_name,
            'invitation_link': invitation_link,
            'relationship': relationship,
            'expiry_days': 7
        })

        result = await self._send_email(to_email, subject, html_body, outbox_category="circle_invitation")

        # Track circle invitee in SendGrid
        try:
            await self.add_marketing_contact(
                email=to_email,
                first_name=to_name.split()[0] if to_name else "",
                custom_fields={
                    "e1_T": "invitation_circle",      # signup_source
                    "e2_T": "circle_member",           # user_type
                    "e6_T": "circle_invite",           # referral_source
                    "e7_T": "invited",                 # lifecycle_stage
                },
            )
        except Exception as e:
            logger.warning(f"Failed to track circle invitee {to_email} in SendGrid: {e}")

        return result

    # ==================== Notification Emails ====================

    async def send_message_notification(
        self,
        to_email: str,
        to_name: str,
        sender_name: str,
        case_name: str,
        message_preview: str,
        message_link: str,
        was_flagged: bool = False
    ) -> bool:
        """
        Send notification about new message.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            sender_name: Name of message sender
            case_name: Name of the case
            message_preview: First 100 chars of message
            message_link: Link to view message
            was_flagged: Whether ARIA flagged the message

        Returns:
            Success status
        """
        subject = f"New message from {sender_name}"

        html_body = self._render_template('notifications/message_received.html', {
            'to_name': to_name,
            'sender_name': sender_name,
            'family_file_name': case_name,
            'message_preview': message_preview,
            'message_url': message_link,
            'aria_flagged': was_flagged,
            'aria_reviewed': was_flagged,
            'sent_at': datetime.now().strftime('%B %d at %I:%M %p'),
            'sent_time': datetime.now().strftime('%B %d at %I:%M %p')
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_agreement_approval_needed(
        self,
        to_email: str,
        to_name: str,
        case_name: str,
        agreement_title: str,
        approval_link: str,
        other_parent_name: Optional[str] = None,
        sections_updated: Optional[List[str]] = None
    ) -> bool:
        """
        Send notification that agreement needs approval.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            case_name: Name of the case
            agreement_title: Title of the agreement
            approval_link: Link to review and approve
            other_parent_name: Name of other parent who updated
            sections_updated: List of updated section names

        Returns:
            Success status
        """
        subject = f"Agreement ready for your approval: {agreement_title}"

        html_body = self._render_template('notifications/agreement_approval.html', {
            'to_name': to_name,
            'family_file_name': case_name,
            'agreement_title': agreement_title,
            'review_url': approval_link,
            'requester_name': other_parent_name,
            'sections_updated': sections_updated,
            'deadline': (datetime.now() + timedelta(days=7)).strftime('%B %d, %Y')
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_agreement_finalized(
        self,
        to_email: str,
        to_name: str,
        case_name: str,
        agreement_title: str,
        agreement_url: str,
        parent_a_name: str,
        parent_b_name: str,
        effective_date: Optional[str] = None
    ) -> bool:
        """
        Send notification that agreement has been finalized.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            case_name: Name of the case
            agreement_title: Title of the agreement
            agreement_url: Link to view agreement
            parent_a_name: Name of parent A
            parent_b_name: Name of parent B
            effective_date: When agreement takes effect

        Returns:
            Success status
        """
        subject = f"Agreement Finalized: {agreement_title}"

        html_body = self._render_template('notifications/agreement_finalized.html', {
            'to_name': to_name,
            'family_file_name': case_name,
            'agreement_title': agreement_title,
            'view_url': agreement_url,
            'agreement_url': agreement_url,
            'parent_a_name': parent_a_name,
            'parent_b_name': parent_b_name,
            'effective_date': effective_date or 'Immediately'
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_exchange_reminder(
        self,
        to_email: str,
        to_name: str,
        event_title: str,
        event_time: datetime,
        location: str,
        children_names: List[str],
        hours_before: int = 24,
        exchange_url: Optional[str] = None,
        location_url: Optional[str] = None
    ) -> bool:
        """
        Send reminder about upcoming exchange.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            event_title: Title of the event
            event_time: Time of the exchange
            location: Exchange location
            children_names: List of children involved
            hours_before: How many hours before (for subject)
            exchange_url: Link to view exchange details
            location_url: Map link for location

        Returns:
            Success status
        """
        time_label = "tomorrow" if hours_before >= 24 else f"in {hours_before} hours"
        subject = f"Reminder: Exchange {time_label}"

        html_body = self._render_template('notifications/exchange_reminder.html', {
            'to_name': to_name,
            'time_label': time_label,
            'exchange_date': event_time.strftime('%A, %B %d, %Y'),
            'exchange_time': event_time.strftime('%I:%M %p'),
            'location': location,
            'location_url': location_url,
            'children_names': children_names,
            'exchange_url': exchange_url or f"{self.frontend_url}/schedule"
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_kidcoms_call_notification(
        self,
        to_email: str,
        to_name: str,
        caller_name: str,
        child_name: str,
        call_link: str,
        caller_relationship: Optional[str] = None
    ) -> bool:
        """
        Send notification about incoming KidComs call.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            caller_name: Name of person calling
            child_name: Name of child involved
            call_link: Link to join call
            caller_relationship: Relationship to child

        Returns:
            Success status
        """
        subject = f"{caller_name} is calling on CommonGround"

        html_body = self._render_template('notifications/kidcoms_call.html', {
            'to_name': to_name,
            'caller_name': caller_name,
            'child_name': child_name,
            'join_url': call_link,
            'call_url': call_link,
            'caller_relationship': caller_relationship
        })

        return await self._send_email(to_email, subject, html_body, outbox_category="kidcoms_call")

    # ==================== Report Emails ====================

    async def send_report_ready(
        self,
        to_email: str,
        to_name: str,
        report_type: str,
        date_range: str,
        family_file_name: str,
        download_url: str,
        highlights: Optional[List[Dict[str, str]]] = None,
        expiry_date: Optional[str] = None
    ) -> bool:
        """
        Send notification that a report is ready for download.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            report_type: Type of report (e.g., 'Custody Time', 'Communication')
            date_range: Date range covered
            family_file_name: Name of family file
            download_url: Link to download report
            highlights: List of dicts with 'label' and 'value' keys
            expiry_date: When download link expires

        Returns:
            Success status
        """
        subject = f"Your {report_type} Report is Ready"

        html_body = self._render_template('reports/report_ready.html', {
            'to_name': to_name,
            'report_type': report_type,
            'report_title': f"{report_type} Report",
            'period': date_range,
            'date_range': date_range,
            'family_file_name': family_file_name,
            'view_url': download_url,
            'download_url': download_url,
            'highlights': highlights,
            'expiry_date': expiry_date
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_compliance_report(
        self,
        to_email: str,
        to_name: str,
        case_name: str,
        on_time_rate: float,
        total_exchanges: int,
        report_link: str,
        month_name: Optional[str] = None,
        year: Optional[int] = None,
        on_time_count: Optional[int] = None,
        completed_exchanges: Optional[int] = None,
        missed_exchanges: Optional[int] = None,
        gps_verified_count: Optional[int] = None,
        message_count: Optional[int] = None
    ) -> bool:
        """
        Send monthly compliance report.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            case_name: Name of the case
            on_time_rate: Percentage on-time in [0, 100] per ADR-001
            total_exchanges: Total number of exchanges
            report_link: Link to full report
            month_name: Month name for report
            year: Year for report
            on_time_count: Number of on-time exchanges
            completed_exchanges: Number of completed exchanges
            missed_exchanges: Number of missed exchanges
            gps_verified_count: Number of GPS verified check-ins
            message_count: Number of messages exchanged

        Returns:
            Success status
        """
        now = datetime.now()
        subject = f"Monthly Compliance Report - {case_name}"

        # Rates are 0-100 on the wire per ADR-001 (previously this code
        # multiplied by 100 while callers also passed 0-100, producing
        # "9450% on time" in the rendered email).
        html_body = self._render_template('reports/compliance_monthly.html', {
            'to_name': to_name,
            'family_file_name': case_name,
            'compliance_rate': int(on_time_rate),
            'total_exchanges': total_exchanges,
            'full_report_url': report_link,
            'month_name': month_name or now.strftime('%B'),
            'year': year or now.year,
            'on_time_count': on_time_count or int(total_exchanges * on_time_rate / 100),
            'completed_exchanges': completed_exchanges or total_exchanges,
            'missed_exchanges': missed_exchanges or 0,
            'gps_verified_count': gps_verified_count or 0,
            'message_count': message_count or 0
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_monthly_report(
        self,
        to_email: str,
        to_name: str,
        month_name: str,
        year: int,
        family_file_name: str,
        compliance_rate: float,
        total_exchanges: int,
        on_time_count: int,
        completed_exchanges: int,
        missed_exchanges: int,
        gps_verified_count: int,
        message_count: int,
        full_report_url: str,
    ) -> bool:
        """
        Send monthly parent report email notification.

        Uses the compliance_monthly.html email template to notify parents
        that their comprehensive monthly report is ready.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            month_name: Month name (e.g. "January")
            year: Year (e.g. 2026)
            family_file_name: Name of the family file
            compliance_rate: Overall compliance percentage (0-100)
            total_exchanges: Total exchanges in the month
            on_time_count: Number of on-time/completed exchanges
            completed_exchanges: Number of completed exchanges
            missed_exchanges: Number of missed exchanges
            gps_verified_count: Number of GPS verified check-ins
            message_count: Number of messages exchanged
            full_report_url: Link to download/view the full PDF report

        Returns:
            Success status
        """
        subject = f"Your Monthly Report is Ready - {month_name} {year}"

        html_body = self._render_template('reports/compliance_monthly.html', {
            'to_name': to_name,
            'family_file_name': family_file_name,
            'compliance_rate': int(compliance_rate),
            'total_exchanges': total_exchanges,
            'full_report_url': full_report_url,
            'month_name': month_name,
            'year': year,
            'on_time_count': on_time_count,
            'completed_exchanges': completed_exchanges,
            'missed_exchanges': missed_exchanges,
            'gps_verified_count': gps_verified_count,
            'message_count': message_count,
        })

        return await self._send_email(to_email, subject, html_body)

    # ==================== ClearFund Emails ====================

    async def send_expense_request(
        self,
        to_email: str,
        to_name: str,
        requester_name: str,
        expense_title: str,
        expense_category: str,
        total_amount: float,
        your_share: float,
        your_percentage: int,
        approve_url: str,
        expense_description: Optional[str] = None,
        receipt_attached: bool = False,
        children_names: Optional[List[str]] = None,
        deadline: Optional[str] = None
    ) -> bool:
        """
        Send expense request notification.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            requester_name: Name of person requesting
            expense_title: Title/description of expense
            expense_category: Category (medical, education, etc.)
            total_amount: Total expense amount
            your_share: Recipient's share to pay
            your_percentage: Recipient's percentage
            approve_url: Link to approve/review
            expense_description: Detailed description
            receipt_attached: Whether receipt was attached
            children_names: Children this expense is for
            deadline: Response deadline

        Returns:
            Success status
        """
        subject = f"Expense Request: {expense_title}"

        html_body = self._render_template('clearfund/expense_request.html', {
            'to_name': to_name,
            'requester_name': requester_name,
            'expense_title': expense_title,
            'expense_category': expense_category,
            'total_amount': total_amount,
            'your_share': your_share,
            'your_percentage': your_percentage,
            'approve_url': approve_url,
            'expense_description': expense_description,
            'receipt_attached': receipt_attached,
            'children_names': children_names,
            'deadline': deadline
        })

        return await self._send_email(to_email, subject, html_body, outbox_category="expense_request")

    async def send_expense_approved(
        self,
        to_email: str,
        to_name: str,
        expense_title: str,
        expense_category: str,
        total_amount: float,
        approver_name: str,
        approved_date: str,
        expense_url: str,
        parent_a_name: str,
        parent_a_amount: float,
        parent_a_percentage: int,
        parent_b_name: str,
        parent_b_amount: float,
        parent_b_percentage: int,
        receipt_url: Optional[str] = None
    ) -> bool:
        """
        Send expense approval notification.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            expense_title: Title of expense
            expense_category: Category
            total_amount: Total amount
            approver_name: Who approved
            approved_date: When approved
            expense_url: Link to expense details
            parent_a_name: Parent A name
            parent_a_amount: Parent A share
            parent_a_percentage: Parent A percentage
            parent_b_name: Parent B name
            parent_b_amount: Parent B share
            parent_b_percentage: Parent B percentage
            receipt_url: Link to receipt

        Returns:
            Success status
        """
        subject = f"Expense Approved: {expense_title}"

        html_body = self._render_template('clearfund/expense_approved.html', {
            'to_name': to_name,
            'expense_title': expense_title,
            'expense_category': expense_category,
            'amount': f"${total_amount:.2f}",
            'total_amount': total_amount,
            'approved_by': approver_name,
            'approver_name': approver_name,
            'approved_date': approved_date,
            'view_url': expense_url,
            'expense_url': expense_url,
            'parent_a_name': parent_a_name,
            'parent_a_amount': parent_a_amount,
            'parent_a_percentage': parent_a_percentage,
            'parent_b_name': parent_b_name,
            'parent_b_amount': parent_b_amount,
            'parent_b_percentage': parent_b_percentage,
            'receipt_url': receipt_url
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_payment_reminder(
        self,
        to_email: str,
        to_name: str,
        amount_due: float,
        due_date: str,
        payment_url: str,
        is_overdue: bool = False,
        outstanding_items: Optional[List[Dict[str, Any]]] = None
    ) -> bool:
        """
        Send payment reminder notification.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            amount_due: Total amount due
            due_date: Payment due date
            payment_url: Link to make payment
            is_overdue: Whether payment is past due
            outstanding_items: List of outstanding expenses

        Returns:
            Success status
        """
        subject = f"Payment Reminder: ${amount_due:.2f} Due"
        if is_overdue:
            subject = f"Overdue Payment: ${amount_due:.2f}"

        html_body = self._render_template('clearfund/payment_reminder.html', {
            'to_name': to_name,
            'expense_title': 'Outstanding Balance',
            'amount_due': amount_due,
            'due_date': due_date,
            'pay_url': payment_url,
            'payment_url': payment_url,
            'is_overdue': is_overdue,
            'outstanding_items': outstanding_items or []
        })

        return await self._send_email(to_email, subject, html_body)

    # ==================== Attorney-Branded Invitation Emails (GTM Fix #1) ====================

    async def send_attorney_case_invitation(
        self,
        to_email: str,
        to_name: str,
        inviter_name: str,
        family_file_title: str,
        magic_link: str,
        children_names: List[str],
        attorney_name: Optional[str] = None,
        attorney_firm: Optional[str] = None,
        from_name_override: Optional[str] = None,
        is_resend: bool = False,
    ) -> Optional[str]:
        """
        Send attorney-branded case invitation with magic link.

        Fix #1: Attorney name shows in From field for 70%+ open rates.
        Fix #2: Magic link for one-tap activation.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            inviter_name: Attorney or parent name
            family_file_title: Family file title
            magic_link: One-tap activation URL
            children_names: Children's names
            attorney_name: Attorney name for branding
            attorney_firm: Attorney firm for branding
            from_name_override: Custom From Name for SendGrid
            is_resend: Whether this is a follow-up resend

        Returns:
            SendGrid message ID for tracking, or None
        """
        if is_resend:
            subject = f"Reminder: {inviter_name} is waiting for you on CommonGround"
        elif attorney_name:
            subject = f"{attorney_name} has set up CommonGround for your family"
        else:
            subject = f"{inviter_name} invited you to CommonGround"

        html_body = self._render_template('invitations/attorney_invite.html', {
            'to_name': to_name,
            'inviter_name': inviter_name,
            'magic_link': magic_link,
            'children_names': children_names,
            'attorney_name': attorney_name,
            'attorney_firm': attorney_firm,
            'resend_note': is_resend,
        })

        result = await self._send_email(
            to_email,
            subject,
            html_body,
            from_name_override=from_name_override,
            outbox_category="attorney_case_invitation",
        )

        # Track attorney-invited parent in SendGrid
        try:
            await self.add_marketing_contact(
                email=to_email,
                first_name=to_name.split()[0] if to_name else "",
                custom_fields={
                    "e1_T": "invitation_attorney",     # signup_source
                    "e2_T": "parent",                   # user_type
                    "e5_T": attorney_firm or "",         # firm_or_org
                    "e6_T": "attorney_invite",          # referral_source
                    "e7_T": "invited",                  # lifecycle_stage
                },
            )
        except Exception as e:
            logger.warning(f"Failed to track attorney invitee {to_email} in SendGrid: {e}")

        return result

    # ==================== Auth Emails ====================

    async def send_security_alert(
        self,
        to_email: str,
        to_name: str,
        alert_type: str,
        alert_message: str,
        secure_account_url: str,
        event_timestamp: str,
        device_info: Optional[str] = None,
        location: Optional[str] = None,
        ip_address: Optional[str] = None,
        is_critical: bool = False,
        alert_description: Optional[str] = None
    ) -> bool:
        """
        Send security alert notification.

        Args:
            to_email: Recipient email
            to_name: Recipient name
            alert_type: Type of alert (new login, password change, etc.)
            alert_message: Detailed alert message
            secure_account_url: Link to secure account
            event_timestamp: When event occurred
            device_info: Device information
            location: Geographic location
            ip_address: IP address
            is_critical: Whether alert is critical
            alert_description: Short description for intro

        Returns:
            Success status
        """
        subject = f"Security Alert: {alert_type}"

        html_body = self._render_template('auth/security_alert.html', {
            'to_name': to_name,
            'alert_type': alert_type,
            'alert_message': alert_message,
            'secure_account_url': secure_account_url,
            'event_timestamp': event_timestamp,
            'device_info': device_info,
            'location': location,
            'ip_address': ip_address,
            'is_critical': is_critical,
            'alert_description': alert_description
        })

        return await self._send_email(to_email, subject, html_body, outbox_category="security_alert")

    async def send_password_reset(
        self,
        to_email: str,
        to_name: str,
        reset_link: str
    ) -> bool:
        """Send password reset email with 1-hour expiry."""
        subject = "Reset Your CommonGround Password"
        html_body = self._render_template('auth/password_reset.html', {
            'to_name': to_name,
            'reset_link': reset_link,
        })
        return await self._send_email(to_email, subject, html_body)

    # ==================== Marketing Emails ====================

    async def send_newsletter_welcome(self, to_email: str, to_name: str = "there") -> bool:
        """Send welcome email to new newsletter subscriber."""
        subject = "Welcome to the CommonGround Newsletter!"
        html_body = self._render_template('marketing/newsletter_welcome.html', {
            'to_name': to_name,
        })
        return await self._send_email(to_email, subject, html_body)

    async def send_contact_form_notification(
        self,
        name: str,
        email: str,
        inquiry_type: str,
        subject: Optional[str],
        message: str,
        internal_email: str,
    ) -> bool:
        """Send contact form contents to the appropriate internal team email."""
        email_subject = f"Contact Form: {subject or inquiry_type.capitalize() + ' Inquiry'} from {name}"
        html_body = self._render_template('marketing/contact_internal.html', {
            'from_name': name,
            'from_email': email,
            'name': name,
            'email': email,
            'inquiry_type': inquiry_type,
            'subject': subject,
            'message': message,
            'submitted_at': datetime.now().strftime('%B %d, %Y at %I:%M %p'),
        })
        return await self._send_email(internal_email, email_subject, html_body)

    async def send_contact_form_confirmation(self, to_email: str, name: str) -> bool:
        """Send confirmation email to contact form submitter."""
        subject = "We received your message — CommonGround"
        html_body = self._render_template('marketing/contact_confirmation.html', {
            'name': name,
        })
        return await self._send_email(to_email, subject, html_body)

    async def add_marketing_contact(
        self,
        email: str,
        first_name: str = "",
        last_name: str = "",
        list_ids: Optional[List[str]] = None,
        custom_fields: Optional[Dict[str, Any]] = None,
    ) -> bool:
        """
        Add a contact to SendGrid Marketing Contacts.

        Uses the SendGrid v3 Marketing Contacts API to add/upsert a contact,
        optionally assigning them to a list and setting custom fields.

        Args:
            email: Contact email address
            first_name: Contact first name (optional)
            last_name: Contact last name (optional)
            list_ids: List of SendGrid list IDs to add the contact to
            custom_fields: Dict of custom field IDs to values

        Returns:
            True if the contact was added successfully
        """
        if not self.enabled or not self.api_key:
            logger.info(f"[MARKETING DEV MODE] Would add contact: {email} (first_name={first_name})")
            return True

        try:
            import httpx

            contact_data: Dict[str, Any] = {"email": email}
            if first_name:
                contact_data["first_name"] = first_name
            if last_name:
                contact_data["last_name"] = last_name
            if custom_fields:
                contact_data["custom_fields"] = custom_fields

            payload: Dict[str, Any] = {"contacts": [contact_data]}
            if list_ids:
                payload["list_ids"] = list_ids

            async with httpx.AsyncClient() as client:
                resp = await client.put(
                    "https://api.sendgrid.com/v3/marketing/contacts",
                    headers={
                        "Authorization": f"Bearer {self.api_key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                    timeout=10.0,
                )

            if resp.status_code in [200, 201, 202]:
                logger.info(f"Marketing contact added: {email}")
                return True

            # SendGrid rejects with 400 "invalid custom field names" when
            # the caller passes custom fields (e1_T, e2_T, etc.) that don't
            # exist in the account's custom-fields schema. The core contact
            # add (email + first/last name + list assignment) would succeed
            # without them — so retry once, dropping the custom fields, so
            # signups actually land in the Marketing Contacts list. The
            # custom fields can be wired later via the SendGrid dashboard
            # and this retry becomes a no-op.
            if (
                resp.status_code == 400
                and custom_fields
                and "custom_field" in resp.text.lower()
            ):
                logger.warning(
                    f"SendGrid rejected custom_fields for {email} "
                    f"({resp.text[:120]}); retrying without them."
                )
                contact_data.pop("custom_fields", None)
                async with httpx.AsyncClient() as retry_client:
                    retry_resp = await retry_client.put(
                        "https://api.sendgrid.com/v3/marketing/contacts",
                        headers={
                            "Authorization": f"Bearer {self.api_key}",
                            "Content-Type": "application/json",
                        },
                        json={"contacts": [contact_data], **({"list_ids": list_ids} if list_ids else {})},
                        timeout=10.0,
                    )
                if retry_resp.status_code in [200, 201, 202]:
                    logger.info(f"Marketing contact added (without custom_fields): {email}")
                    return True
                logger.error(
                    f"SendGrid Marketing Contacts retry also failed: "
                    f"{retry_resp.status_code} {retry_resp.text[:160]}"
                )
                return False

            logger.error(f"SendGrid Marketing Contacts returned {resp.status_code}: {resp.text}")
            return False

        except ImportError:
            logger.error("httpx not installed. Run: pip install httpx")
            return False
        except Exception as e:
            logger.error(f"Failed to add marketing contact {email}: {str(e)}")
            capture_error(e)
            return False

    async def send_early_adopter_welcome(self, to_email: str, to_name: str = "there") -> bool:
        """Send welcome email to early adopter signup."""
        subject = "You're on the Early Adopter List! — CommonGround"
        html_body = self._render_template('marketing/early_adopter_welcome.html', {
            'to_name': to_name,
        })
        return await self._send_email(to_email, subject, html_body)

    async def send_growth_notification(
        self,
        event_type: str,
        email: str,
        name: str = "",
        details: Optional[Dict[str, str]] = None,
    ) -> bool:
        """
        Send internal notification to the growth team for key lead/user events.

        Args:
            event_type: Event label (e.g., "New Registration", "Early Adopter Signup")
            email: The lead/user's email
            name: The lead/user's name
            details: Additional key-value pairs to display (role, source, firm, etc.)
        """
        subject = f"Growth Alert: {event_type} — {name or email}"
        html_body = self._render_template('marketing/growth_notification.html', {
            'event_type': event_type,
            'name': name or "Not provided",
            'email': email,
            'details': details or {},
            'submitted_at': datetime.now().strftime('%B %d, %Y at %I:%M %p'),
        })
        return await self._send_email("growth@find-commonground.com", subject, html_body)

    # ==================== System Notification Emails ====================

    async def send_generic_notification(
        self,
        to_email: str,
        to_name: str,
        subject: str,
        message: str,
        cta_url: Optional[str] = None,
        cta_text: str = "View Details",
        title: Optional[str] = None,
    ) -> bool:
        """Send a generic notification email with optional CTA."""
        html_body = self._render_template('notifications/generic_notification.html', {
            'to_name': to_name,
            'title': title or subject,
            'message': message,
            'cta_url': cta_url,
            'cta_text': cta_text,
        })
        return await self._send_email(to_email, subject, html_body)

    async def send_subscription_activated(
        self,
        to_email: str,
        to_name: str,
        plan_name: str,
        features: Optional[List[str]] = None,
    ) -> bool:
        """Send subscription activation confirmation."""
        subject = f"Your {plan_name} plan is active!"
        html_body = self._render_template('notifications/subscription_activated.html', {
            'to_name': to_name,
            'plan_name': plan_name,
            'features': features or [],
            'manage_url': f"{self.frontend_url}/settings/subscription",
            'dashboard_url': f"{self.frontend_url}/dashboard",
        })
        return await self._send_email(to_email, subject, html_body)

    async def send_subscription_cancelled(
        self,
        to_email: str,
        to_name: str,
        plan_name: str,
        end_date: str,
    ) -> bool:
        """Send subscription cancellation confirmation."""
        subject = "Your CommonGround subscription has been cancelled"
        html_body = self._render_template('notifications/subscription_cancelled.html', {
            'to_name': to_name,
            'plan_name': plan_name,
            'end_date': end_date,
            'reactivate_url': f"{self.frontend_url}/settings/subscription",
            'resubscribe_url': f"{self.frontend_url}/settings/subscription",
        })
        return await self._send_email(to_email, subject, html_body)

    async def send_payment_failed(
        self,
        to_email: str,
        to_name: str,
        plan_name: str,
        retry_url: Optional[str] = None,
    ) -> bool:
        """Send payment failure notification."""
        subject = "Action needed: Payment issue with your CommonGround subscription"
        html_body = self._render_template('notifications/payment_failed.html', {
            'to_name': to_name,
            'plan_name': plan_name,
            'amount': '',
            'next_attempt_date': '',
            'retry_url': retry_url or f"{self.frontend_url}/settings/billing",
        })
        return await self._send_email(to_email, subject, html_body)

    async def send_aria_intervention(
        self,
        to_email: str,
        to_name: str,
        category: str,
        suggestion: Optional[str] = None,
        conversation_url: Optional[str] = None,
    ) -> bool:
        """Send ARIA intervention notification when a message is flagged."""
        subject = "ARIA flagged a message in your conversation"
        html_body = self._render_template('notifications/aria_intervention.html', {
            'to_name': to_name,
            'flagged_reason': category,
            'category': category,
            'suggestion': suggestion,
            'review_url': conversation_url or f"{self.frontend_url}/messages",
            'conversation_url': conversation_url or f"{self.frontend_url}/messages",
        })
        return await self._send_email(to_email, subject, html_body, outbox_category="aria_intervention")

    async def send_event_created(
        self,
        to_email: str,
        to_name: str,
        event_title: str,
        event_date: str,
        event_time: Optional[str] = None,
        creator_name: Optional[str] = None,
    ) -> bool:
        """Send notification when a new shared calendar event is created."""
        subject = f"New event: {event_title}"
        html_body = self._render_template('notifications/event_created.html', {
            'to_name': to_name,
            'event_title': event_title,
            'event_date': event_date,
            'event_time': event_time,
            'created_by': creator_name,
            'creator_name': creator_name,
            'calendar_url': f"{self.frontend_url}/calendar",
        })
        return await self._send_email(to_email, subject, html_body)

    async def send_agreement_expiring(
        self,
        to_email: str,
        to_name: str,
        agreement_name: str,
        expiry_date: str,
        days_remaining: int,
    ) -> bool:
        """Send notification when an agreement is approaching its expiry date."""
        subject = f"Your agreement expires in {days_remaining} days"
        html_body = self._render_template('notifications/agreement_expiring.html', {
            'to_name': to_name,
            'agreement_title': agreement_name,
            'agreement_name': agreement_name,
            'expiry_date': expiry_date,
            'days_remaining': days_remaining,
            'renew_url': f"{self.frontend_url}/agreements",
            'agreement_url': f"{self.frontend_url}/agreements",
        })
        return await self._send_email(to_email, subject, html_body)

    async def send_professional_report_delivered(
        self,
        to_email: str,
        to_name: str,
        report_type: str,
        family_name: str,
        download_url: str,
        generated_date: Optional[str] = None,
    ) -> bool:
        """Send notification when a professional report is ready for download."""
        subject = f"Your {report_type} report is ready"
        html_body = self._render_template('reports/professional_report.html', {
            'to_name': to_name,
            'report_type': report_type,
            'report_title': f"{report_type} Report",
            'family_name': family_name,
            'case_reference': '',
            'professional_name': to_name,
            'view_url': download_url,
            'download_url': download_url,
            'generated_date': generated_date or datetime.now().strftime('%B %d, %Y'),
        })
        return await self._send_email(to_email, subject, html_body)

    # ==================== Internal Methods ====================

    async def _send_email(
        self,
        to_email: str,
        subject: str,
        html_body: str,
        text_body: Optional[str] = None,
        from_name_override: Optional[str] = None,
        _retry_count: int = 0,
        outbox_category: Optional[str] = None,
    ) -> Optional[str]:
        """
        Send email via the configured provider, or log in development mode.

        Includes retry logic (up to 2 retries with exponential backoff)
        and Sentry error tracking for production monitoring.

        Args:
            to_email: Recipient email
            subject: Email subject
            html_body: HTML email body
            text_body: Plain text fallback (auto-generated if not provided)
            from_name_override: Custom From Name (e.g., "Jane Smith via CommonGround")
            outbox_category: When set, the email is critical — on final
                failure it is persisted to email_outbox and re-sent by the
                scheduler dispatcher instead of being silently dropped.

        Returns:
            Provider message ID for tracking, or None on failure
        """
        import asyncio
        MAX_RETRIES = 2
        sender_name = from_name_override or self.from_name

        # Development mode - log to console
        if not self.enabled:
            logger.info(f"[EMAIL DEV MODE] To: {to_email} | Subject: {subject}")
            return None

        # Production mode - single delivery attempt via configured provider;
        # retry/backoff/outbox semantics are shared across providers here.
        try:
            msg_id, failure = await self._deliver_once(
                to_email, subject, html_body, text_body, sender_name
            )

            if failure is None:
                logger.info(f"Email sent to {to_email}: {subject}")
                # Track success metric
                try:
                    from app.utils.sentry_helpers import metric_increment
                    metric_increment("email.sent", tags={"subject_prefix": subject[:30]})
                except Exception:
                    pass
                return msg_id

            error_desc, retryable = failure
            logger.warning(f"{error_desc} for {to_email}")
            if retryable and _retry_count < MAX_RETRIES:
                await asyncio.sleep(2 ** (_retry_count + 1))  # 2s, 4s backoff
                return await self._send_email(
                    to_email, subject, html_body, text_body,
                    from_name_override, _retry_count + 1,
                    outbox_category=outbox_category,
                )
            await self._spill_to_outbox(
                to_email, subject, html_body, from_name_override,
                outbox_category, error_desc,
            )
            return None

        except ImportError:
            logger.error("SendGrid library not installed. Run: pip install sendgrid")
            return None
        except Exception as e:
            # SendGrid raises on HTTP errors (e.g. 401 "Maximum credits
            # exceeded"). Retry only transient failures, and report to Sentry
            # once, when we give up: this path used to log + capture twice per
            # attempt and retry permanent 4xx errors, ~9 events per email.
            status_code = getattr(e, "status_code", None)
            transient = status_code is None or status_code == 429 or status_code >= 500
            if transient and _retry_count < MAX_RETRIES:
                logger.warning(
                    "Email to %s failed (attempt %d), retrying: %s",
                    to_email, _retry_count + 1, e,
                )
                await asyncio.sleep(2 ** (_retry_count + 1))
                return await self._send_email(
                    to_email, subject, html_body, text_body,
                    from_name_override, _retry_count + 1,
                    outbox_category=outbox_category,
                )

            logger.warning("Failed to send email to %s: %s", to_email, e)
            capture_error(e, tags={"service": "email", "status_code": str(status_code)})
            try:
                from app.utils.sentry_helpers import metric_increment
                metric_increment("email.failed", tags={"error": type(e).__name__})
            except Exception:
                pass
            await self._spill_to_outbox(
                to_email, subject, html_body, from_name_override,
                outbox_category, str(e),
            )
            return None

    async def _deliver_once(
        self,
        to_email: str,
        subject: str,
        html_body: str,
        text_body: Optional[str],
        sender_name: str,
    ) -> tuple:
        """One delivery attempt via the configured provider.

        Returns (message_id, None) on success, or
        (None, (error_description, retryable)) on a non-exception failure.
        Provider/network exceptions propagate to _send_email's handler.
        """
        if self.provider == "resend":
            import httpx

            payload: Dict[str, Any] = {
                "from": f"{sender_name} <{self.from_email}>",
                "to": [to_email],
                "subject": subject,
                "html": html_body,
            }
            if text_body:
                payload["text"] = text_body

            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {self.resend_api_key}"},
                    json=payload,
                )

            if resp.status_code in (200, 201):
                return resp.json().get("id"), None
            # 429 (rate limit) and 5xx are transient; 4xx are not.
            retryable = resp.status_code == 429 or resp.status_code >= 500
            return None, (
                f"Resend status {resp.status_code}: {resp.text[:200]}",
                retryable,
            )

        # SendGrid (legacy provider)
        from sendgrid import SendGridAPIClient
        from sendgrid.helpers.mail import Mail, Email, To, Content

        message = Mail(
            from_email=Email(self.from_email, sender_name),
            to_emails=To(to_email),
            subject=subject,
            html_content=Content("text/html", html_body)
        )

        sg = SendGridAPIClient(self.api_key)
        response = sg.send(message)

        if response.status_code in [200, 201, 202]:
            return response.headers.get("X-Message-Id"), None
        return None, (
            f"SendGrid status {response.status_code}",
            response.status_code >= 500,
        )

    async def _spill_to_outbox(
        self,
        to_email: str,
        subject: str,
        html_body: str,
        from_name_override: Optional[str],
        category: Optional[str],
        error: str,
    ) -> None:
        """Persist a critical email that exhausted in-process retries.

        No-op for un-tagged (non-critical) emails. Opens its own session —
        callers may be outside any request/transaction context.
        """
        if not category:
            return
        try:
            from datetime import timedelta

            from app.core.database import AsyncSessionLocal
            from app.models.email_outbox import EmailOutbox

            async with AsyncSessionLocal() as db:
                db.add(EmailOutbox(
                    to_email=to_email,
                    subject=subject,
                    html_body=html_body,
                    from_name_override=from_name_override,
                    category=category,
                    status="pending",
                    attempts=0,
                    next_attempt_at=datetime.utcnow() + timedelta(minutes=5),
                    last_error=error[:2000] if error else None,
                ))
                await db.commit()
            logger.warning(
                "Email to %s (%s) spilled to outbox after send failure", to_email, category
            )
        except Exception as outbox_exc:
            logger.error("Failed to spill email to outbox for %s: %s", to_email, outbox_exc)
            capture_error(outbox_exc)


    # ==================== Bug Hunt Tester Emails ====================

    async def send_bug_hunt_tester_assignment(
        self,
        to_email: str,
        tester_name: str,
        cohort_name: str,
        cohort_description: Optional[str],
        test_instructions: Optional[str],
        family_name: str,
        parent_a_email: str,
        parent_a_password: str,
        parent_a_name: str,
        parent_b_email: str,
        parent_b_password: str,
        parent_b_name: str,
        children_names: List[str],
        magic_link: str,
        expiry_days: int = 7,
    ) -> bool:
        """
        Send bug hunt tester assignment email with credentials and magic link.

        Args:
            to_email: Tester's email address
            tester_name: Tester's name
            cohort_name: Bug hunt cohort name
            cohort_description: Bug hunt description
            test_instructions: Testing instructions
            family_name: Test family display name
            parent_a_email/password/name: Parent A credentials
            parent_b_email/password/name: Parent B credentials
            children_names: List of child names
            magic_link: URL to the public tester page
            expiry_days: Token expiry in days

        Returns:
            Success status
        """
        subject = f"Bug Hunt Assignment: {cohort_name}"

        html_body = self._render_template('bug_hunt/tester_assignment.html', {
            'tester_name': tester_name,
            'cohort_name': cohort_name,
            'cohort_description': cohort_description,
            'test_instructions': test_instructions,
            'family_name': family_name,
            'parent_a_email': parent_a_email,
            'parent_a_password': parent_a_password,
            'parent_a_name': parent_a_name,
            'parent_b_email': parent_b_email,
            'parent_b_password': parent_b_password,
            'parent_b_name': parent_b_name,
            'children_names': children_names,
            'magic_link': magic_link,
            'expiry_days': expiry_days,
        })

        return await self._send_email(to_email, subject, html_body)

    async def send_bug_hunt_reminder(
        self,
        to_email: str,
        tester_name: str,
        cohort_name: str,
        magic_link: str,
        days_remaining: int,
    ) -> bool:
        """
        Send a reminder email to a bug hunt tester.

        Args:
            to_email: Tester's email address
            tester_name: Tester's name
            cohort_name: Bug hunt cohort name
            magic_link: URL to the public tester page
            days_remaining: Days until token expires

        Returns:
            Success status
        """
        subject = f"Reminder: Your Bug Hunt session for {cohort_name} is waiting"

        html_body = self._render_template('bug_hunt/reminder.html', {
            'tester_name': tester_name,
            'cohort_name': cohort_name,
            'magic_link': magic_link,
            'days_remaining': days_remaining,
        })

        return await self._send_email(to_email, subject, html_body)


# Create a singleton instance
email_service = EmailService()


async def send_admin_email(subject: str, body: str) -> bool:
    """Send a plain-text internal summary to ADMIN_NOTIFICATION_EMAIL.

    Used by background workers. Returns False (and only logs) when no admin
    address is configured.
    """
    import html as _html

    to = getattr(settings, "ADMIN_NOTIFICATION_EMAIL", None)
    if not to:
        logger.info("ADMIN_NOTIFICATION_EMAIL not set; admin email not sent: %s", subject)
        return False
    html_body = f"<pre style=\"font-family:monospace;white-space:pre-wrap\">{_html.escape(body)}</pre>"
    return bool(await email_service._send_email(to, subject, html_body, text_body=body))
