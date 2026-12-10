"""Per-child KidSpace activity for parents (PAR-04): what a child watched,
read and who they called.

Watching and reading are recorded by the playback grant endpoints
(``/kidspace/playback/start`` and ``/renew``): each grant a child gets for a
title starts or extends one stretch (``KidSpaceActivity``). Only the title id,
the kind and two times are kept (COPPA data minimisation), for
``HISTORY_DAYS`` days (docs/legal/DATA_RETENTION_POLICY.md, "Watching and
reading history"). Calls are not stored again: they are read from the call
records (``kidcoms_sessions`` and ``circle_call_sessions``).

Only a parent on the child's family file may read a child's history; the
child never can (endpoint ``/kidspace-activity/children/{child_id}``).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Dict, List, Optional

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.circle import CircleContact
from app.models.circle_call import CircleCallSession
from app.models.kidcoms import KidComsSession, KidSpaceActivity, ParticipantType, SessionStatus
from app.models.kidspace_media import KidSpaceBook, KidSpaceMovie
from app.models.user import User

HISTORY_DAYS = 90
# A renewal within this many seconds of the last one continues the same
# stretch; a longer gap starts a new one. Grants are renewed every minute.
CONTINUE_SECONDS = 180
# Each grant covers one minute of watching or reading.
GRANT_SECONDS = 60

KIND_MOVIE = "movie"
KIND_BOOK = "book"
KIND_CALL = "call"


async def record(
    db: AsyncSession,
    *,
    child_id: str,
    family_file_id: Optional[str],
    kind: str,
    title_id: str,
    now: Optional[datetime] = None,
) -> None:
    """Start or extend the child's current stretch with this title. Commits."""
    now = now or datetime.utcnow()
    # A savepoint: a failure here never undoes the caller's work.
    async with db.begin_nested():
        row = (
            await db.execute(
                select(KidSpaceActivity)
                .where(
                    KidSpaceActivity.child_id == str(child_id),
                    KidSpaceActivity.kind == kind,
                    KidSpaceActivity.title_id == str(title_id),
                    KidSpaceActivity.last_seen_at >= now - timedelta(seconds=CONTINUE_SECONDS),
                )
                .order_by(KidSpaceActivity.last_seen_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if row is None:
            db.add(KidSpaceActivity(
                child_id=str(child_id),
                family_file_id=str(family_file_id) if family_file_id else None,
                kind=kind,
                title_id=str(title_id),
                started_at=now,
                last_seen_at=now,
            ))
        else:
            row.last_seen_at = now
    await db.commit()


@dataclass
class HistoryItem:
    id: str
    kind: str  # movie | book | call
    title: str
    at: datetime
    duration_seconds: Optional[int] = None
    with_whom: Optional[str] = None
    call_type: Optional[str] = None  # video | voice (calls only)


def _call_duration(s) -> Optional[int]:
    if getattr(s, "duration_seconds", None):
        return int(s.duration_seconds)
    if s.started_at and s.ended_at:
        return max(0, int((s.ended_at - s.started_at).total_seconds()))
    return None


async def child_history(
    db: AsyncSession,
    *,
    child_id: str,
    family_file_id: str,
    parent_ids: List[str],
    now: Optional[datetime] = None,
) -> List[HistoryItem]:
    """The child's movies, books and connected calls, newest first."""
    now = now or datetime.utcnow()
    since = now - timedelta(days=HISTORY_DAYS)
    items: List[HistoryItem] = []

    # Watching and reading
    stretches = (
        await db.execute(
            select(KidSpaceActivity).where(
                KidSpaceActivity.child_id == str(child_id),
                KidSpaceActivity.started_at >= since,
            )
        )
    ).scalars().all()
    movie_ids = {s.title_id for s in stretches if s.kind == KIND_MOVIE}
    book_ids = {s.title_id for s in stretches if s.kind == KIND_BOOK}
    titles: Dict[tuple, str] = {}
    if movie_ids:
        for m in (await db.execute(select(KidSpaceMovie).where(KidSpaceMovie.id.in_(movie_ids)))).scalars():
            titles[(KIND_MOVIE, str(m.id))] = m.title
    if book_ids:
        for b in (await db.execute(select(KidSpaceBook).where(KidSpaceBook.id.in_(book_ids)))).scalars():
            titles[(KIND_BOOK, str(b.id))] = b.title
    for s in stretches:
        seconds = int((s.last_seen_at - s.started_at).total_seconds()) + GRANT_SECONDS
        items.append(HistoryItem(
            id=f"activity:{s.id}",
            kind=s.kind,
            title=titles.get((s.kind, s.title_id), "A title no longer in the library"),
            at=s.started_at,
            duration_seconds=max(GRANT_SECONDS, seconds),
        ))

    # Calls that connected (KidSpace calls with a parent or a contact)
    contact_names: Dict[str, str] = {
        str(c.id): c.contact_name
        for c in (
            await db.execute(select(CircleContact).where(CircleContact.family_file_id == family_file_id))
        ).scalars()
    }
    users = (await db.execute(select(User).where(User.id.in_(parent_ids)))).scalars().all() if parent_ids else []
    parent_names = {str(u.id): (u.first_name or "Parent") for u in users}

    sessions = (
        await db.execute(
            select(KidComsSession).where(
                and_(
                    KidComsSession.family_file_id == family_file_id,
                    KidComsSession.child_id == str(child_id),
                    KidComsSession.started_at.isnot(None),
                    KidComsSession.started_at >= since,
                    KidComsSession.status.in_(
                        [SessionStatus.COMPLETED.value, SessionStatus.ACTIVE.value]
                    ),
                )
            )
        )
    ).scalars().all()
    for s in sessions:
        if s.circle_contact_id:
            who = contact_names.get(str(s.circle_contact_id), "A contact")
        else:
            on = [
                parent_names[str(p.get("id"))]
                for p in (s.participants or [])
                if p.get("type") == ParticipantType.PARENT.value and str(p.get("id")) in parent_names
            ]
            who = " and ".join(on) if on else "A parent"
        voice = s.session_type == "voice_call"
        items.append(HistoryItem(
            id=f"call:{s.id}",
            kind=KIND_CALL,
            title=("Voice call" if voice else "Video call") + f" with {who}",
            at=s.started_at,
            duration_seconds=_call_duration(s),
            with_whom=who,
            call_type="voice" if voice else "video",
        ))

    circle_calls = (
        await db.execute(
            select(CircleCallSession).where(
                and_(
                    CircleCallSession.family_file_id == family_file_id,
                    CircleCallSession.child_id == str(child_id),
                    CircleCallSession.started_at.isnot(None),
                    CircleCallSession.started_at >= since,
                )
            )
        )
    ).scalars().all()
    for c in circle_calls:
        who = contact_names.get(str(c.circle_contact_id), "A contact")
        voice = (c.call_type or "") in ("audio", "voice")
        items.append(HistoryItem(
            id=f"circle-call:{c.id}",
            kind=KIND_CALL,
            title=("Voice call" if voice else "Video call") + f" with {who}",
            at=c.started_at,
            duration_seconds=_call_duration(c),
            with_whom=who,
            call_type="voice" if voice else "video",
        ))

    items.sort(key=lambda i: i.at, reverse=True)
    return items


async def purge_old(
    db: AsyncSession, *, now: datetime, dry_run: bool, held_child_ids: Optional[set] = None
) -> int:
    """Delete stretches older than HISTORY_DAYS (by when they were last seen).

    Children in ``held_child_ids`` (legal-hold register) are kept."""
    q = select(KidSpaceActivity).where(
        KidSpaceActivity.last_seen_at < now - timedelta(days=HISTORY_DAYS)
    )
    if held_child_ids:
        q = q.where(KidSpaceActivity.child_id.not_in(list(held_child_ids)))
    rows = (await db.execute(q)).scalars().all()
    if not dry_run:
        for r in rows:
            await db.delete(r)
    return len(rows)
