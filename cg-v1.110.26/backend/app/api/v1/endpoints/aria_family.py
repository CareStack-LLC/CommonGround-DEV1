"""ARIA family features: settings, child wellbeing signal, alerts, parent end.

    GET  /aria-family/families/{family_file_id}/settings        both parents' choices + what applies
    PUT  /aria-family/families/{family_file_id}/settings        change your own choices
    GET  /aria-family/families/{family_file_id}/digest-preview  this week's counts (what the digest says)
    GET  /aria-family/alerts                                    calls that need a parent right now
    POST /aria-family/calls/{session_id}/end                    parent: end a Circle call now
    GET  /aria-family/calls/{session_id}/child-flag             child device: is the signal on?
    POST /aria-family/calls/{session_id}/child-flag             child device: {category, at} only

The child wellbeing signal is matched ON the child's device. Only a category
and a time reach this server: never audio, never words. The request body is
strict, so a payload with any other field (text, transcript...) is refused.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_child_user, require_parent_user
from app.models.family_file import FamilyFile
from app.models.kidcoms import ChildUser
from app.models.notification import Notification
from app.models.user import User
from app.services import aria_digest
from app.services import aria_family_settings as fam_settings
from app.services import call_monitor
from app.services.parental_consent import require_child_consent

logger = logging.getLogger(__name__)
router = APIRouter()

WellbeingCategory = Literal["distress", "hurt", "secrecy", "help"]
WELLBEING_CATEGORIES = ("distress", "hurt", "secrecy", "help")
SIGNAL_RATE_WINDOW = timedelta(minutes=5)
ALERT_SHOWN_FOR = timedelta(minutes=30)

# What ARIA checks, per channel. Plain words for the settings page.
WHAT_ARIA_CHECKS = [
    {
        "channel": "Calls with a Circle contact",
        "checks": "The adult's own device sends their microphone in short clips. ARIA turns them "
                  "into text and checks them. The child's audio is not sent for this.",
        "acts": "A private reminder to the adult, then their microphone and camera are paused, then "
                "the call ends. Serious content ends the call at once. Both parents are told.",
    },
    {
        "channel": "Parent and child calls",
        "checks": "The same check of the adult's microphone, for the topics your family watches. "
                  "Threats or abuse are always checked.",
        "acts": "A private reminder to the parent who spoke. If it happens again, the other parent "
                "gets a short, neutral summary. The call ends only for threats or abuse.",
    },
    {
        "channel": "Messages with your child",
        "checks": "Every message to or from your child is checked before it is delivered.",
        "acts": "Harmful messages are not delivered. Others can be sent with ARIA's suggested "
                "wording or rewritten.",
    },
    {
        "channel": "Child wellbeing signal",
        "checks": "On your child's device only, during calls, the device listens for a short list of "
                  "phrases like \"help me\". The child's speech is never recorded or sent.",
        "acts": "If a phrase is heard, only a category (such as \"asking for help\") is sent, and "
                "both parents get a calm heads-up.",
    },
]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

async def _family_for_parent(db: AsyncSession, family_file_id: str, user: User) -> FamilyFile:
    fam = (await db.execute(
        select(FamilyFile).where(FamilyFile.id == str(family_file_id))
    )).scalar_one_or_none()
    if fam is None or str(user.id) not in fam_settings.parent_ids(fam):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family file not found")
    return fam


def _settings_payload(fam: FamilyFile, user_id: str, rows: dict) -> dict:
    parents = fam_settings.parent_ids(fam)
    other = next((p for p in parents if p != str(user_id)), None)
    eff = fam_settings.merge([rows.get(p) for p in parents] or [None])
    return {
        "family_file_id": str(fam.id),
        "mine": fam_settings.as_dict(rows.get(str(user_id))),
        "other_parent": (
            {k: v for k, v in fam_settings.as_dict(rows.get(other)).items()
             if k in fam_settings.SAFETY_FIELDS}
            if other else None
        ),
        "effective": fam_settings.public_view(eff),
        "rule": "When the two parents' choices differ, the stricter one applies.",
        "what_aria_checks": WHAT_ARIA_CHECKS,
    }


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------

class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    strictness: Optional[Literal["standard", "strict"]] = None
    watch_court_talk: Optional[bool] = None
    watch_disparaging: Optional[bool] = None
    watch_adult_topics: Optional[bool] = None
    child_wellbeing_signal: Optional[bool] = None
    weekly_digest: Optional[bool] = None
    notify_push: Optional[bool] = None
    notify_email: Optional[bool] = None


@router.get("/families/{family_file_id}/settings")
async def get_settings(
    family_file_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_parent_user),
):
    fam = await _family_for_parent(db, family_file_id, current_user)
    rows = await fam_settings.rows_for_family(db, fam.id)
    return _settings_payload(fam, str(current_user.id), rows)


@router.put("/families/{family_file_id}/settings")
async def update_settings(
    family_file_id: str,
    body: SettingsUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_parent_user),
):
    fam = await _family_for_parent(db, family_file_id, current_user)
    try:
        await fam_settings.update(db, fam, str(current_user.id), body.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    rows = await fam_settings.rows_for_family(db, fam.id)
    return _settings_payload(fam, str(current_user.id), rows)


@router.get("/families/{family_file_id}/digest-preview")
async def digest_preview(
    family_file_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_parent_user),
):
    fam = await _family_for_parent(db, family_file_id, current_user)
    return await aria_digest.build_digest(db, fam, str(current_user.id))


# ---------------------------------------------------------------------------
# Alerts and "End call now"
# ---------------------------------------------------------------------------

@router.get("/alerts")
async def active_alerts(
    family_file_id: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_parent_user),
):
    """Calls that alerted this parent in the last 30 minutes and are still open."""
    since = datetime.utcnow() - ALERT_SHOWN_FOR
    q = select(Notification).where(
        Notification.user_id == str(current_user.id), Notification.created_at >= since,
    )
    if family_file_id:
        q = q.where(Notification.family_file_id == str(family_file_id))
    notes = (await db.execute(q.order_by(Notification.created_at.desc()))).scalars().all()
    seen, out = set(), []
    for n in notes:
        meta = n.metadata_json or {}
        call_id = meta.get("call_session_id")
        if meta.get("kind") != "call_alert" or not call_id or call_id in seen:
            continue
        seen.add(call_id)
        ref = await call_monitor.find_call(db, call_id)
        if ref is None or not call_monitor.call_is_live(ref):
            continue
        out.append({
            "call_session_id": call_id,
            "call_kind": ref.kind,
            "family_file_id": ref.family_file_id,
            "title": n.title,
            "body": n.body,
            "reason": meta.get("reason"),
            "at": n.created_at.isoformat(),
            "end_call_available": True,
        })
    return {"alerts": out}


@router.post("/calls/{session_id}/end")
async def end_call_now(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_parent_user),
):
    """A parent of the family ends a call between their child and a Circle contact.

    Not for calls between the other parent and the child: one parent can't end
    the other parent's call from here.
    """
    ref = await call_monitor.find_call(db, session_id)
    if ref is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Call not found")
    await _family_for_parent(db, ref.family_file_id, current_user)
    if not await call_monitor.is_circle_call(db, ref):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only calls with a Circle contact can be ended from here.",
        )
    ended = await call_monitor.end_call_by_parent(db, ref, str(current_user.id))
    await db.commit()
    return {"ended": ended, "already_over": not ended}


# ---------------------------------------------------------------------------
# Child wellbeing signal (child token)
# ---------------------------------------------------------------------------

class ChildFlagIn(BaseModel):
    """Exactly a category and a time. Any other field is refused (422)."""

    model_config = ConfigDict(extra="forbid")

    category: WellbeingCategory
    at: Optional[datetime] = None


async def _call_for_child(db: AsyncSession, session_id: str, child_user: ChildUser):
    ref = await call_monitor.find_call(db, session_id)
    if ref is None or ref.child_id != str(child_user.child_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Call not found")
    return ref


@router.get("/calls/{session_id}/child-flag")
async def child_flag_config(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    child_user: ChildUser = Depends(get_current_child_user),
):
    await require_child_consent(db, child_user.child_id)
    ref = await _call_for_child(db, session_id, child_user)
    eff = await fam_settings.effective(db, ref.family_file_id)
    return {"enabled": bool(eff.child_wellbeing_signal), "categories": list(WELLBEING_CATEGORIES)}


async def _recent_signal(db: AsyncSession, family_file_id: str, child_id: str, category: str) -> bool:
    since = datetime.utcnow() - SIGNAL_RATE_WINDOW
    metas = (await db.execute(
        select(Notification.metadata_json).where(
            Notification.family_file_id == str(family_file_id), Notification.created_at >= since,
        )
    )).scalars().all()
    return any(
        (m or {}).get("signal") == "child_wellbeing_signal"
        and (m or {}).get("child_id") == child_id and (m or {}).get("category") == category
        for m in metas
    )


@router.post("/calls/{session_id}/child-flag")
async def child_flag(
    session_id: str,
    body: ChildFlagIn,
    db: AsyncSession = Depends(get_db),
    child_user: ChildUser = Depends(get_current_child_user),
):
    """Record a wellbeing signal from the child's device and tell both parents calmly."""
    await require_child_consent(db, child_user.child_id)
    ref = await _call_for_child(db, session_id, child_user)
    eff = await fam_settings.effective(db, ref.family_file_id)
    if not eff.child_wellbeing_signal:
        return {"recorded": False, "reason": "off"}
    if not call_monitor.call_is_live(ref):
        return {"recorded": False, "reason": "call_over"}
    child_id = str(child_user.child_id)
    if await _recent_signal(db, ref.family_file_id, child_id, body.category):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                            detail="Already received", headers={"Retry-After": "300"})

    await call_monitor.record_child_signal(db, ref, body.category)
    meta = {"signal": "child_wellbeing_signal", "category": body.category, "child_id": child_id,
            "call_session_id": ref.id, "call_kind": ref.kind}

    if await call_monitor.is_circle_call(db, ref):
        # During a Circle call this is a trusted-adult alert with "End call now".
        mons = await call_monitor.monitors_for_call(db, **ref.ids())
        told = await call_monitor.send_call_alert(
            db, ref, "child_wellbeing_signal", mons[0] if mons else None, extra_metadata=meta)
    else:
        told = await _notify_signal(db, ref, body.category, meta)
    await db.commit()
    return {"recorded": True, "parents_notified": len(told)}


async def _notify_signal(db: AsyncSession, ref, category: str, meta: dict) -> list:
    fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == ref.family_file_id))).scalar_one()
    child = await call_monitor._child_name(db, ref.child_id)
    label = aria_digest.WELLBEING_LABELS.get(category, "a safety signal")
    body = (
        f"During a call, {child}'s device picked up words that can mean a child wants a "
        f"grown-up's help ({label}). It may be nothing. A calm check-in could help. "
        "No words or audio were recorded."
    )
    told = []
    for parent_id in fam_settings.parent_ids(fam):
        if await fam_settings.notify_parent(
            db, user_id=parent_id, family_file_id=ref.family_file_id,
            title=f"A gentle heads-up about {child}", body=body,
            action_url=f"/family-files/{ref.family_file_id}/aria", metadata=meta,
            push_tag=f"wellbeing-{ref.id}",
        ):
            told.append(parent_id)
    return told
