"""Server-side rules for every chat a child takes part in.

Used by My Circle chat (child <-> contact, child <-> parent) and the
parent-child inbox. The browser is never the control: each send handler asks
this module for a verdict before anything is saved.

Rules
-----
* BLOCK  - zero-tolerance content is refused (4xx) and nothing is saved to the
  conversation. For an adult writing to a child this also covers requests for
  personal details, photos, or a meeting.
* REWRITE - any other flagged message is not delivered as written. The sender
  may send ARIA's rewrite (proved by a signed token) or write a new message,
  which is checked from scratch. There is no "send original" path.
* A child's message that signals distress is always delivered and the parents
  are told; it is never blocked or dropped.
* AI outage - the regex layer still runs and can still block or ask for a
  rewrite. A child's message it finds clean is delivered and marked
  ``unreviewed_by_ai``; an adult's message to a child is HELD (not delivered,
  503 ``message_held_for_check``) until it can be checked, with or without
  ARIA 3. A picture that cannot be checked is refused.
* Every flagged or blocked attempt is written to ``chat_safety_events``.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
from dataclasses import dataclass, field
from typing import Any, List, Optional

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.circle_message import (
    ChatSafetyAction,
    ChatSafetyEvent,
    CircleMessageUpload,
)
from app.models.family_file import FamilyFile
from app.services.aria_child_chat import (
    BLOCK_CATEGORIES,
    SEVERITY_ORDER,
    ChatAnalysisResult,
    SafetyCategory,
    SeverityLevel,
    aria_child_chat_monitor,
)
from app.services.aria_send_guard import make_rewrite_token, verify_rewrite_token

logger = logging.getLogger(__name__)

ROLE_CHILD = "child"
ROLE_CONTACT = "circle_contact"
ROLE_PARENT = "parent"

ACTION_ALLOW = "allow"
ACTION_REWRITE = "rewrite"
ACTION_BLOCK = "block"
# ARIA 3: the AI could not check an adult->child message; do not deliver it yet.
ACTION_HOLD = "hold"
HOLD_MESSAGE = (
    "We couldn't check this message yet, so it hasn't been sent. "
    "Please try again in a minute."
)
HOLD_RETRY_AFTER_S = 60

HIDDEN_PLACEHOLDER = "This message is not shown."

# An adult writing to a child: asking for personal details, photos, or to meet
# is refused outright, on top of the analyser's own block categories.
ADULT_TO_CHILD_BLOCK = set(BLOCK_CATEGORIES) | {SafetyCategory.STRANGER_DANGER}
_ADULT_BLOCK_VALUES = {c.value for c in ADULT_TO_CHILD_BLOCK}

_REWRITE_TIMEOUT_S = 10.0
_IMAGE_CHECK_TIMEOUT_S = 20.0

CATEGORY_LABELS = {
    "hate_speech": "hateful language",
    "sexual_harassment": "sexual content",
    "threats": "threatening language",
    "grooming": "possible grooming, such as asking for secrecy",
    "stranger_danger": "asking for personal details, photos, or a meeting",
    "custody_weaponization": "custody or court topics",
    "parental_alienation": "talking down the other parent",
    "financial_coercion": "money pressure",
    "emotional_manipulation": "pressure or guilt",
    "coparenting_conflict": "adult conflict",
    "hostility": "hostile language",
    "bullying": "unkind language",
    "inappropriate_language": "strong language",
    "mature_content": "content not suited to children",
    "age_inappropriate": "content not suited to children",
    "emotional_distress": "signs of distress",
    "personal_info_sharing": "sharing personal details",
    "evasion": "an attempt to get around the safety check",
    "modern_slang": "dismissive language",
    "unsafe_image": "an image that did not pass the safety check",
}


@dataclass
class Verdict:
    """What the server will do with one outgoing message."""

    action: str
    analysis: ChatAnalysisResult
    categories: List[str] = field(default_factory=list)
    unreviewed_by_ai: bool = False
    used_rewrite: bool = False
    is_distress: bool = False

    @property
    def flagged(self) -> bool:
        return bool(self.analysis.should_flag)

    @property
    def severity(self) -> str:
        if self.action == ACTION_BLOCK:
            return SeverityLevel.SEVERE.value
        return self.analysis.severity.value

    @property
    def category(self) -> Optional[str]:
        if self.analysis.category is not None:
            return self.analysis.category.value
        return self.categories[0] if self.categories else None


# ---------------------------------------------------------------------------
# Rewrite tokens
# ---------------------------------------------------------------------------


def token_subject(sender_role: str, sender_id: str, channel: str) -> str:
    """Bind a token to one sender in one channel (never reusable elsewhere)."""
    return f"{channel}:{sender_role}:{sender_id}"


def issue_rewrite_token(subject: str, family_file_id: str, rewrite: str) -> str:
    return make_rewrite_token(subject, family_file_id, rewrite)


def _clean_safe() -> ChatAnalysisResult:
    return ChatAnalysisResult(
        is_safe=True, should_flag=False, severity=SeverityLevel.SAFE
    )


def _regex_acceptable(text: str, sender_type: str) -> bool:
    """A rewrite may be issued/accepted only if the regex layer has no real objection."""
    result = aria_child_chat_monitor.analyze_message(text, sender_type)
    if result.should_block:
        return False
    if set(result.all_categories) & _ADULT_BLOCK_VALUES:
        return False
    return SEVERITY_ORDER[result.severity] < SEVERITY_ORDER[SeverityLevel.MODERATE]


# ---------------------------------------------------------------------------
# Text review
# ---------------------------------------------------------------------------


async def review_text(
    *,
    content: str,
    sender_role: str,
    analyser_sender_type: str,
    sender_name: str,
    subject: str,
    family_file_id: str,
    recipient_is_parent: bool = False,
    channel: str = "circle",
    context: Optional[List[str]] = None,
    rewrite_token: Optional[str] = None,
    db: Optional[AsyncSession] = None,
    strictness: Optional[str] = None,
) -> Verdict:
    """Decide allow / rewrite / block for one message. Never raises for AI errors.

    ``strictness`` is the family's ARIA setting; when not given it is read with
    ``db`` (or from the settings cache). Strict: an adult's message to a child
    that is flagged moderate or worse is refused rather than offered a rewrite.
    """
    strict = await _family_is_strict(family_file_id, db, strictness)

    # ARIA's own rewrite, returned with the token it was issued with.
    if rewrite_token and verify_rewrite_token(
        rewrite_token, subject, family_file_id, content
    ):
        if _regex_acceptable(content, analyser_sender_type):
            return Verdict(action=ACTION_ALLOW, analysis=_clean_safe(), used_rewrite=True)
        # Fall through: treat as a fresh message.

    from app.core.config import settings as _settings

    if getattr(_settings, "ARIA3_ENABLED", False):
        from app.services.aria3 import HOLD as ARIA3_HOLD, Direction as Aria3Direction, review as aria3_review
        from app.services.aria3.adapters import to_chat_analysis

        if sender_role == ROLE_CHILD:
            direction = Aria3Direction.CHILD_TO_PARENT if recipient_is_parent else Aria3Direction.CHILD_TO_CONTACT
        elif sender_role == ROLE_CONTACT:
            direction = Aria3Direction.CONTACT_TO_CHILD
        else:
            direction = Aria3Direction.PARENT_TO_CHILD
        res = await aria3_review(content, direction, context, strict=strict)
        analysis = to_chat_analysis(res)
        if res.decision == ARIA3_HOLD:
            return Verdict(action=ACTION_HOLD, analysis=analysis, unreviewed_by_ai=True)
        return _verdict_from_analysis(analysis, sender_role, recipient_is_parent, strict)

    try:
        analysis = await aria_child_chat_monitor.analyze_message_hybrid(
            content=content,
            sender_type=analyser_sender_type,
            sender_name=sender_name,
            context=context,
            channel=channel,
        )
    except Exception as exc:  # noqa: BLE001 - regex verdict stands
        logger.warning("[chat guard] hybrid analysis raised, using regex: %s", exc)
        analysis = aria_child_chat_monitor.analyze_message(
            content, analyser_sender_type, sender_name
        )
        analysis.ai_unavailable = True

    verdict = _verdict_from_analysis(analysis, sender_role, recipient_is_parent, strict)
    if (
        verdict.action == ACTION_ALLOW
        and analysis.ai_unavailable
        and sender_role != ROLE_CHILD
        and not verdict.used_rewrite
    ):
        # Same rule as ARIA 3: an adult's message to a child that the AI could
        # not check is held, not delivered, even with ARIA 3 switched off.
        return Verdict(action=ACTION_HOLD, analysis=analysis, unreviewed_by_ai=True)
    return verdict


def _verdict_from_analysis(
    analysis: ChatAnalysisResult, sender_role: str, recipient_is_parent: bool, strict: bool
) -> Verdict:
    """Turn one analysis into allow / rewrite / block (shared by ARIA 2 and ARIA 3)."""
    categories = list(analysis.all_categories or [])
    if analysis.category is not None and analysis.category.value not in categories:
        categories.append(analysis.category.value)
    is_child = sender_role == ROLE_CHILD
    is_distress = SafetyCategory.EMOTIONAL_DISTRESS.value in categories

    if is_child:
        # The analyser never blocks a child's distress message; keep that.
        block = bool(analysis.should_block)
    else:
        # For adults the distress exemption must not open a way round a block.
        block = bool(analysis.should_block) or bool(set(categories) & _ADULT_BLOCK_VALUES)
        if strict and analysis.should_flag and (
            SEVERITY_ORDER.get(analysis.severity, 0) >= SEVERITY_ORDER[SeverityLevel.MODERATE]
        ):
            block = True

    if block:
        return Verdict(
            action=ACTION_BLOCK,
            analysis=analysis,
            categories=categories,
            unreviewed_by_ai=analysis.ai_unavailable,
        )

    if analysis.should_flag:
        if is_child and is_distress:
            return Verdict(
                action=ACTION_ALLOW,
                analysis=analysis,
                categories=categories,
                unreviewed_by_ai=analysis.ai_unavailable,
                is_distress=True,
            )
        if (
            is_child
            and recipient_is_parent
            and set(categories) <= {SafetyCategory.PERSONAL_INFO_SHARING.value}
        ):
            # A child telling their own parent their school or address is fine.
            clean = _clean_safe()
            clean.ai_unavailable = analysis.ai_unavailable
            return Verdict(
                action=ACTION_ALLOW,
                analysis=clean,
                unreviewed_by_ai=analysis.ai_unavailable,
            )
        return Verdict(
            action=ACTION_REWRITE,
            analysis=analysis,
            categories=categories,
            unreviewed_by_ai=analysis.ai_unavailable,
        )

    return Verdict(
        action=ACTION_ALLOW,
        analysis=analysis,
        unreviewed_by_ai=analysis.ai_unavailable,
    )


async def _family_is_strict(
    family_file_id: str, db: Optional[AsyncSession], strictness: Optional[str]
) -> bool:
    """The family's ARIA strictness. Errors read as standard (the default)."""
    if strictness is not None:
        return strictness == "strict"
    try:
        from app.services import aria_family_settings as fam_settings

        eff = (await fam_settings.effective(db, family_file_id) if db is not None
               else await fam_settings.cached_effective(family_file_id))
        return eff.strict
    except Exception as exc:  # noqa: BLE001
        logger.warning("[chat guard] family settings unavailable: %s", exc)
        return False


async def suggest_rewrite(
    verdict: Verdict,
    *,
    content: str,
    sender_role: str,
    analyser_sender_type: str,
    subject: str,
    family_file_id: str,
) -> tuple[Optional[str], Optional[str]]:
    """Return ``(rewrite, token)`` or ``(None, None)`` when no safe rewrite exists."""
    rewrite = (verdict.analysis.suggested_rewrite or "").strip() or None

    # The contextual rewriter is written for adults; a child gets the analyser's
    # age-appropriate suggestion or is simply asked to try different words.
    if not rewrite and sender_role != ROLE_CHILD and not verdict.unreviewed_by_ai:
        try:
            from app.services.aria import aria_service

            rewrite = await asyncio.wait_for(
                aria_service.generate_contextual_rewrite(
                    flagged_message=content,
                    thread_history=[],
                    flag_reason=verdict.analysis.reason or "Content flagged",
                    aria_mode="strict",
                ),
                timeout=_REWRITE_TIMEOUT_S,
            )
            rewrite = (rewrite or "").strip() or None
        except Exception as exc:  # noqa: BLE001 - no rewrite is a valid outcome
            logger.warning("[chat guard] rewrite generation failed: %s", exc)
            rewrite = None

    if not rewrite or len(rewrite) > 2000:
        return None, None
    if not _regex_acceptable(rewrite, analyser_sender_type):
        return None, None
    return rewrite, issue_rewrite_token(subject, family_file_id, rewrite)


# ---------------------------------------------------------------------------
# Copy
# ---------------------------------------------------------------------------


def sender_copy(verdict: Verdict, sender_role: str) -> str:
    """What the sender is told. Calm, honest, and never shaming for a child."""
    if sender_role == ROLE_CHILD:
        if verdict.action == ACTION_BLOCK:
            return (
                "That message can't be sent. Try different words, "
                "or talk to a grown-up you trust."
            )
        return "Let's try different words for that one."
    if verdict.action == ACTION_BLOCK:
        return (
            "This message can't be sent to a child on CommonGround. "
            "It was not delivered, and the attempt is on record for the family's parents."
        )
    return (
        "This message was not delivered as written. You can send the suggested "
        "wording or write a new message. The attempt is on record for the family's parents."
    )


def category_label(category: Optional[str]) -> str:
    return CATEGORY_LABELS.get(category or "", "content flagged by the safety check")


# ---------------------------------------------------------------------------
# Recording + notifying
# ---------------------------------------------------------------------------


async def record_event(
    db: AsyncSession,
    *,
    family_file_id: str,
    child_id: Optional[str],
    channel: str,
    sender_type: str,
    sender_id: str,
    sender_name: str,
    recipient_type: Optional[str],
    recipient_id: Optional[str],
    action_taken: str,
    severity: str,
    category: Optional[str],
    all_categories: Optional[List[str]] = None,
    reason: Optional[str] = None,
    original_content: Optional[str] = None,
    suggested_rewrite: Optional[str] = None,
    attachment_name: Optional[str] = None,
    analysis_source: Optional[str] = None,
    ai_unavailable: bool = False,
    message_id: Optional[str] = None,
) -> ChatSafetyEvent:
    event = ChatSafetyEvent(
        family_file_id=family_file_id,
        child_id=child_id,
        channel=channel,
        sender_type=sender_type,
        sender_id=str(sender_id),
        sender_name=(sender_name or "Unknown")[:200],
        recipient_type=recipient_type,
        recipient_id=str(recipient_id) if recipient_id else None,
        category=category,
        all_categories=all_categories or ([category] if category else []),
        severity=severity,
        reason=reason,
        original_content=original_content,
        suggested_rewrite=suggested_rewrite,
        attachment_name=attachment_name,
        action_taken=action_taken,
        analysis_source=analysis_source,
        ai_unavailable=ai_unavailable,
        message_id=message_id,
    )
    db.add(event)
    await db.flush()
    return event


async def record_verdict(
    db: AsyncSession,
    verdict: Verdict,
    *,
    action_taken: str,
    original_content: str,
    suggested_rewrite: Optional[str] = None,
    message_id: Optional[str] = None,
    **who: Any,
) -> ChatSafetyEvent:
    return await record_event(
        db,
        action_taken=action_taken,
        severity=verdict.severity,
        category=verdict.category,
        all_categories=verdict.categories,
        reason=verdict.analysis.reason,
        original_content=original_content,
        suggested_rewrite=suggested_rewrite,
        analysis_source=verdict.analysis.analysis_source,
        ai_unavailable=verdict.unreviewed_by_ai,
        message_id=message_id,
        **who,
    )


def _recipients(
    family_file: FamilyFile,
    *,
    sender_role: str,
    sender_id: str,
    severity: str,
    is_distress: bool,
) -> List[str]:
    """Who gets told. Contact: moderate or worse. Parent: the other parent,
    moderate or worse. Child: severe only, or a distress signal."""
    parents = [str(p) for p in (family_file.parent_a_id, family_file.parent_b_id) if p]
    level = SEVERITY_ORDER.get(SeverityLevel(severity), 0)
    moderate = SEVERITY_ORDER[SeverityLevel.MODERATE]
    severe = SEVERITY_ORDER[SeverityLevel.SEVERE]

    if sender_role == ROLE_CONTACT:
        return parents if level >= moderate else []
    if sender_role == ROLE_PARENT:
        if level < moderate:
            return []
        return [p for p in parents if p != str(sender_id)]
    # child
    if is_distress and level >= moderate:
        return parents
    return parents if level >= severe else []


def _notification_copy(
    event: ChatSafetyEvent, *, sender_role: str, child_name: str, is_distress: bool
) -> tuple[str, str]:
    label = category_label(event.category)
    not_delivered = (
        "It was not delivered."
        if event.action_taken in (ChatSafetyAction.BLOCKED, ChatSafetyAction.IMAGE_REFUSED)
        else "It was not delivered as written."
    )
    thing = "a picture" if event.action_taken == ChatSafetyAction.IMAGE_REFUSED else "a message"

    if sender_role == ROLE_CHILD:
        if is_distress:
            return (
                f"A gentle heads-up about {child_name}",
                f"{child_name} wrote something that suggests they may be having a hard "
                "time. It may be nothing serious. A calm check-in next time you talk "
                "could help. You can read the message in CommonGround.",
            )
        return (
            f"{thing.capitalize()} from {child_name} was held back",
            f"{child_name} tried to send {thing} that the safety check held back. "
            f"{not_delivered} {child_name} was not told off. A calm conversation may "
            "help. You can review it in CommonGround.",
        )
    if sender_role == ROLE_CONTACT:
        return (
            f"{thing.capitalize()} to {child_name} was held back",
            f"{event.sender_name} tried to send {child_name} {thing} that the safety "
            f"check flagged ({label}). {not_delivered} You can review it in CommonGround.",
        )
    return (
        f"{thing.capitalize()} to {child_name} was flagged",
        f"{thing.capitalize()} from {event.sender_name} to {child_name} was flagged by "
        f"the safety check ({label}). {not_delivered} You can review it in CommonGround.",
    )


async def notify_parents(
    db: AsyncSession,
    event: ChatSafetyEvent,
    *,
    family_file: Optional[FamilyFile],
    sender_role: str,
    child_name: str,
    is_distress: bool = False,
) -> List[str]:
    """In-app notification (email/push follow in the background). Best-effort:
    a notification failure never changes the moderation outcome."""
    if family_file is None:
        return []
    recipients = _recipients(
        family_file,
        sender_role=sender_role,
        sender_id=event.sender_id,
        severity=event.severity,
        is_distress=is_distress,
    )
    if not recipients:
        return []

    title, body = _notification_copy(
        event, sender_role=sender_role, child_name=child_name, is_distress=is_distress
    )
    event_id, child_id = event.id, event.child_id
    family_file_id = str(family_file.id)
    action_url = f"/family-files/{family_file_id}/my-circle"
    event.parents_notified = True
    notified: List[str] = []
    for parent_id in recipients:
        try:
            from app.services.notification_service import notification_service

            await notification_service.create(
                db=db,
                user_id=parent_id,
                notification_type="aria_intervention",
                title=title,
                body=body,
                action_url=action_url,
                family_file_id=family_file_id,
                metadata={
                    "safety_event_id": event_id,
                    "child_id": child_id,
                    "channel": event.channel,
                    "priority": "high" if event.severity == "severe" else "normal",
                },
            )
            notified.append(parent_id)
        except Exception as exc:  # noqa: BLE001
            logger.error("[chat guard] parent notification failed: %s", exc)
            try:
                await db.rollback()
            except Exception:  # noqa: BLE001
                pass
    return notified


async def get_family_file(db: AsyncSession, family_file_id: str) -> Optional[FamilyFile]:
    result = await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    return result.scalar_one_or_none()


# ---------------------------------------------------------------------------
# Pictures
# ---------------------------------------------------------------------------


@dataclass
class ImageCheck:
    ok: bool            # passed the check
    checked: bool       # False when the check itself could not run
    severity: str = "safe"
    explanation: Optional[str] = None


async def check_image(image_url: str) -> ImageCheck:
    """Run the vision check. Fail closed: any error means ``checked=False``."""
    try:
        from app.services.aria_inference import analyze_image_with_llm

        analysis = await asyncio.wait_for(
            asyncio.to_thread(analyze_image_with_llm, "circle-upload", image_url),
            timeout=_IMAGE_CHECK_TIMEOUT_S,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("[chat guard] image check failed to run: %s", exc)
        return ImageCheck(ok=False, checked=False)

    if not isinstance(analysis, dict) or analysis.get("error"):
        return ImageCheck(ok=False, checked=False)
    action = analysis.get("action")
    if action == "ALLOW":
        return ImageCheck(ok=True, checked=True)
    if action == "BLOCK":
        return ImageCheck(
            ok=False, checked=True, severity="severe",
            explanation=analysis.get("explanation"),
        )
    if action == "FLAG":
        return ImageCheck(
            ok=False, checked=True, severity="moderate",
            explanation=analysis.get("explanation"),
        )
    # Unknown verdict: we cannot say it was checked.
    return ImageCheck(ok=False, checked=False)


def url_hash(url: str) -> str:
    return hashlib.sha256(url.encode()).hexdigest()


async def find_issued_upload(
    db: AsyncSession, *, url: str, uploader_type: str, uploader_id: str
) -> Optional[CircleMessageUpload]:
    """The upload row for a URL this server issued to this sender, if any."""
    result = await db.execute(
        select(CircleMessageUpload).where(
            and_(
                CircleMessageUpload.url_hash == url_hash(url),
                CircleMessageUpload.uploader_type == uploader_type,
                CircleMessageUpload.uploader_id == str(uploader_id),
            )
        )
    )
    for upload in result.scalars().all():
        if upload.url == url:
            return upload
    return None
