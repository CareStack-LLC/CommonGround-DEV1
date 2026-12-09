"""
SQLAlchemy Models for CommonGround MVP

This module contains all database models for the application.
"""

from app.models.base import Base
from app.models.user import User, UserProfile
from app.models.case import Case, CaseParticipant
from app.models.family_file import (
    FamilyFile,
    CourtCustodyCase,
    QuickAccord,
    FamilyFileStatus,
    ConflictLevel,
    ParentRole,
    generate_family_file_number,
    generate_quick_accord_number,
)
from app.models.child import Child, ChildProfileStatus
from app.models.cubbie import (
    CubbieItem,
    CubbieExchangeItem,
    ChildPhoto,
    ItemCategory,
    ItemLocation,
    ItemCondition,
)
from app.models.agreement import (
    Agreement,
    AgreementVersion,
    AgreementSection,
    AgreementConversation,
    AgreementType,
    generate_shared_care_number,
)
from app.models.message import Message, MessageFlag, MessageThread
from app.models.message_attachment import MessageAttachment
from app.models.schedule import ScheduleEvent, ExchangeCheckIn
from app.models.my_time_collection import MyTimeCollection
from app.models.time_block import TimeBlock
from app.models.event_attendance import EventAttendance
from app.models.payment import Payment, ExpenseRequest, PaymentLedger
from app.models.clearfund import (
    Obligation,
    ObligationFunding,
    Attestation,
    VerificationArtifact,
    VirtualCardAuthorization,
    OBLIGATION_SOURCE_TYPES,
    OBLIGATION_CATEGORIES,
    OBLIGATION_STATUSES,
    CARD_STATUSES,
    ARTIFACT_TYPES,
    CREDIT_SOURCES,
)
from app.models.wallet import (
    Wallet,
    WalletTransaction,
    WalletFunding,
    ChildWalletContribution,
    Payout,
    WALLET_TYPES,
    OWNER_TYPES,
    CONNECT_ACCOUNT_STATUSES,
    TRANSACTION_TYPES,
    TRANSACTION_STATUSES,
    PAYMENT_SOURCES,
    PAYOUT_STATUSES,
)
from app.models.legal import LegalAccess, CourtExport
from app.models.audit import AuditLog, EventLog
from app.models.impersonation import ImpersonationSession
from app.models.alert_rule import AlertRule, AlertHistory
from app.models.runbook import Runbook
from app.models.admin_kv import AdminKV
from app.models.announcement import Announcement
from app.models.email_outbox import EmailOutbox, OutboxStatus
from app.models.activity import (
    Activity,
    ActivityType,
    ActivityCategory,
    ActivitySeverity,
    ACTIVITY_CATEGORY_MAP,
    ACTIVITY_ICON_MAP,
)
from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance
from app.models.court import (
    CourtProfessional,
    CourtAccessGrant,
    CourtAccessLog,
    CourtCaseSettings,
    CourtEvent,
    CourtMessage,
    InvestigationReport,
    CourtRole,
    AccessScope,
    GrantStatus,
    CourtEventType,
    CourtMessageType,
    ReportType,
    DEFAULT_ACCESS_DURATION,
)
from app.models.export import (
    CaseExport,
    ExportSection,
    RedactionRule,
    SECTION_TYPES,
    PACKAGE_TYPES,
    CLAIM_TYPES,
    REDACTION_LEVELS,
)
from app.models.custody_order import (
    CustodyOrder,
    CustodyOrderChild,
    VisitationSchedule,
    SupervisedVisitation,
    ExchangeRules,
    HolidaySchedule,
    AgreementUpload,
    CustodyType,
    VisitationType,
    SupervisionType,
    WeekendNumber,
    ExchangeProtocol,
)
from app.models.court_form import (
    CourtFormSubmission,
    CaseFormRequirement,
    ProofOfService,
    CourtHearing,
    RespondentAccessCode,
    CourtFormType,
    CourtFormStatus,
    FormSubmissionSource,
    CaseActivationStatus,
    ServiceType,
    HearingType,
    HearingOutcome,
)
from app.models.intake import (
    IntakeSession,
    IntakeQuestion,
    IntakeExtraction,
    IntakeStatus,
    IntakeFormType,
    IntakeQuestionCategory,
    IntakeQuestionType,
    generate_session_number,
    generate_access_token,
)
from app.models.circle import (
    CircleContact,
    RelationshipType,
    ApprovalMode,
)
from app.models.kidcoms import (
    KidComsSettings,
    KidComsSession,
    KidComsMessage,
    KidComsSessionInvite,
    KidComsRoom,
    CircleUser,
    ChildUser,
    CirclePermission,
    KidComsCommunicationLog,
    SessionType,
    SessionStatus,
    ParticipantType,
    RoomType,
)
from app.models.circle_message import CircleMessage, SenderType
from app.models.parent_child_message import ParentChildMessage
from app.models.circle_parent_message import CircleParentMessage
from app.models.notification import Notification, NotificationType
from app.models.chore import Chore, ChoreStatus
from app.models.cs_intervention import CSIntervention, CSInterventionStatus, CSInterventionOutcome
from app.models.reward import Reward, RewardRedemption, RedemptionStatus
from app.models.child_support_payment_log import ChildSupportPaymentLog
from app.models.recurring_parent_card import RecurringParentCard
from app.models.stripe_webhook_event import StripeWebhookEvent
from app.models.family_feature_flag import FamilyFeatureFlag
from app.models.legal_hold import LegalHold
from app.models.custody_interval import CustodyInterval
from app.models.schedule_change_request import ScheduleChangeRequest
from app.models.calendar_feed_key import CalendarFeedKey
from app.models.circle_call_consent import CircleCallConsent
from app.models.call_monitor import CallMonitorSession, CallMonitorEvent  # noqa: F401
from app.models.family_aria_settings import FamilyAriaSettings  # noqa: F401
from app.models.parental_consent import ParentalConsent  # noqa: F401
from app.models.call_window import CallWindowRule, GoodnightCall, KidSpaceCallSettings  # noqa: F401
from app.models.supervision import SupervisedSession, SupervisionEvent, SupervisionProfile
from app.models.kidcoms import KidSpaceUsage, KidSpaceActivity  # noqa: F401
from app.models.subscription import (
    SubscriptionPlan,
    GrantCode,
    GrantRedemption,
    ClearFundFee,
    CONSUMER_TIERS,
    PROFESSIONAL_TIERS,
    SUBSCRIPTION_TIERS,
    SUBSCRIPTION_STATUSES,
    GRANT_STATUSES,
    FEE_STATUSES,
)
from app.models.push_subscription import PushSubscription
from app.models.custody_day_record import CustodyDayRecord, DeterminationMethod
from app.models.professional import (
    ProfessionalProfile,
    Firm,
    FirmMembership,
    CaseAssignment,
    FirmTemplate,
    ProfessionalAccessRequest,
    ProfessionalMessage,
    ProfessionalAccessLog,
    ProfessionalEvent,
    ProfessionalCallLog,
    ComplianceReport,
    OCRDocument,
    FieldLock,
    ProfessionalType,
    ProfessionalTier,
    TIER_CASE_LIMITS,
    TIER_TEAM_LIMITS,
    FirmType,
    FirmRole,
    AssignmentRole,
    AssignmentStatus,
    MembershipStatus,
    AccessRequestStatus,
    TemplateType,
    EventType,
    EventVisibility,
    OCRExtractionStatus,
    ReportExportFormat,
)
from app.models.parent_call import (
    ParentCallRoom,
    ParentCallSession,
    CallTranscriptChunk,
    CallFlag,
    CallType,
    CallStatus,
    CallSeverity,
)
from app.models.recording import (
    Recording,
    Transcription,
    TranscriptionChunk,
    RecordingStatus,
    RecordingType,
    TranscriptionStatus,
    RecordingAccessLog,
    RecordingExportLog,
    RecordingAccessAction,
)
from app.models.partner import (
    Partner,
    PartnerStaff,
    PartnerMetric,
    UserAnonymizationMap,
    PartnerStatus,
    PartnerStaffRole,
)
from app.models.circle_call import (
    CircleCallRoom,
    CircleCallSession,
    CircleCallTranscriptChunk,
    CircleCallFlag,
    CircleCallType,
    CircleCallStatus,
    CircleCallSeverity,
)
from app.models.call_video_flag import (
    VideoFrameAnalysis,
    CallViolationTracker,
    VideoViolationType,
)
from app.models.invitation import (
    CaseInvitation,
    CaseEvent,
    InvitationStatus,
    InvitationSource,
    CaseEventType,
)
from app.models.report_request import (
    ReportRequest,
    REPORT_REQUEST_STATUSES,
    URGENCY_LEVELS,
)
from app.models.generated_report import GeneratedReport
from app.models.blog import BlogPost, BlogMarketingContent
from app.models.chatbot import ChatbotVisitor, ChatbotSession, ChatbotMessage, ChatbotConfig
from app.models.kidspace_media import (
    KidSpaceGenre,
    KidSpaceAuthor,
    KidSpaceMovie,
    KidSpaceBook,
)
from app.models.bug_hunt import (
    BugHuntCohort,
    BugHuntFamily,
    BugHuntChecklistItem,
    BugHuntNote,
    BugHuntBugReport,
    BugHuntFeedback,
    BugHuntTester,
)

__all__ = [
    "Base",
    "User",
    "UserProfile",
    "Case",
    "CaseParticipant",
    # Family File System
    "FamilyFile",
    "CourtCustodyCase",
    "QuickAccord",
    "FamilyFileStatus",
    "ConflictLevel",
    "ParentRole",
    "generate_family_file_number",
    "generate_quick_accord_number",
    # Children
    "Child",
    "ChildProfileStatus",
    # KidsCubbie
    "CubbieItem",
    "CubbieExchangeItem",
    "ChildPhoto",
    "ItemCategory",
    "ItemLocation",
    "ItemCondition",
    # Agreements (SharedCare)
    "Agreement",
    "AgreementVersion",
    "AgreementSection",
    "AgreementConversation",
    "AgreementType",
    "generate_shared_care_number",
    "Message",
    "MessageFlag",
    "MessageThread",
    "ScheduleEvent",
    "ExchangeCheckIn",
    "MyTimeCollection",
    "TimeBlock",
    "EventAttendance",
    "Payment",
    "ExpenseRequest",
    "PaymentLedger",
    "LegalAccess",
    "CourtExport",
    "AuditLog",
    "EventLog",
    # Activity Feed
    "Activity",
    "ActivityType",
    "ActivityCategory",
    "ActivitySeverity",
    "ACTIVITY_CATEGORY_MAP",
    "ACTIVITY_ICON_MAP",
    "CustodyExchange",
    "CustodyExchangeInstance",
    # ClearFund
    "Obligation",
    "ObligationFunding",
    "Attestation",
    "VerificationArtifact",
    "VirtualCardAuthorization",
    "OBLIGATION_SOURCE_TYPES",
    "OBLIGATION_CATEGORIES",
    "OBLIGATION_STATUSES",
    "CARD_STATUSES",
    "ARTIFACT_TYPES",
    "CREDIT_SOURCES",
    # Wallet System (ClearFund v2)
    "Wallet",
    "WalletTransaction",
    "WalletFunding",
    "ChildWalletContribution",
    "Payout",
    "WALLET_TYPES",
    "OWNER_TYPES",
    "CONNECT_ACCOUNT_STATUSES",
    "TRANSACTION_TYPES",
    "TRANSACTION_STATUSES",
    "PAYMENT_SOURCES",
    "PAYOUT_STATUSES",
    # Court Access Mode
    "CourtProfessional",
    "CourtAccessGrant",
    "CourtAccessLog",
    "CourtCaseSettings",
    "CourtEvent",
    "CourtMessage",
    "InvestigationReport",
    "CourtRole",
    "AccessScope",
    "GrantStatus",
    "CourtEventType",
    "CourtMessageType",
    "ReportType",
    "DEFAULT_ACCESS_DURATION",
    # CaseExport
    "CaseExport",
    "ExportSection",
    "RedactionRule",
    "SECTION_TYPES",
    "PACKAGE_TYPES",
    "CLAIM_TYPES",
    "REDACTION_LEVELS",
    # Custody Order (FL-311 structure)
    "CustodyOrder",
    "CustodyOrderChild",
    "VisitationSchedule",
    "SupervisedVisitation",
    "ExchangeRules",
    "HolidaySchedule",
    "AgreementUpload",
    "CustodyType",
    "VisitationType",
    "SupervisionType",
    "WeekendNumber",
    "ExchangeProtocol",
    # Court Form Workflow (FL-300, FL-311, FL-320, FL-340, FL-341, FL-342)
    "CourtFormSubmission",
    "CaseFormRequirement",
    "ProofOfService",
    "CourtHearing",
    "RespondentAccessCode",
    "CourtFormType",
    "CourtFormStatus",
    "FormSubmissionSource",
    "CaseActivationStatus",
    "ServiceType",
    "HearingType",
    "HearingOutcome",
    # ARIA Paralegal - Legal Intake
    "IntakeSession",
    "IntakeQuestion",
    "IntakeExtraction",
    "IntakeStatus",
    "IntakeFormType",
    "IntakeQuestionCategory",
    "IntakeQuestionType",
    "generate_session_number",
    "generate_access_token",
    # Circle (KidComs contacts)
    "CircleContact",
    "RelationshipType",
    "ApprovalMode",
    # KidComs (child communication)
    "KidComsSettings",
    "KidComsSession",
    "KidComsMessage",
    "KidComsSessionInvite",
    "KidComsRoom",
    "CircleUser",
    "ChildUser",
    "CirclePermission",
    "KidComsCommunicationLog",
    "SessionType",
    "SessionStatus",
    "ParticipantType",
    "RoomType",
    # Parent ↔ Child Messaging (persistent async inbox — Wave 1 A1)
    "ParentChildMessage",
    # Parent ↔ Circle-Contact Messaging (dedicated coordination channel)
    "CircleParentMessage",
    # Notifications (Wave 1 A6)
    "Notification",
    "NotificationType",
    # Chores / Tasks (Wave 3 C2)
    "Chore",
    "ChoreStatus",
    # CS Interventions (SuperAdmin persistence fix)
    "CSIntervention",
    "CSInterventionStatus",
    "CSInterventionOutcome",
    # Rewards Store (Wave 3 C3)
    "Reward",
    "RewardRedemption",
    "RedemptionStatus",
    # Child Support Payment Log (Wave 4-Alt)
    "ChildSupportPaymentLog",
    # Recurring Parent Card (Wave 4-Alt)
    "RecurringParentCard",
    # Stripe webhook idempotency (Wave 4-Alt)
    "StripeWebhookEvent",
    "FamilyFeatureFlag",
    "LegalHold",
    "CustodyInterval",
    "ScheduleChangeRequest",
    "SupervisionProfile",
    "SupervisedSession",
    "SupervisionEvent",
    "KidSpaceUsage",
    "KidSpaceActivity",
    # Subscription System (GTM)
    "SubscriptionPlan",
    "GrantCode",
    "GrantRedemption",
    "ClearFundFee",
    "CONSUMER_TIERS",
    "PROFESSIONAL_TIERS",
    "SUBSCRIPTION_TIERS",
    "SUBSCRIPTION_STATUSES",
    "GRANT_STATUSES",
    "FEE_STATUSES",
    # Push Notifications
    "PushSubscription",
    # Custody Time Tracking
    "CustodyDayRecord",
    "DeterminationMethod",
    # Professional Portal
    "ProfessionalProfile",
    "Firm",
    "FirmMembership",
    "CaseAssignment",
    "FirmTemplate",
    "ProfessionalAccessRequest",
    "ProfessionalMessage",
    "ProfessionalAccessLog",
    "ProfessionalEvent",
    "ProfessionalCallLog",
    "ComplianceReport",
    "OCRDocument",
    "FieldLock",
    "ProfessionalType",
    "ProfessionalTier",
    "TIER_CASE_LIMITS",
    "TIER_TEAM_LIMITS",
    "FirmType",
    "FirmRole",
    "AssignmentRole",
    "AssignmentStatus",
    "MembershipStatus",
    "AccessRequestStatus",
    "TemplateType",
    "EventType",
    "EventVisibility",
    "OCRExtractionStatus",
    "ReportExportFormat",
    # Parent Communication
    "MessageAttachment",
    "ParentCallRoom",
    "ParentCallSession",
    "CallTranscriptChunk",
    "CallFlag",
    "CallType",
    "CallStatus",
    "CallSeverity",
    # Recording System
    "Recording",
    "Transcription",
    "TranscriptionChunk",
    "RecordingStatus",
    "RecordingType",
    "TranscriptionStatus",
    # Recording Audit (Chain of Custody)
    "RecordingAccessLog",
    "RecordingExportLog",
    "RecordingAccessAction",
    # Partner Program (Nonprofit Grants)
    "Partner",
    "PartnerStaff",
    "PartnerMetric",
    "UserAnonymizationMap",
    "PartnerStatus",
    "PartnerStaffRole",
    # Circle Call System
    "CircleCallRoom",
    "CircleCallSession",
    "CircleCallTranscriptChunk",
    "CircleCallFlag",
    "CircleCallType",
    "CircleCallStatus",
    "CircleCallSeverity",
    # Invitation Flow (GTM Critical Fixes)
    "CaseInvitation",
    "CaseEvent",
    "InvitationStatus",
    "InvitationSource",
    "CaseEventType",
    # Report Requests (Paid Report Pipeline)
    "ReportRequest",
    "REPORT_REQUEST_STATUSES",
    "URGENCY_LEVELS",
    # Generated Reports (Verification System)
    "GeneratedReport",
    # ARIA Video & Violation Tracking
    "VideoFrameAnalysis",
    "CallViolationTracker",
    "VideoViolationType",
    # Blog
    "BlogPost",
    # KidSpace Media
    "KidSpaceGenre",
    "KidSpaceAuthor",
    "KidSpaceMovie",
    "KidSpaceBook",
    # Chatbot (Public Aria Customer Success)
    "ChatbotVisitor",
    "ChatbotSession",
    "ChatbotMessage",
    # Bug Hunt Cohorts (QA Testing)
    "BugHuntCohort",
    "BugHuntFamily",
    "BugHuntChecklistItem",
    "BugHuntNote",
    "BugHuntBugReport",
    "BugHuntFeedback",
    "BugHuntTester",
    # Circle call recording consent
    "CircleCallConsent",
]
