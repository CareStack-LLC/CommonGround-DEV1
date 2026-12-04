"""KidSpace call windows and Goodnight calls.

Parents (both must approve) agree when the parent who doesn't have the
children may call them. The server enforces the windows when a call is
started (see ``kidcoms.create_session`` / ``create_child_session``); these
routes manage the rules and show the current state to parents and children.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_child_user, get_current_user
from app.models.call_window import (
    GOODNIGHT_GOODBYE_SECONDS,
    GOODNIGHT_MAX_MINUTES,
    OCCASION_DAILY,
    RULE_ACTIVE,
    RULE_PENDING,
    CallWindowRule,
    GoodnightCall,
)
from app.models.child import Child
from app.models.family_file import FamilyFile
from app.models.kidcoms import ChildUser
from app.models.user import User
from app.services import call_windows as svc

logger = logging.getLogger(__name__)
router = APIRouter()


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class RuleIn(BaseModel):
    occasion: str = Field(OCCASION_DAILY, pattern=r"^(daily|child_birthday)$")
    days_of_week: List[int] = Field(default_factory=list, max_length=7)
    start_time: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end_time: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    label: Optional[str] = Field(None, max_length=120)


class RuleOut(BaseModel):
    id: str
    occasion: str
    days_of_week: List[int]
    start_time: Optional[str]
    end_time: Optional[str]
    label: Optional[str]
    description: str
    status: str
    proposed_by: str
    proposed_by_me: bool
    approved_by_me: bool
    waiting_for_me: bool
    retire_requested_by: Optional[str]
    retire_waiting_for_me: bool
    created_at: datetime


class SettingsIn(BaseModel):
    goodnight_minutes: int = Field(..., ge=1, le=GOODNIGHT_MAX_MINUTES)


class ParentCallState(BaseModel):
    parent_id: str
    first_name: str
    has_child_now: Optional[bool]  # None when the calendar doesn't say
    can_call_now: bool
    reason: str
    next_window_label: Optional[str] = None
    next_window_at: Optional[str] = None


class ChildCallState(BaseModel):
    child_id: str
    first_name: str
    parents: List[ParentCallState]


class FamilyCallWindows(BaseModel):
    family_file_id: str
    timezone: str
    rules: List[RuleOut]
    goodnight_minutes: int
    goodnight_max_minutes: int = GOODNIGHT_MAX_MINUTES
    children: List[ChildCallState]


class ChildCallWindowStatus(BaseModel):
    """What a child sees: whether they can call each parent right now."""
    parents: List[ParentCallState]
    goodnight_minutes: int


class GoodnightStatus(BaseModel):
    session_id: str
    minutes: int
    content_kind: str
    content_id: Optional[str]
    content_title: Optional[str]
    timer_ends_at: str      # the story/game time is over: "Time for bed"
    ends_at: str            # the goodbye minute is over: the call is ended
    seconds_left: int       # until timer_ends_at (0 when in the goodbye minute)
    goodbye_seconds_left: int
    ended: bool
    started: bool = True    # False while ringing: the timer hasn't started


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _family_for_parent(db: AsyncSession, family_file_id: str, user: User) -> FamilyFile:
    family = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == family_file_id))
    ).scalar_one_or_none()
    if not family:
        raise HTTPException(status_code=404, detail="Family file not found")
    if str(user.id) not in (str(family.parent_a_id), str(family.parent_b_id or "")):
        raise HTTPException(status_code=403, detail="You do not have access to this family file")
    return family


async def _rule_for_parent(db: AsyncSession, rule_id: str, user: User):
    rule = (
        await db.execute(select(CallWindowRule).where(CallWindowRule.id == rule_id))
    ).scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=404, detail="Call window not found")
    family = await _family_for_parent(db, rule.family_file_id, user)
    return family, rule


def _rule_out(family: FamilyFile, rule: CallWindowRule, user_id: str) -> RuleOut:
    slot = svc.parent_slot(family, user_id)
    mine = rule.approved_by_parent_a_at if slot == "a" else rule.approved_by_parent_b_at
    return RuleOut(
        id=rule.id,
        occasion=rule.occasion,
        days_of_week=list(rule.days_of_week or []),
        start_time=rule.start_time,
        end_time=rule.end_time,
        label=rule.label,
        description=svc.describe_rule(rule),
        status=rule.status,
        proposed_by=rule.proposed_by,
        proposed_by_me=str(rule.proposed_by) == str(user_id),
        approved_by_me=mine is not None,
        waiting_for_me=rule.status == RULE_PENDING and mine is None,
        retire_requested_by=rule.retire_requested_by,
        retire_waiting_for_me=(
            rule.status == RULE_ACTIVE
            and rule.retire_requested_by is not None
            and str(rule.retire_requested_by) != str(user_id)
        ),
        created_at=rule.created_at,
    )


async def _parents(db: AsyncSession, family: FamilyFile) -> List[User]:
    ids = [i for i in (family.parent_a_id, family.parent_b_id) if i]
    users = (await db.execute(select(User).where(User.id.in_(ids)))).scalars().all()
    by_id = {str(u.id): u for u in users}
    return [by_id[str(i)] for i in ids if str(i) in by_id]


async def _states_for_child(
    db: AsyncSession, family: FamilyFile, child: Child, parents: List[User]
) -> List[ParentCallState]:
    out = []
    for p in parents:
        d = await svc.check_parent_child_call(db, family, child, str(p.id))
        out.append(ParentCallState(
            parent_id=str(p.id),
            first_name=p.first_name or "Parent",
            has_child_now=None if d.custodial_parent_id is None else d.custodial_parent_id == str(p.id),
            can_call_now=d.allowed,
            reason=d.reason,
            next_window_label=d.next_window_label,
            next_window_at=(d.next_window_at.isoformat() + "Z") if d.next_window_at else None,
        ))
    return out


async def _notify_other_parent(db: AsyncSession, family: FamilyFile, user: User, title: str, body: str) -> None:
    other = family.parent_b_id if str(family.parent_a_id) == str(user.id) else family.parent_a_id
    if not other:
        return
    try:
        from app.services.push import push_service

        await push_service.send_notification(
            db=db, user_id=str(other), title=title, body=body,
            url=f"/family-files/{family.id}/kidspace/schedule", tag=f"call-windows-{family.id}",
            data={"type": "call_window", "family_file_id": str(family.id)},
        )
    except Exception as e:  # noqa: BLE001
        logger.warning("call windows: notify failed: %s", e)


def _rule_error(e: Exception) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


# ---------------------------------------------------------------------------
# Parent: rules and settings
# ---------------------------------------------------------------------------


@router.get("/family/{family_file_id}", response_model=FamilyCallWindows)
async def get_family_call_windows(
    family_file_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    family = await _family_for_parent(db, family_file_id, current_user)
    rules = (
        await db.execute(
            select(CallWindowRule)
            .where(CallWindowRule.family_file_id == family.id)
            .order_by(CallWindowRule.created_at.desc())
        )
    ).scalars().all()
    shown = [r for r in rules if r.status in (RULE_ACTIVE, RULE_PENDING)]
    prefs = await svc.get_call_settings(db, str(family.id))
    tz = await svc.family_timezone(db, family)
    parents = await _parents(db, family)
    children = (
        await db.execute(select(Child).where(Child.family_file_id == family.id))
    ).scalars().all()
    child_states = [
        ChildCallState(
            child_id=str(c.id), first_name=c.first_name or "Child",
            parents=await _states_for_child(db, family, c, parents),
        )
        for c in children
    ]
    await db.commit()
    return FamilyCallWindows(
        family_file_id=str(family.id),
        timezone=str(tz.key),
        rules=[_rule_out(family, r, current_user.id) for r in shown],
        goodnight_minutes=svc.clamp_goodnight_minutes(prefs.goodnight_minutes),
        children=child_states,
    )


@router.post("/family/{family_file_id}/rules", response_model=RuleOut, status_code=201)
async def propose_call_window(
    family_file_id: str,
    body: RuleIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    family = await _family_for_parent(db, family_file_id, current_user)
    try:
        rule = svc.propose_rule(
            family, current_user.id, occasion=body.occasion, days_of_week=body.days_of_week,
            start_time=body.start_time, end_time=body.end_time, label=body.label,
        )
    except svc.RuleError as e:
        raise _rule_error(e)
    db.add(rule)
    await db.commit()
    await db.refresh(rule)
    if rule.status == RULE_PENDING:
        await _notify_other_parent(
            db, family, current_user, "Call times to review",
            f"{current_user.first_name or 'The other parent'} suggested call times: "
            f"{svc.describe_rule(rule)}. They start once you approve.",
        )
    return _rule_out(family, rule, current_user.id)


@router.post("/rules/{rule_id}/approve", response_model=RuleOut)
async def approve_call_window(
    rule_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    family, rule = await _rule_for_parent(db, rule_id, current_user)
    try:
        svc.approve_rule(family, rule, current_user.id)
    except svc.RuleError as e:
        raise _rule_error(e)
    await db.commit()
    await db.refresh(rule)
    if rule.status == RULE_ACTIVE:
        await _notify_other_parent(
            db, family, current_user, "Call times agreed",
            f"Both of you approved: {svc.describe_rule(rule)}.",
        )
    return _rule_out(family, rule, current_user.id)


@router.post("/rules/{rule_id}/decline", response_model=RuleOut)
async def decline_call_window(
    rule_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    family, rule = await _rule_for_parent(db, rule_id, current_user)
    try:
        svc.decline_rule(family, rule, current_user.id)
    except svc.RuleError as e:
        raise _rule_error(e)
    await db.commit()
    await db.refresh(rule)
    return _rule_out(family, rule, current_user.id)


@router.post("/rules/{rule_id}/retire", response_model=RuleOut)
async def retire_call_window(
    rule_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """First parent asks to end the window; it ends when the other confirms."""
    family, rule = await _rule_for_parent(db, rule_id, current_user)
    try:
        svc.request_retire(family, rule, current_user.id)
    except svc.RuleError as e:
        raise _rule_error(e)
    await db.commit()
    await db.refresh(rule)
    if rule.status == RULE_ACTIVE and rule.retire_requested_by:
        await _notify_other_parent(
            db, family, current_user, "Call times to review",
            f"{current_user.first_name or 'The other parent'} asked to stop the call time "
            f"\"{svc.describe_rule(rule)}\". It stays until you agree.",
        )
    return _rule_out(family, rule, current_user.id)


@router.post("/rules/{rule_id}/keep", response_model=RuleOut)
async def keep_call_window(
    rule_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Withdraw (or turn down) a request to end a window: it stays."""
    family, rule = await _rule_for_parent(db, rule_id, current_user)
    svc.cancel_retire(family, rule, current_user.id)
    await db.commit()
    await db.refresh(rule)
    return _rule_out(family, rule, current_user.id)


@router.put("/family/{family_file_id}/settings")
async def update_call_settings(
    family_file_id: str,
    body: SettingsIn,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    family = await _family_for_parent(db, family_file_id, current_user)
    prefs = await svc.get_call_settings(db, str(family.id))
    prefs.goodnight_minutes = svc.clamp_goodnight_minutes(body.goodnight_minutes)
    prefs.updated_by = str(current_user.id)
    await db.commit()
    return {"goodnight_minutes": prefs.goodnight_minutes}


# ---------------------------------------------------------------------------
# Child: can I call now?
# ---------------------------------------------------------------------------


@router.get("/child/status", response_model=ChildCallWindowStatus)
async def child_call_window_status(
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    family = (
        await db.execute(select(FamilyFile).where(FamilyFile.id == current_child.family_file_id))
    ).scalar_one_or_none()
    child = (
        await db.execute(select(Child).where(Child.id == current_child.child_id))
    ).scalar_one_or_none()
    if not family or not child:
        raise HTTPException(status_code=404, detail="Not found")
    parents = await _parents(db, family)
    states = await _states_for_child(db, family, child, parents)
    prefs = await svc.get_call_settings(db, str(family.id))
    await db.commit()
    return ChildCallWindowStatus(
        parents=states, goodnight_minutes=svc.clamp_goodnight_minutes(prefs.goodnight_minutes)
    )


# ---------------------------------------------------------------------------
# Goodnight: timer state (and the server-side end)
# ---------------------------------------------------------------------------


async def _goodnight_row(db: AsyncSession, session_id: str) -> GoodnightCall:
    gn = (
        await db.execute(select(GoodnightCall).where(GoodnightCall.session_id == session_id))
    ).scalar_one_or_none()
    if not gn:
        raise HTTPException(status_code=404, detail="Not a Goodnight call")
    return gn


def _iso(dt: datetime) -> str:
    return dt.isoformat() + "Z"


async def _goodnight_status(db: AsyncSession, gn: GoodnightCall) -> GoodnightStatus:
    now = datetime.utcnow()
    # The server ends the call when the deadline has passed, whoever asks.
    # (This also moves the deadline to started_at once the call connects.)
    if await svc.enforce_goodnight_deadline(db, gn, now=now):
        await db.commit()
    session = await svc.session_of(db, gn)
    started = session is not None and session.started_at is not None
    await db.commit()
    timer_end = gn.ends_at - timedelta(seconds=GOODNIGHT_GOODBYE_SECONDS)
    if not started and gn.ended_at is None:
        # Still ringing: the timer hasn't started.
        return GoodnightStatus(
            session_id=gn.session_id, minutes=gn.minutes, content_kind=gn.content_kind,
            content_id=gn.content_id, content_title=gn.content_title,
            timer_ends_at=_iso(timer_end), ends_at=_iso(gn.ends_at),
            seconds_left=gn.minutes * 60, goodbye_seconds_left=GOODNIGHT_GOODBYE_SECONDS,
            ended=False, started=False,
        )
    return GoodnightStatus(
        started=started,
        session_id=gn.session_id,
        minutes=gn.minutes,
        content_kind=gn.content_kind,
        content_id=gn.content_id,
        content_title=gn.content_title,
        timer_ends_at=_iso(timer_end),
        ends_at=_iso(gn.ends_at),
        seconds_left=max(0, int((timer_end - now).total_seconds())),
        goodbye_seconds_left=max(0, int((gn.ends_at - max(now, timer_end)).total_seconds())),
        ended=gn.ended_at is not None,
    )


@router.get("/goodnight/{session_id}", response_model=GoodnightStatus)
async def goodnight_status_parent(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    gn = await _goodnight_row(db, session_id)
    await _family_for_parent(db, gn.family_file_id, current_user)
    return await _goodnight_status(db, gn)


@router.get("/child/goodnight/{session_id}", response_model=GoodnightStatus)
async def goodnight_status_child(
    session_id: str,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    gn = await _goodnight_row(db, session_id)
    if str(gn.child_id) != str(current_child.child_id):
        raise HTTPException(status_code=404, detail="Not a Goodnight call")
    return await _goodnight_status(db, gn)


@router.post("/goodnight/{session_id}/end", response_model=GoodnightStatus)
async def goodnight_end_parent(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    gn = await _goodnight_row(db, session_id)
    await _family_for_parent(db, gn.family_file_id, current_user)
    await svc.end_goodnight_call(db, gn, reason="ended_by_parent")
    await db.commit()
    return await _goodnight_status(db, gn)


@router.post("/child/goodnight/{session_id}/end", response_model=GoodnightStatus)
async def goodnight_end_child(
    session_id: str,
    current_child: ChildUser = Depends(get_current_child_user),
    db: AsyncSession = Depends(get_db),
):
    gn = await _goodnight_row(db, session_id)
    if str(gn.child_id) != str(current_child.child_id):
        raise HTTPException(status_code=404, detail="Not a Goodnight call")
    await svc.end_goodnight_call(db, gn, reason="ended_by_child")
    await db.commit()
    return await _goodnight_status(db, gn)
