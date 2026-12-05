"""AI-supervised visits API (fallback / client-relay mode).

Profiles (both parents agree):
  POST /supervision/family-files/{id}/profiles      propose rules for one parent
  POST /supervision/profiles/{id}/approve           the other parent approves
  POST /supervision/profiles/{id}/revoke            the NON-supervised parent ends it
  GET  /supervision/family-files/{id}/profiles
  GET  /supervision/family-files/{id}/sessions      past and live supervised visits

Live sessions (started automatically when a supervised parent joins a call):
  POST /supervision/sessions/{id}/audio     supervised parent's own mic chunk
  POST /supervision/sessions/{id}/resume    supervised parent acknowledges a pause
  POST /supervision/sessions/{id}/end       either parent ends the visit
  GET  /supervision/sessions/{id}/report    either parent
"""

from __future__ import annotations

from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.family_file import FamilyFile
from app.models.kidcoms import KidComsSession
from app.models.supervision import DEFAULT_PROHIBITED_TOPICS, SupervisedSession, SupervisionProfile
from app.models.user import User
from app.services import supervision as svc

router = APIRouter()

MAX_CHUNK_BYTES = 2 * 1024 * 1024


async def _family(db: AsyncSession, family_file_id: str, user: User) -> FamilyFile:
    fam = (await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))).scalar_one_or_none()
    if not fam or user.id not in (fam.parent_a_id, fam.parent_b_id):
        raise HTTPException(status_code=404, detail="Not found")
    return fam


def _other(fam: FamilyFile, user_id: str) -> Optional[str]:
    return fam.parent_b_id if user_id == fam.parent_a_id else fam.parent_a_id


class Window(BaseModel):
    weekday: int = Field(..., ge=0, le=6)
    start: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    end: str = Field(..., pattern=r"^\d{2}:\d{2}$")


class ProfileIn(BaseModel):
    supervised: str = Field(..., pattern="^(me|other)$")
    prohibited_topics: Optional[List[str]] = None
    max_duration_minutes: int = Field(60, ge=10, le=240)
    allowed_windows: Optional[List[Window]] = None


class ProfileOut(BaseModel):
    id: str
    supervised_parent_id: str
    prohibited_topics: List[str]
    max_duration_minutes: int
    allowed_windows: Optional[list]
    source: str
    status: str
    created_by: str
    approved_by: Optional[str] = None
    approved_at: Optional[datetime] = None
    created_at: Optional[datetime] = None


def _profile_out(p: SupervisionProfile) -> ProfileOut:
    return ProfileOut(
        id=p.id, supervised_parent_id=p.supervised_parent_id,
        prohibited_topics=p.prohibited_topics or DEFAULT_PROHIBITED_TOPICS,
        max_duration_minutes=p.max_duration_minutes, allowed_windows=p.allowed_windows,
        source=p.source, status=p.status, created_by=p.created_by,
        approved_by=p.approved_by, approved_at=p.approved_at, created_at=p.created_at,
    )


async def _require_flag(db: AsyncSession, family_file_id: str) -> None:
    from app.services import feature_flags
    from app.services.feature_gate import feature_gate

    # Plan first (Complete): the per-family flag can only further restrict.
    await feature_gate.ensure_family_plan(db, family_file_id, "supervised_visits")
    if not await feature_flags.is_enabled(db, family_file_id, "supervised_visits"):
        raise HTTPException(status_code=403, detail="Supervised visits aren't enabled for this family yet.")


@router.post("/family-files/{family_file_id}/profiles", response_model=ProfileOut)
async def propose_profile(
    family_file_id: str, body: ProfileIn,
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> ProfileOut:
    fam = await _family(db, family_file_id, current_user)
    await _require_flag(db, fam.id)
    supervised = current_user.id if body.supervised == "me" else _other(fam, current_user.id)
    if not supervised:
        raise HTTPException(status_code=409, detail="The other parent hasn't joined yet.")
    topics = [t.strip() for t in (body.prohibited_topics or DEFAULT_PROHIBITED_TOPICS) if t.strip()][:20]
    p = SupervisionProfile(
        family_file_id=fam.id, supervised_parent_id=supervised, prohibited_topics=topics,
        max_duration_minutes=body.max_duration_minutes,
        allowed_windows=[w.model_dump() for w in body.allowed_windows] if body.allowed_windows else None,
        created_by=current_user.id, status="pending",
    )
    db.add(p)
    await db.commit()
    return _profile_out(p)


async def _profile_for(db, profile_id: str, user: User):
    p = (await db.execute(select(SupervisionProfile).where(SupervisionProfile.id == profile_id))).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Not found")
    fam = await _family(db, p.family_file_id, user)
    return p, fam


@router.post("/profiles/{profile_id}/approve", response_model=ProfileOut)
async def approve_profile(
    profile_id: str, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> ProfileOut:
    p, fam = await _profile_for(db, profile_id, current_user)
    if current_user.id == p.created_by:
        raise HTTPException(status_code=403, detail="The other parent approves these rules.")
    if p.status != "pending":
        raise HTTPException(status_code=409, detail=f"These rules are already {p.status}.")
    # One active profile per supervised parent: the new one replaces the old.
    for old in (await db.execute(select(SupervisionProfile).where(
        SupervisionProfile.family_file_id == fam.id,
        SupervisionProfile.supervised_parent_id == p.supervised_parent_id,
        SupervisionProfile.status == "active",
    ))).scalars().all():
        old.status = "revoked"
    p.status, p.approved_by, p.approved_at = "active", current_user.id, datetime.utcnow()
    await db.commit()
    return _profile_out(p)


@router.post("/profiles/{profile_id}/revoke", response_model=ProfileOut)
async def revoke_profile(
    profile_id: str, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> ProfileOut:
    p, fam = await _profile_for(db, profile_id, current_user)
    if p.source == "court_order":
        raise HTTPException(status_code=403, detail="Court-ordered supervision can only change by court order.")
    if current_user.id == p.supervised_parent_id and p.status == "active":
        raise HTTPException(status_code=403, detail="The supervised parent can't turn supervision off.")
    p.status = "revoked"
    await db.commit()
    return _profile_out(p)


@router.get("/family-files/{family_file_id}/profiles", response_model=List[ProfileOut])
async def list_profiles(
    family_file_id: str, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> List[ProfileOut]:
    fam = await _family(db, family_file_id, current_user)
    rows = (await db.execute(select(SupervisionProfile).where(SupervisionProfile.family_file_id == fam.id)
                             .order_by(SupervisionProfile.created_at.desc()))).scalars().all()
    return [_profile_out(p) for p in rows]


class SessionSummary(BaseModel):
    id: str
    kidcoms_session_id: str
    child_id: Optional[str] = None
    supervised_parent_id: str
    status: str
    outcome: Optional[str] = None
    started_at: datetime
    ended_at: Optional[datetime] = None
    strikes: int


@router.get("/family-files/{family_file_id}/sessions", response_model=List[SessionSummary])
async def list_sessions(
    family_file_id: str,
    child_id: Optional[str] = None,
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> List[SessionSummary]:
    """Supervised visits for this family, newest first (either parent)."""
    fam = await _family(db, family_file_id, current_user)
    q = (
        select(SupervisedSession, KidComsSession.child_id)
        .outerjoin(KidComsSession, KidComsSession.id == SupervisedSession.kidcoms_session_id)
        .where(SupervisedSession.family_file_id == fam.id)
    )
    if child_id:
        q = q.where(KidComsSession.child_id == child_id)
    rows = (await db.execute(q.order_by(SupervisedSession.started_at.desc()).limit(limit))).all()
    return [
        SessionSummary(
            id=s.id, kidcoms_session_id=s.kidcoms_session_id, child_id=cid,
            supervised_parent_id=s.supervised_parent_id, status=s.status, outcome=s.outcome,
            started_at=s.started_at, ended_at=s.ended_at, strikes=s.strikes,
        )
        for s, cid in rows
    ]


# ---------------------------------------------------------------------------
# Live session
# ---------------------------------------------------------------------------

async def _session_for(db, session_id: str, user: User):
    sup = (await db.execute(select(SupervisedSession).where(SupervisedSession.id == session_id))).scalar_one_or_none()
    if not sup:
        raise HTTPException(status_code=404, detail="Not found")
    fam = await _family(db, sup.family_file_id, user)
    profile = (await db.execute(select(SupervisionProfile).where(SupervisionProfile.id == sup.profile_id))).scalar_one()
    return sup, fam, profile


@router.post("/sessions/{session_id}/audio")
async def relay_audio(
    session_id: str, audio: UploadFile = File(...),
    mic_state: Optional[str] = Form(None, max_length=10),
    db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> dict:
    """The supervised parent's device sends ~8s of its own microphone audio.

    `mic_state` is the device's Daily local-audio state ("live" or "muted").
    A heartbeat without audio must say "muted"; it is cross-checked with Daily
    when Daily reports it, and otherwise recorded as a self-reported mute.
    """
    from app.services.transcription import transcription_service

    sup, fam, profile = await _session_for(db, session_id, current_user)
    if current_user.id != sup.supervised_parent_id:
        raise HTTPException(status_code=403, detail="Only the supervised parent's device sends audio.")
    if sup.status == "ended":
        return {"action": "ended", "status": sup.status}
    data = await audio.read(MAX_CHUNK_BYTES + 1)
    if len(data) > MAX_CHUNK_BYTES:
        raise HTTPException(status_code=413, detail="Audio chunk too large")
    if len(data) < 1024:
        # No audio: only a heartbeat that says "muted" counts as alive-and-quiet.
        result = await svc.record_muted_heartbeat(db, sup, profile, mic_state)
    else:
        fmt = "mp4" if "mp4" in (audio.content_type or "") else "webm"
        transcript = await transcription_service.transcribe_checked(data, audio_format=fmt)
        if not transcript.ok:
            # Failure is not silence: count it, record the gap, pause after 3.
            result = await svc.record_unchecked(db, sup, "transcription_failed")
        else:
            result = await svc.process_transcript(db, sup, profile, transcript.text)
    await db.commit()
    return {**result, "status": sup.status, "strikes": sup.strikes}


@router.post("/sessions/{session_id}/resume")
async def acknowledge_and_resume(
    session_id: str, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> dict:
    sup, fam, profile = await _session_for(db, session_id, current_user)
    if current_user.id != sup.supervised_parent_id:
        raise HTTPException(status_code=403, detail="The supervised parent acknowledges the pause.")
    if sup.status != "paused":
        raise HTTPException(status_code=409, detail="The visit isn't paused.")
    await svc.resume(db, sup, "Supervised parent acknowledged the visit rules")
    await db.commit()
    return {"status": sup.status}


@router.post("/sessions/{session_id}/end")
async def end_visit(
    session_id: str, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> dict:
    sup, fam, profile = await _session_for(db, session_id, current_user)
    await svc.end(db, sup, "completed", "Visit ended by a parent")
    await db.commit()
    return {"status": sup.status, "outcome": sup.outcome}


@router.get("/sessions/{session_id}/report")
async def session_report(
    session_id: str, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user),
) -> dict:
    sup, fam, profile = await _session_for(db, session_id, current_user)
    report = await svc.build_report(db, sup)
    child_id = (
        await db.execute(select(KidComsSession.child_id).where(KidComsSession.id == sup.kidcoms_session_id))
    ).scalar_one_or_none()
    return {
        **report,
        "family_file_id": fam.id,
        "child_id": child_id,
        "supervised_parent_id": sup.supervised_parent_id,
        "max_duration_minutes": profile.max_duration_minutes,
    }
