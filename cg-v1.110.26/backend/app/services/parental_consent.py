"""Verifiable parental consent (VPC) for KidSpace — COPPA.

The server is the control: every child surface checks ``require_child_consent``
(the child-auth dependency calls it on every child request), and the consent
can only be granted by a parent on the child's family file who has

* read the direct notice below (versioned, stored verbatim with the record), and
* verified with a monetary transaction: a $0.50 card charge that is refunded
  straight away (``card_transaction``), or an active paid subscription whose
  latest invoice was paid (``paid_subscription``).

Either parent can withdraw. Withdrawal stops collection at once: the child's
login is switched off, its device-setup code cleared and its tokens revoked.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Optional

import stripe
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.child import Child
from app.models.family_file import FamilyFile
from app.models.parental_consent import (
    METHOD_CARD_TRANSACTION,
    METHOD_PAID_SUBSCRIPTION,
    STATUS_ACTIVE,
    STATUS_FAILED,
    STATUS_PENDING,
    STATUS_WITHDRAWN,
    ParentalConsent,
)

logger = logging.getLogger(__name__)

CONSENT_REQUIRED_CODE = "parental_consent_required"

# Card verification: a real charge (COPPA "monetary transaction"), refunded
# immediately after it succeeds.
VERIFICATION_AMOUNT_CENTS = 50
VERIFICATION_DESCRIPTION = "CommonGround parental consent verification"

# Paid subscription tiers never include the free plan or a grant code.
_FREE_TIERS = {"web_starter", "essential", "starter", "free", "unknown", ""}

# Where parents can read the retention policy and delete a child's data.
RETENTION_POLICY_PATH = "/legal/privacy#children"
# DELETE needs a token from POST /child-data/{child_id}/deletion-token first.
DATA_DELETION_ENDPOINT = "/api/v1/child-data/{child_id}"


# ---------------------------------------------------------------------------
# Direct notice
# ---------------------------------------------------------------------------
# Draft for counsel review. This is the COPPA direct notice to parents
# (16 CFR 312.4(c)). Any change to the wording MUST bump
# CONSENT_NOTICE_VERSION so parents are asked again and the record shows the
# exact text each parent agreed to.
CONSENT_NOTICE_VERSION = "2026-12-04.2"

CONSENT_NOTICE_SECTIONS: list[dict[str, Any]] = [
    {
        "id": "intro",
        "title": "Before your child uses KidSpace",
        "body": [
            "KidSpace is the part of CommonGround your child uses to talk with you, "
            "the other parent and the people you both approve. Children under 13 "
            "need a parent's permission before we collect anything from them. "
            "This notice explains what we collect, why, who helps us, and what "
            "you can do about it.",
            "We only ask for what KidSpace needs to work. Your child never has to "
            "give more information to use a feature.",
        ],
    },
    {
        "id": "collect",
        "title": "What we collect from your child",
        "items": [
            "A display name and the picture (avatar) your child picks.",
            "A PIN, which we store only in scrambled (hashed) form. No one at "
            "CommonGround can read it.",
            "Messages your child sends to and receives from people you approved.",
            "Call audio and video while a call is happening, so the call can work. "
            "Calls are recorded only when a call is flagged by a safety check or a "
            "court requires it.",
            "How long your child uses KidSpace each day, so screen-time limits work.",
            "Chore photos, only if your family uses chores and your child adds one.",
        ],
    },
    {
        "id": "why",
        "title": "Why we collect it",
        "items": [
            "To let your child sign in and talk only with people you approved.",
            "To keep your child safe: messages and flagged calls are checked "
            "automatically, and you are told when something is held back.",
            "To enforce the limits you set, like screen time and call hours.",
            "We never use your child's information for advertising, never sell it, "
            "and never build a marketing profile of your child.",
        ],
    },
    {
        "id": "vendors",
        "title": "Who helps us run KidSpace",
        "body": [
            "These companies process information only to provide KidSpace for us, "
            "under contracts that limit what they can do with it.",
        ],
        "items": [
            "Hosting and database: Supabase stores KidSpace data.",
            "Video calls: Daily.co carries call audio and video.",
            "Safety checks: Anthropic checks messages and flagged calls for "
            "safety. Its terms do not allow it to train its models on this data.",
            "Call transcription: Deepgram turns call audio into text so it can "
            "be checked for safety.",
            "Video delivery: Mux streams KidSpace movies and shows.",
            "Error monitoring: Sentry receives technical error reports, which do "
            "not include your child's information.",
            "Email: our email provider sends you notices about your child's account. "
            "We do not email children.",
        ],
    },
    {
        "id": "retention",
        "title": "How long we keep it",
        "body": [
            "We keep your child's information only as long as KidSpace needs it, "
            "then delete it. The details are in our privacy policy at "
            f"{RETENTION_POLICY_PATH}.",
        ],
    },
    {
        "id": "rights",
        "title": "Your choices",
        "items": [
            "Review the information we have about your child.",
            "Download a copy of it.",
            "Ask us to delete it.",
            "Withdraw this permission at any time. KidSpace stops collecting from "
            "your child straight away, and your child is signed out.",
            "The other parent on your family file is told when you give "
            "permission, and either of you can withdraw it.",
        ],
    },
    {
        "id": "verify",
        "title": "How we check you are a parent",
        "body": [
            "The law asks us to check that permission comes from an adult. We do "
            "this with a $0.50 charge to your card, which we refund right away. "
            "If you already pay for a CommonGround subscription, that payment "
            "counts instead and there is no charge.",
        ],
    },
]


def notice_text() -> str:
    """The notice flattened to plain text — stored verbatim with each consent."""
    lines: list[str] = [f"KidSpace parental notice, version {CONSENT_NOTICE_VERSION}", ""]
    for section in CONSENT_NOTICE_SECTIONS:
        lines.append(section["title"])
        for para in section.get("body", []):
            lines.append(para)
        for item in section.get("items", []):
            lines.append(f"- {item}")
        lines.append("")
    return "\n".join(lines).strip()


def notice_payload() -> dict[str, Any]:
    return {
        "version": CONSENT_NOTICE_VERSION,
        "sections": CONSENT_NOTICE_SECTIONS,
        "retention_policy_url": RETENTION_POLICY_PATH,
        "verification_amount_cents": VERIFICATION_AMOUNT_CENTS,
        "text_sha256": hashlib.sha256(notice_text().encode()).hexdigest(),
    }


# ---------------------------------------------------------------------------
# Gate
# ---------------------------------------------------------------------------

def consent_required_error() -> HTTPException:
    # A plain-string detail: the global error handler keeps string details
    # verbatim, so clients can branch on this exact code.
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=CONSENT_REQUIRED_CODE)


async def get_active_consent(db: AsyncSession, child_id: str) -> Optional[ParentalConsent]:
    result = await db.execute(
        select(ParentalConsent)
        .where(ParentalConsent.child_id == str(child_id), ParentalConsent.status == STATUS_ACTIVE)
        .order_by(ParentalConsent.granted_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def has_active_consent(db: AsyncSession, child_id: Optional[str]) -> bool:
    if not child_id:
        return False
    return await get_active_consent(db, child_id) is not None


async def require_child_consent(db: AsyncSession, child_id: Optional[str]) -> ParentalConsent:
    """Raise 403 ``parental_consent_required`` unless the child has active consent.

    Fail closed: a missing child id or any lookup error refuses access.
    """
    try:
        consent = await get_active_consent(db, child_id) if child_id else None
    except Exception as exc:  # noqa: BLE001 — never fail open on a child surface
        logger.error("parental consent lookup failed for child %s: %s", child_id, exc)
        consent = None
    if consent is None:
        raise consent_required_error()
    return consent


# ---------------------------------------------------------------------------
# Who may consent
# ---------------------------------------------------------------------------

@dataclass
class ChildContext:
    child: Child
    family_file: FamilyFile

    @property
    def parent_ids(self) -> list[str]:
        return [str(p) for p in (self.family_file.parent_a_id, self.family_file.parent_b_id) if p]

    def other_parent_id(self, user_id: str) -> Optional[str]:
        others = [p for p in self.parent_ids if p != str(user_id)]
        return others[0] if others else None


async def load_child_for_parent(db: AsyncSession, child_id: str, user_id: str) -> ChildContext:
    """The child and family file, only if ``user_id`` is a parent on that file."""
    child = (await db.execute(select(Child).where(Child.id == child_id))).scalar_one_or_none()
    if child is None or not child.family_file_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Child not found")
    family_file = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == child.family_file_id))
    ).scalar_one_or_none()
    if family_file is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Child not found")
    ctx = ChildContext(child=child, family_file=family_file)
    if str(user_id) not in ctx.parent_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a parent on this child's family file can do this.",
        )
    return ctx


def _check_notice(notice_version: str, acknowledged: bool) -> None:
    if not acknowledged:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please confirm you have read the notice.",
        )
    if notice_version != CONSENT_NOTICE_VERSION:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The notice has changed. Please read the latest version and try again.",
        )


# ---------------------------------------------------------------------------
# Stripe (all calls off the event loop; mocked in tests)
# ---------------------------------------------------------------------------

async def _stripe(func, *args, **kwargs):
    from app.services.stripe_service import _stripe_call

    return await _stripe_call(func, *args, **kwargs)


def _get(obj: Any, key: str, default: Any = None) -> Any:
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


# ---------------------------------------------------------------------------
# Card transaction
# ---------------------------------------------------------------------------

async def start_card_verification(
    db: AsyncSession,
    *,
    child_id: str,
    user_id: str,
    notice_version: str,
    acknowledged: bool,
    ip_address: Optional[str],
    user_agent: Optional[str],
) -> dict[str, Any]:
    """Create (or reuse) a pending consent and its $0.50 PaymentIntent."""
    ctx = await load_child_for_parent(db, child_id, user_id)
    _check_notice(notice_version, acknowledged)

    existing_active = await get_active_consent(db, child_id)
    if existing_active is not None:
        return {"status": "already_active", "consent_id": existing_active.id}

    pending = (
        await db.execute(
            select(ParentalConsent).where(
                ParentalConsent.child_id == child_id,
                ParentalConsent.granted_by == str(user_id),
                ParentalConsent.status == STATUS_PENDING,
                ParentalConsent.method == METHOD_CARD_TRANSACTION,
                ParentalConsent.notice_version == CONSENT_NOTICE_VERSION,
            )
        )
    ).scalars().first()

    if pending is not None and pending.stripe_payment_intent_id:
        pi = await _stripe(stripe.PaymentIntent.retrieve, pending.stripe_payment_intent_id)
        if _get(pi, "status") not in ("canceled",):
            return {
                "status": "pending",
                "consent_id": pending.id,
                "client_secret": _get(pi, "client_secret"),
                "payment_intent_status": _get(pi, "status"),
                "amount_cents": VERIFICATION_AMOUNT_CENTS,
            }
        pending.status = STATUS_FAILED

    consent = ParentalConsent(
        child_id=str(ctx.child.id),
        family_file_id=str(ctx.family_file.id),
        status=STATUS_PENDING,
        method=METHOD_CARD_TRANSACTION,
        notice_version=CONSENT_NOTICE_VERSION,
        notice_text=notice_text(),
        granted_by=str(user_id),
        ip_address=ip_address,
        user_agent=(user_agent or "")[:500] or None,
        amount_cents=VERIFICATION_AMOUNT_CENTS,
    )
    db.add(consent)
    await db.flush()

    pi = await _stripe(
        stripe.PaymentIntent.create,
        amount=VERIFICATION_AMOUNT_CENTS,
        currency="usd",
        description=VERIFICATION_DESCRIPTION,
        # Card only, no redirects: the CardElement handles 3-D Secure in place.
        automatic_payment_methods={"enabled": True, "allow_redirects": "never"},
        metadata={
            "purpose": "parental_consent",
            "consent_id": consent.id,
            "child_id": str(ctx.child.id),
            "parent_user_id": str(user_id),
            "notice_version": CONSENT_NOTICE_VERSION,
        },
        idempotency_key=f"parental-consent-pi-{consent.id}",
    )
    consent.stripe_payment_intent_id = _get(pi, "id")
    await db.commit()
    return {
        "status": "pending",
        "consent_id": consent.id,
        "client_secret": _get(pi, "client_secret"),
        "payment_intent_status": _get(pi, "status"),
        "amount_cents": VERIFICATION_AMOUNT_CENTS,
    }


async def complete_card_verification(
    db: AsyncSession,
    *,
    child_id: str,
    user_id: str,
    consent_id: str,
) -> ParentalConsent:
    """Check the PaymentIntent server-side, refund it, and activate consent."""
    ctx = await load_child_for_parent(db, child_id, user_id)
    consent = (
        await db.execute(
            select(ParentalConsent).where(
                ParentalConsent.id == consent_id,
                ParentalConsent.child_id == child_id,
            )
        )
    ).scalar_one_or_none()
    if consent is None or consent.method != METHOD_CARD_TRANSACTION:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Consent not found")
    if consent.status == STATUS_ACTIVE:
        return consent
    if consent.status != STATUS_PENDING or consent.granted_by != str(user_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This verification can't be completed. Please start again.",
        )
    if not consent.stripe_payment_intent_id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Please start again.")

    pi = await _stripe(stripe.PaymentIntent.retrieve, consent.stripe_payment_intent_id)
    pi_status = _get(pi, "status")
    metadata = _get(pi, "metadata") or {}
    if (
        _get(metadata, "consent_id") != consent.id
        or int(_get(pi, "amount", 0) or 0) != VERIFICATION_AMOUNT_CENTS
    ):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Verification mismatch.")
    if pi_status == "requires_action":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Your bank needs you to confirm the charge. Please finish that step.",
        )
    if pi_status != "succeeded":
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="The card check didn't go through. Try again or use a different card.",
        )

    # Refund straight away. A refund failure doesn't undo the verification
    # (the charge proved what it needed to); it's flagged for a manual refund.
    try:
        refund = await _stripe(
            stripe.Refund.create,
            payment_intent=consent.stripe_payment_intent_id,
            metadata={"purpose": "parental_consent", "consent_id": consent.id},
            idempotency_key=f"parental-consent-refund-{consent.id}",
        )
        consent.stripe_refund_id = _get(refund, "id")
        consent.refund_status = _get(refund, "status") or "pending"
    except Exception as exc:  # noqa: BLE001
        logger.error("parental consent refund failed for %s: %s", consent.id, exc)
        consent.refund_status = "failed"
        try:
            import sentry_sdk

            sentry_sdk.capture_message(
                f"Parental consent refund failed (consent {consent.id}); refund manually",
                level="error",
            )
        except Exception:  # noqa: BLE001
            pass

    await _activate(db, ctx, consent)
    await db.commit()
    await notify_other_parent(db, ctx, consent, granted=True)
    return consent


# ---------------------------------------------------------------------------
# Paid subscription
# ---------------------------------------------------------------------------

async def _profile(db: AsyncSession, user_id: str):
    from app.models.user import UserProfile

    return (
        await db.execute(select(UserProfile).where(UserProfile.user_id == str(user_id)))
    ).scalar_one_or_none()


def _profile_looks_paid(profile) -> bool:
    if profile is None:
        return False
    return (
        (profile.subscription_status or "") == "active"
        and bool(profile.stripe_subscription_id)
        and (profile.subscription_tier or "") not in _FREE_TIERS
        and not getattr(profile, "active_grant_id", None)
    )


async def paid_subscription_id(db: AsyncSession, user_id: str) -> Optional[str]:
    """The parent's subscription id if it is active AND its latest invoice was
    actually paid (> $0). Checked against Stripe, not just our own columns."""
    profile = await _profile(db, user_id)
    if not _profile_looks_paid(profile):
        return None
    sub_id = profile.stripe_subscription_id
    try:
        sub = await _stripe(stripe.Subscription.retrieve, sub_id, expand=["latest_invoice"])
    except Exception as exc:  # noqa: BLE001
        logger.warning("subscription lookup for consent failed: %s", exc)
        return None
    if _get(sub, "status") != "active":
        return None
    invoice = _get(sub, "latest_invoice")
    if (
        invoice is None
        or isinstance(invoice, str)
        or _get(invoice, "status") != "paid"
        or int(_get(invoice, "amount_paid", 0) or 0) <= 0
    ):
        return None
    return sub_id


def subscription_may_qualify(profile) -> bool:
    """Cheap, local check for the UI (no Stripe call)."""
    return _profile_looks_paid(profile)


async def grant_via_subscription(
    db: AsyncSession,
    *,
    child_id: str,
    user_id: str,
    notice_version: str,
    acknowledged: bool,
    ip_address: Optional[str],
    user_agent: Optional[str],
) -> ParentalConsent:
    ctx = await load_child_for_parent(db, child_id, user_id)
    _check_notice(notice_version, acknowledged)
    existing = await get_active_consent(db, child_id)
    if existing is not None:
        return existing
    sub_id = await paid_subscription_id(db, user_id)
    if not sub_id:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="We couldn't confirm a paid subscription. Please use the card check instead.",
        )
    consent = ParentalConsent(
        child_id=str(ctx.child.id),
        family_file_id=str(ctx.family_file.id),
        status=STATUS_PENDING,
        method=METHOD_PAID_SUBSCRIPTION,
        notice_version=CONSENT_NOTICE_VERSION,
        notice_text=notice_text(),
        granted_by=str(user_id),
        ip_address=ip_address,
        user_agent=(user_agent or "")[:500] or None,
        stripe_subscription_id=sub_id,
    )
    db.add(consent)
    await _activate(db, ctx, consent)
    await db.commit()
    await notify_other_parent(db, ctx, consent, granted=True)
    return consent


# ---------------------------------------------------------------------------
# Activation / withdrawal
# ---------------------------------------------------------------------------

async def _activate(db: AsyncSession, ctx: ChildContext, consent: ParentalConsent) -> None:
    now = datetime.utcnow()
    consent.status = STATUS_ACTIVE
    consent.granted_at = now
    # Keep the legacy flag in step for old readers (column kept for compatibility).
    ctx.child.coppa_consent_given = True
    ctx.child.coppa_consent_at = now
    ctx.child.coppa_consent_by = consent.granted_by
    await _clear_revocation(db, str(ctx.child.id))


async def _child_user(db: AsyncSession, child_id: str):
    from app.models.kidcoms import ChildUser

    return (
        await db.execute(select(ChildUser).where(ChildUser.child_id == str(child_id)))
    ).scalar_one_or_none()


async def _clear_revocation(db: AsyncSession, child_id: str) -> None:
    """New consent after a withdrawal: let the existing login work again."""
    had_withdrawal = (
        await db.execute(
            select(ParentalConsent.id).where(
                ParentalConsent.child_id == child_id,
                ParentalConsent.status == STATUS_WITHDRAWN,
            ).limit(1)
        )
    ).scalar_one_or_none()
    if not had_withdrawal:
        return
    child_user = await _child_user(db, child_id)
    if child_user is None:
        return
    child_user.is_active = True
    try:
        from app.core.redis_client import get_redis

        r = await get_redis()
        if r is not None:
            await r.delete(f"user_revoked:{child_user.id}")
    except Exception as exc:  # noqa: BLE001
        logger.warning("could not clear child revocation sentinel: %s", exc)


async def withdraw_consent(
    db: AsyncSession,
    *,
    child_id: str,
    user_id: str,
    reason: Optional[str] = None,
) -> Optional[ParentalConsent]:
    """Either parent withdraws. Stops collection immediately."""
    ctx = await load_child_for_parent(db, child_id, user_id)
    now = datetime.utcnow()
    rows = (
        await db.execute(
            select(ParentalConsent).where(
                ParentalConsent.child_id == child_id,
                ParentalConsent.status.in_([STATUS_ACTIVE, STATUS_PENDING]),
            )
        )
    ).scalars().all()
    withdrawn: Optional[ParentalConsent] = None
    for row in rows:
        row.status = STATUS_WITHDRAWN
        row.withdrawn_by = str(user_id)
        row.withdrawn_at = now
        row.withdrawal_reason = (reason or "")[:500] or None
        if row.granted_at is not None:
            withdrawn = row

    ctx.child.coppa_consent_given = False
    ctx.child.coppa_consent_at = None
    ctx.child.coppa_consent_by = None

    # Revoke the child's access: login off (every child-token path checks
    # is_active), device-setup code gone, and live tokens revoked.
    child_user = await _child_user(db, child_id)
    if child_user is not None:
        child_user.is_active = False
        child_user.device_setup_code = None
        child_user.device_setup_expires_at = None
    await db.commit()

    if child_user is not None:
        await _revoke_child_tokens(str(child_user.id))
    if withdrawn is not None:
        await notify_other_parent(db, ctx, withdrawn, granted=False, actor_id=str(user_id))
    return withdrawn


async def _revoke_child_tokens(child_user_id: str) -> None:
    try:
        from app.api.v1.endpoints.my_circle import CHILD_TOKEN_TTL
        from app.core.redis_client import get_redis

        r = await get_redis()
        if r is not None:
            await r.set(
                f"user_revoked:{child_user_id}",
                "parental_consent_withdrawn",
                ex=int(CHILD_TOKEN_TTL.total_seconds()) + 60,
            )
    except Exception as exc:  # noqa: BLE001 — DB gate still refuses the child
        logger.warning("could not set child revocation sentinel: %s", exc)


# ---------------------------------------------------------------------------
# Telling the other parent
# ---------------------------------------------------------------------------

def _review_url(family_file_id: str, child_id: str) -> str:
    return f"/family-files/{family_file_id}/my-circle?consent={child_id}"


async def notify_other_parent(
    db: AsyncSession,
    ctx: ChildContext,
    consent: ParentalConsent,
    *,
    granted: bool,
    actor_id: Optional[str] = None,
) -> Optional[str]:
    """In-app notification + email to the parent who did NOT act. Best-effort."""
    acting = actor_id or consent.granted_by
    other = ctx.other_parent_id(acting)
    if not other:
        return None
    name = ctx.child.preferred_name or ctx.child.first_name
    if granted:
        title = f"KidSpace permission given for {name}"
        body = (
            f"The other parent gave permission for {name} to use KidSpace. "
            "Please read what KidSpace collects and why. You can review or "
            "withdraw this permission at any time.\n\n" + notice_text()
        )
    else:
        title = f"KidSpace permission withdrawn for {name}"
        body = (
            f"The other parent withdrew permission for {name} to use KidSpace. "
            f"{name} has been signed out and KidSpace has stopped collecting "
            "information from them."
        )
    try:
        from app.services.notification_service import notification_service

        await notification_service.create(
            db=db,
            user_id=other,
            notification_type="other",
            title=title,
            body=body,
            action_url=_review_url(str(ctx.family_file.id), str(ctx.child.id)),
            family_file_id=str(ctx.family_file.id),
            metadata={
                "kind": "parental_consent",
                "child_id": str(ctx.child.id),
                "consent_id": consent.id,
                "granted": granted,
                "notice_version": consent.notice_version,
            },
        )
        if granted:
            consent.other_parent_notified_at = datetime.utcnow()
            await db.commit()
        return other
    except Exception as exc:  # noqa: BLE001
        logger.error("parental consent: other-parent notice failed: %s", exc)
        try:
            await db.rollback()
        except Exception:  # noqa: BLE001
            pass
        return None


# ---------------------------------------------------------------------------
# Read models
# ---------------------------------------------------------------------------

def consent_out(consent: Optional[ParentalConsent]) -> Optional[dict[str, Any]]:
    if consent is None:
        return None
    return {
        "id": consent.id,
        "child_id": consent.child_id,
        "status": consent.status,
        "method": consent.method,
        "notice_version": consent.notice_version,
        "granted_by": consent.granted_by,
        "granted_at": consent.granted_at.isoformat() if consent.granted_at else None,
        "withdrawn_by": consent.withdrawn_by,
        "withdrawn_at": consent.withdrawn_at.isoformat() if consent.withdrawn_at else None,
        "refund_status": consent.refund_status,
        "notice_is_current": consent.notice_version == CONSENT_NOTICE_VERSION,
    }


async def status_for_child(db: AsyncSession, child_id: str) -> dict[str, Any]:
    active = await get_active_consent(db, child_id)
    last_withdrawn = None
    if active is None:
        last_withdrawn = (
            await db.execute(
                select(ParentalConsent)
                .where(
                    ParentalConsent.child_id == child_id,
                    ParentalConsent.status == STATUS_WITHDRAWN,
                    ParentalConsent.granted_at.is_not(None),
                )
                .order_by(ParentalConsent.withdrawn_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
    return {
        "child_id": child_id,
        "active": active is not None,
        "consent": consent_out(active),
        "last_withdrawn": consent_out(last_withdrawn),
        "current_notice_version": CONSENT_NOTICE_VERSION,
        "data_deletion_endpoint": DATA_DELETION_ENDPOINT.format(child_id=child_id),
    }


async def count_children_with_consent(db: AsyncSession) -> int:
    from sqlalchemy import func

    result = await db.execute(
        select(func.count(func.distinct(ParentalConsent.child_id))).where(
            ParentalConsent.status == STATUS_ACTIVE
        )
    )
    return int(result.scalar() or 0)
