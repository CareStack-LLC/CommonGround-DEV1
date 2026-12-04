"""Shared activity history: what each parent did together with the child.

Only joint activities: KidSpace calls a parent and the child were both on
(the call connected), the games, books and shorts opened on those calls, and
Goodnight calls. What the child did alone, or with a Circle contact, is not
included.

Nothing new is stored: the history is read from the call records
(``kidcoms_sessions``), Goodnight presets (``kidspace_goodnight_calls``) and
the Watch Together audit trail. Only the last ``HISTORY_DAYS`` days are shown
(usage-level retention, docs/legal/DATA_RETENTION_POLICY.md).

Both parents see both lists, each parent's own list on its own. There are no
totals and no comparison between the parents, by design.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Dict, List, Optional

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import AuditLog
from app.models.call_window import GoodnightCall
from app.models.child import Child
from app.models.family_file import FamilyFile
from app.models.kidcoms import KidComsSession, ParticipantType, SessionStatus
from app.models.user import User

HISTORY_DAYS = 90

KIND_CALL = "call"
KIND_GAME = "game"
KIND_BOOK = "book"
KIND_SHORT = "short"
KIND_GOODNIGHT = "goodnight"


@dataclass
class ActivityItem:
    id: str
    kind: str
    title: str
    child_id: str
    child_name: str
    at: datetime
    duration_seconds: Optional[int] = None


@dataclass
class ParentHistory:
    parent_id: str
    first_name: str
    items: List[ActivityItem] = field(default_factory=list)


def _duration(s: KidComsSession) -> Optional[int]:
    if s.duration_seconds:
        return int(s.duration_seconds)
    if s.started_at and s.ended_at:
        return max(0, int((s.ended_at - s.started_at).total_seconds()))
    return None


def _parent_ids_on(s: KidComsSession, parent_ids: List[str]) -> List[str]:
    on = {
        str(p.get("id")) for p in (s.participants or [])
        if p.get("type") == ParticipantType.PARENT.value
    }
    return [pid for pid in parent_ids if pid in on]


async def shared_history(
    db: AsyncSession,
    family: FamilyFile,
    *,
    child_id: Optional[str] = None,
    now: Optional[datetime] = None,
) -> List[ParentHistory]:
    now = now or datetime.utcnow()
    since = now - timedelta(days=HISTORY_DAYS)
    parent_ids = [str(p) for p in (family.parent_a_id, family.parent_b_id) if p]

    users = (await db.execute(select(User).where(User.id.in_(parent_ids)))).scalars().all()
    names = {str(u.id): (u.first_name or "Parent") for u in users}
    out: Dict[str, ParentHistory] = {
        pid: ParentHistory(parent_id=pid, first_name=names.get(pid, "Parent")) for pid in parent_ids
    }

    child_q = select(Child).where(Child.family_file_id == family.id)
    if child_id:
        child_q = child_q.where(Child.id == child_id)
    children = {str(c.id): c for c in (await db.execute(child_q)).scalars().all()}
    if not children:
        return list(out.values())

    sessions = (
        await db.execute(
            select(KidComsSession).where(
                and_(
                    KidComsSession.family_file_id == family.id,
                    KidComsSession.child_id.in_(list(children)),
                    # Connected: started_at is set when the person called joins.
                    KidComsSession.started_at.isnot(None),
                    KidComsSession.started_at >= since,
                    KidComsSession.status.in_(
                        [SessionStatus.COMPLETED.value, SessionStatus.ACTIVE.value]
                    ),
                    # A call with a Circle contact is not time with a parent.
                    KidComsSession.circle_contact_id.is_(None),
                )
            )
        )
    ).scalars().all()
    if not sessions:
        return list(out.values())

    session_ids = [s.id for s in sessions]
    goodnights = {
        g.session_id: g
        for g in (
            await db.execute(select(GoodnightCall).where(GoodnightCall.session_id.in_(session_ids)))
        ).scalars().all()
    }
    picks = (
        await db.execute(
            select(AuditLog).where(
                and_(
                    AuditLog.action == "theater.content_selected",
                    AuditLog.resource_type == "kidcoms_session",
                    AuditLog.resource_id.in_(session_ids),
                )
            )
        )
    ).scalars().all()
    picks_by_session: Dict[str, List[AuditLog]] = {}
    for a in picks:
        picks_by_session.setdefault(str(a.resource_id), []).append(a)

    for s in sessions:
        child = children.get(str(s.child_id))
        cname = (child.first_name if child else None) or "Child"
        for pid in _parent_ids_on(s, parent_ids):
            items = out[pid].items
            gn = goodnights.get(s.id)
            if gn is not None:
                what = gn.content_title or ("a story" if gn.content_kind == "story" else "a calm game")
                items.append(ActivityItem(
                    id=f"{s.id}:goodnight", kind=KIND_GOODNIGHT, title=f"Goodnight call: {what}",
                    child_id=str(s.child_id), child_name=cname, at=s.started_at,
                    duration_seconds=_duration(s),
                ))
                continue
            if s.session_type == "arcade":
                items.append(ActivityItem(
                    id=s.id, kind=KIND_GAME, title="Played a game", child_id=str(s.child_id),
                    child_name=cname, at=s.started_at, duration_seconds=_duration(s),
                ))
            else:
                items.append(ActivityItem(
                    id=s.id, kind=KIND_CALL,
                    title="Voice call" if s.session_type == "voice_call" else "Video call",
                    child_id=str(s.child_id), child_name=cname, at=s.started_at,
                    duration_seconds=_duration(s),
                ))
            seen = set()
            for a in picks_by_session.get(s.id, []):
                meta = a.extra_metadata or {}
                title = (meta.get("content_title") or "").strip()[:200]
                ctype = meta.get("content_type")
                kind = KIND_BOOK if ctype == "pdf" else KIND_SHORT
                key = (kind, title)
                if key in seen:
                    continue
                seen.add(key)
                label = ("Read together" if kind == KIND_BOOK else "Watched together") + (
                    f": {title}" if title else ""
                )
                items.append(ActivityItem(
                    id=f"{s.id}:{a.id}", kind=kind, title=label, child_id=str(s.child_id),
                    child_name=cname, at=getattr(a, "created_at", None) or s.started_at,
                ))

    for h in out.values():
        h.items.sort(key=lambda i: i.at, reverse=True)
    return list(out.values())
