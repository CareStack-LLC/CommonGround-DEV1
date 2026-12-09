"""Nightly retention: delete children's data when its time is up.

Each policy is one function ``(db, now, dry_run) -> PolicyResult``. A dry run
counts what would go and changes nothing. Rows under legal hold are skipped
and counted. Files are deleted from Supabase storage, recordings from Daily.

The numbers here are the published retention schedule (the privacy policy
states the same ones); change them together.

    child chat messages ..................... 12 months after last activity
    call recordings (calls with a child) ...... 30 days; 12 months if safety-flagged;
                                                longer only under legal hold
    call transcripts and call monitor records . 12 months
    supervised visits (transcript, recording,
      monitor records) ........................ 90 days after the visit; 2 years
                                                if flagged or ever under legal hold;
                                                kept while a hold is in place
    chat safety events ....................... 24 months
    KidSpace usage ........................... 90 days
    chore photo proofs ....................... 30 days
    device setup codes ....................... 24 hours (cleared once expired)
    video-frame evidence ..................... deleted (feature removed)
    child data exports (download files) ...... 24 hours
    deleted-account finalisation ............. 30 days after the request
    audit logs (audit_logs) .................. 7 years from creation
    court-evidence event log (event_logs) .... 7 years from creation, deleted as a
                                                whole oldest prefix of each case's
                                                hash chain with an anchor row kept

Legal holds extend every period. Two sources, both honoured:

* inferred: a family file counts as held when any of its records carries a
  legal hold (``legal_hold`` columns, or ``recordings.is_protected``);
* the register (``legal_holds``, placed by a super admin): an active hold on
  a family file, for all of its data or for one record type (a policy name in
  ``HOLDABLE_RECORD_TYPES``). Released holds no longer count.
"""

from __future__ import annotations

import calendar
import hashlib
import logging
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

CHAT_DAYS = 365
RECORDING_DAYS = 30
RECORDING_FLAGGED_DAYS = 365
TRANSCRIPT_DAYS = 365
MONITOR_DAYS = 365
SAFETY_EVENT_DAYS = 730
USAGE_DAYS = 90
CHORE_PHOTO_DAYS = 30
SETUP_CODE_HOURS = 24
EXPORT_FILE_HOURS = 24
ACCOUNT_GRACE_DAYS = 30
SUPERVISED_VISIT_DAYS = 90
SUPERVISED_VISIT_FLAGGED_DAYS = 730  # 2 years
AUDIT_LOG_YEARS = 7
EVENT_LOG_PURGE_ACTION = "retention.event_log_prefix_purged"
# Daily should hold a recording only until we copy it (minutes). After this,
# anything left at Daily is removed.
DAILY_LEFTOVER_HOURS = 48


def epoch(dt: datetime) -> int:
    """Unix seconds for a naive-UTC datetime (never the server's local zone)."""
    return calendar.timegm(dt.utctimetuple())


def summary() -> Dict[str, str]:
    """Human-readable schedule (export manifest, parent privacy page)."""
    return {
        "child_chat_messages": f"{CHAT_DAYS // 30} months after the last message in a conversation",
        "call_recordings": (
            f"Only made when a call is safety-flagged or a court order requires it; "
            f"kept {RECORDING_DAYS} days, or {RECORDING_FLAGGED_DAYS // 30} months when flagged, "
            "longer only under a legal hold"
        ),
        "call_transcripts_and_monitoring": f"{MONITOR_DAYS // 30} months",
        "chat_safety_events": f"{SAFETY_EVENT_DAYS // 30} months",
        "kidspace_usage": f"{USAGE_DAYS} days",
        "kidspace_activity": f"{USAGE_DAYS} days",
        "goodnight_calls": f"{USAGE_DAYS} days",
        "chore_photos": f"{CHORE_PHOTO_DAYS} days",
        "device_setup_codes": f"{SETUP_CODE_HOURS} hours",
        "data_export_files": f"{EXPORT_FILE_HOURS} hours",
        "deleted_accounts": f"Finalised {ACCOUNT_GRACE_DAYS} days after the request",
        "supervised_visits": (
            f"Transcripts and recordings deleted {SUPERVISED_VISIT_DAYS} days after the visit; "
            f"{SUPERVISED_VISIT_FLAGGED_DAYS // 365} years if a safety check flagged the visit "
            "or it was under a legal hold (longer while a hold is in place)"
        ),
        "audit_logs": f"{AUDIT_LOG_YEARS} years from creation, longer under a legal hold",
    }


def years_before(now: datetime, years: int) -> datetime:
    """The same calendar moment ``years`` earlier (29 Feb -> 28 Feb)."""
    try:
        return now.replace(year=now.year - years)
    except ValueError:
        return now.replace(year=now.year - years, day=28)


# Record types a register hold can name (retention policies that touch a
# family's data). NULL record_type = every one of them.
HOLDABLE_RECORD_TYPES = (
    "chat_messages", "call_recordings", "call_monitoring_records", "supervised_visits",
    "chat_safety_events", "kidspace_usage", "kidspace_activity", "goodnight_calls",
    "chore_photos", "audit_logs", "event_logs",
)


async def register_held_family_ids(db: AsyncSession, record_type: Optional[str] = None) -> set:
    """Family files with an active register hold covering ``record_type``.

    ``record_type=None`` asks for whole-file holds only.
    """
    from app.models.legal_hold import LegalHold

    q = select(LegalHold.family_file_id).where(LegalHold.released_at.is_(None))
    if record_type is None:
        q = q.where(LegalHold.record_type.is_(None))
    else:
        q = q.where((LegalHold.record_type.is_(None)) | (LegalHold.record_type == record_type))
    return set((await db.execute(q.distinct())).scalars().all())


async def held_family_file_ids(db: AsyncSession, record_type: Optional[str] = None) -> set:
    """Family files with anything under legal hold.

    Inferred: a hold placed on any of a family's calls, visits, messages or
    recordings holds the family's logs too. Plus the register: whole-file
    holds, and holds on ``record_type`` when given.
    """
    from app.models.call_monitor import CallMonitorSession
    from app.models.circle_call import CircleCallSession
    from app.models.circle_message import ChatSafetyEvent, CircleMessage
    from app.models.kidcoms import KidComsSession
    from app.models.parent_child_message import ParentChildMessage
    from app.models.recording import Recording
    from app.models.supervision import SupervisedSession

    held: set = set()
    for model in (CircleCallSession, KidComsSession, CallMonitorSession, SupervisedSession,
                  CircleMessage, ChatSafetyEvent, ParentChildMessage):
        held |= set((await db.execute(select(model.family_file_id).where(
            model.legal_hold.is_(True)).distinct())).scalars().all())
    held |= set((await db.execute(select(Recording.family_file_id).where(
        Recording.is_protected.is_(True)).distinct())).scalars().all())
    held |= await register_held_family_ids(db, record_type)
    held.discard(None)
    return held


async def held_case_keys(db: AsyncSession, record_type: Optional[str] = None) -> set:
    """Values of ``case_id`` (audit/event logs) that are under hold.

    Some writers store the case id, others the family file id, so both count.
    """
    from app.models.case import Case

    fams = await held_family_file_ids(db, record_type)
    if not fams:
        return set()
    cases = set((await db.execute(select(Case.id).where(Case.family_file_id.in_(fams)))).scalars().all())
    return fams | cases


@dataclass
class PolicyResult:
    name: str
    dry_run: bool
    rows: int = 0
    files: int = 0
    daily: int = 0
    held: int = 0
    errors: List[str] = field(default_factory=list)


Policy = Callable[[AsyncSession, datetime, bool], Awaitable[PolicyResult]]


async def _delete_storage(files: List[Tuple[str, str]], res: PolicyResult) -> None:
    from app.services.storage import storage_service

    by_bucket: Dict[str, List[str]] = {}
    for bucket, path in files:
        if bucket and path:
            by_bucket.setdefault(bucket, []).append(path)
    for bucket, paths in by_bucket.items():
        if await storage_service.delete_files(bucket, paths):
            res.files += len(paths)
        else:
            res.errors.append(f"storage delete failed in {bucket} ({len(paths)} files)")


async def _delete_rows(db: AsyncSession, rows: List[Any]) -> None:
    for r in rows:
        await db.delete(r)
    await db.flush()


# ---------------------------------------------------------------------------
# Policies
# ---------------------------------------------------------------------------


async def chat_messages(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Circle, parent-child and KidSpace call chat: 12 months after the last message."""
    from app.models.circle_message import CircleMessage, CircleMessageUpload
    from app.models.kidcoms import KidComsMessage, KidComsSession
    from app.models.parent_child_message import ParentChildMessage
    from app.services.storage import StorageBucket

    res = PolicyResult("chat_messages", dry_run)
    cutoff = now - timedelta(days=CHAT_DAYS)
    reg = await register_held_family_ids(db, "chat_messages")

    # Circle: a conversation is the child + the other person.
    rows = (await db.execute(select(
        CircleMessage.child_id, CircleMessage.sender_type, CircleMessage.sender_id,
        CircleMessage.recipient_id, func.max(CircleMessage.sent_at),
    ).group_by(CircleMessage.child_id, CircleMessage.sender_type,
               CircleMessage.sender_id, CircleMessage.recipient_id))).all()
    last: Dict[Tuple[str, str], datetime] = {}
    for child_id, sender_type, sender_id, recipient_id, latest in rows:
        other = recipient_id if sender_type == "child" else sender_id
        key = (child_id, other)
        if latest and (key not in last or latest > last[key]):
            last[key] = latest
    stale = [k for k, v in last.items() if v < cutoff]
    doomed: List[Any] = []
    for child_id, other in stale:
        msgs = (await db.execute(select(CircleMessage).where(
            CircleMessage.child_id == child_id,
            ((CircleMessage.sender_id == other) | (CircleMessage.recipient_id == other)),
        ))).scalars().all()
        res.held += sum(1 for m in msgs if m.legal_hold or m.family_file_id in reg)
        doomed += [m for m in msgs if not (m.legal_hold or m.family_file_id in reg)]
    hashes = [hashlib.sha256(m.attachment_url.encode()).hexdigest() for m in doomed if m.attachment_url]
    uploads = (await db.execute(select(CircleMessageUpload).where(
        CircleMessageUpload.url_hash.in_(hashes)))).scalars().all() if hashes else []

    # Parent <-> child: one thread per family + child.
    pc_rows = (await db.execute(select(
        ParentChildMessage.family_file_id, ParentChildMessage.child_id, func.max(ParentChildMessage.created_at),
    ).group_by(ParentChildMessage.family_file_id, ParentChildMessage.child_id))).all()
    for fam_id, child_id, latest in pc_rows:
        if latest and latest < cutoff:
            msgs = (await db.execute(select(ParentChildMessage).where(
                ParentChildMessage.family_file_id == fam_id, ParentChildMessage.child_id == child_id,
            ))).scalars().all()
            res.held += sum(1 for m in msgs if m.legal_hold or fam_id in reg)
            doomed += [m for m in msgs if not (m.legal_hold or fam_id in reg)]

    # KidSpace call chat: per call.
    ks_rows = (await db.execute(select(
        KidComsMessage.session_id, func.max(KidComsMessage.sent_at),
    ).group_by(KidComsMessage.session_id))).all()
    stale_ks = [sid for sid, latest in ks_rows if latest and latest < cutoff]
    if stale_ks:
        held_ks = set((await db.execute(select(KidComsSession.id).where(
            KidComsSession.id.in_(stale_ks),
            (KidComsSession.legal_hold.is_(True)) | (KidComsSession.family_file_id.in_(reg)),
        ))).scalars().all())
        msgs = (await db.execute(select(KidComsMessage).where(KidComsMessage.session_id.in_(stale_ks)))).scalars().all()
        res.held += sum(1 for m in msgs if m.session_id in held_ks)
        doomed += [m for m in msgs if m.session_id not in held_ks]

    res.rows = len(doomed) + len(uploads)
    if not dry_run:
        await _delete_storage([(StorageBucket.MESSAGE_ATTACHMENTS, u.storage_path) for u in uploads], res)
        await _delete_rows(db, list(uploads) + doomed)
    else:
        res.files = len(uploads)
    return res


async def call_recordings(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Recordings of calls with a child: 30 days, 12 months if flagged, held = kept."""
    from app.models.circle_call import CircleCallSession
    from app.models.recording import Recording, RecordingStatus, RecordingType, Transcription
    from app.services.daily_video import daily_service
    from app.services.storage import StorageBucket

    res = PolicyResult("call_recordings", dry_run)
    plain = now - timedelta(days=RECORDING_DAYS)
    flagged = now - timedelta(days=RECORDING_FLAGGED_DAYS)

    def expired(when: Optional[datetime], is_flagged: bool) -> bool:
        return bool(when) and when < (flagged if is_flagged else plain)

    reg = await register_held_family_ids(db, "call_recordings")

    calls = (await db.execute(select(CircleCallSession).where(
        (CircleCallSession.recording_storage_path.isnot(None))
        | (CircleCallSession.daily_recording_id.isnot(None))
        | (CircleCallSession.transcript_storage_path.isnot(None))
    ))).scalars().all()
    files: List[Tuple[str, str]] = []
    daily_ids: List[str] = []
    for call in calls:
        if not expired(call.ended_at or call.initiated_at, call.safety_flagged):
            continue
        if call.legal_hold or call.family_file_id in reg:
            res.held += 1
            continue
        res.rows += 1
        files += [(StorageBucket.CALL_RECORDINGS, p) for p in (call.recording_storage_path, call.transcript_storage_path) if p]
        if call.daily_recording_id and call.daily_recording_id != "pending":
            daily_ids.append(call.daily_recording_id)
        if not dry_run:
            call.recording_storage_path = None
            call.recording_url = None
            call.transcript_storage_path = None
            call.daily_recording_id = None

    recs = (await db.execute(select(Recording).where(
        Recording.recording_type == RecordingType.KIDCOMS.value,
        Recording.status != RecordingStatus.DELETED.value,
    ))).scalars().all()
    visits = await _supervised_kidcoms_ids(db)
    for rec in recs:
        if rec.kidcoms_session_id in visits:
            continue  # supervised visit: its own schedule (supervised_visits)
        if not expired(rec.ended_at or rec.created_at, rec.safety_flagged):
            continue
        if rec.is_protected or rec.family_file_id in reg:
            res.held += 1
            continue
        res.rows += 1
        if rec.s3_bucket and rec.s3_key:
            files.append((rec.s3_bucket, rec.s3_key))
        if rec.daily_recording_id:
            daily_ids.append(rec.daily_recording_id)
        trans = (await db.execute(select(Transcription).where(Transcription.recording_id == rec.id))).scalars().all()
        for t in trans:
            if t.s3_bucket and t.s3_key:
                files.append((t.s3_bucket, t.s3_key))
        if not dry_run:
            for t in trans:
                await db.delete(t)  # chunks go with it (ORM cascade)
            rec.status = RecordingStatus.DELETED.value
            rec.s3_key = None
            rec.download_url = None

    if dry_run:
        res.files, res.daily = len(files), len(daily_ids)
        return res
    await _delete_storage(files, res)
    for rid in daily_ids:
        res.daily += int(bool(await daily_service.delete_recording(rid)))
    await db.flush()
    return res


async def _register_held_child_ids(db: AsyncSession, record_type: str) -> set:
    """Child ids of family files with a register hold covering ``record_type``.

    KidSpace usage rows key on the child; ``child_id`` there may be the
    family's Child id or the ChildUser id, so both count.
    """
    from app.models.child import Child
    from app.models.kidcoms import ChildUser

    reg = await register_held_family_ids(db, record_type)
    if not reg:
        return set()
    ids = set((await db.execute(select(Child.id).where(Child.family_file_id.in_(reg)))).scalars().all())
    ids |= set((await db.execute(select(ChildUser.id).where(ChildUser.family_file_id.in_(reg)))).scalars().all())
    ids |= set((await db.execute(select(ChildUser.child_id).where(ChildUser.family_file_id.in_(reg)))).scalars().all())
    ids.discard(None)
    return ids


async def _supervised_kidcoms_ids(db: AsyncSession) -> set:
    """KidComs sessions that are supervised visits."""
    from app.models.supervision import SupervisedSession

    return set((await db.execute(select(SupervisedSession.kidcoms_session_id).distinct())).scalars().all())


async def call_monitoring_records(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Transcript chunks, call flags and call-monitor records: 12 months.

    Supervised visits follow their own schedule (``supervised_visits``).
    """
    from app.models.call_monitor import CallMonitorEvent, CallMonitorSession
    from app.models.circle_call import CircleCallFlag, CircleCallSession, CircleCallTranscriptChunk

    res = PolicyResult("call_monitoring_records", dry_run)
    cutoff = now - timedelta(days=MONITOR_DAYS)
    reg = await register_held_family_ids(db, "call_monitoring_records")
    held_calls = set((await db.execute(select(CircleCallSession.id).where(
        (CircleCallSession.legal_hold.is_(True)) | (CircleCallSession.family_file_id.in_(reg))
    ))).scalars().all())

    doomed: List[Any] = []
    flags = (await db.execute(select(CircleCallFlag).where(CircleCallFlag.flagged_at < cutoff))).scalars().all()
    chunks = (await db.execute(select(CircleCallTranscriptChunk).where(
        CircleCallTranscriptChunk.timestamp < cutoff))).scalars().all()
    for row in list(flags) + list(chunks):
        if row.session_id in held_calls:
            res.held += 1
        else:
            doomed.append(row)
    # Flags point at chunks: flags go first.
    doomed.sort(key=lambda r: 0 if isinstance(r, CircleCallFlag) else 1)

    visits = await _supervised_kidcoms_ids(db)
    mons = (await db.execute(select(CallMonitorSession).where(
        func.coalesce(CallMonitorSession.ended_at, CallMonitorSession.started_at) < cutoff))).scalars().all()
    for mon in mons:
        if mon.kidcoms_session_id and mon.kidcoms_session_id in visits:
            continue  # supervised visit: its own schedule
        if mon.legal_hold or (mon.circle_call_session_id in held_calls) or mon.family_file_id in reg:
            res.held += 1
            continue
        doomed += list((await db.execute(select(CallMonitorEvent).where(
            CallMonitorEvent.session_id == mon.id))).scalars().all())
        doomed.append(mon)

    res.rows = len(doomed)
    if not dry_run:
        await _delete_rows(db, doomed)
    return res


async def supervised_visits(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Supervised-visit transcripts and recordings.

    Deleted 90 days after the visit. Kept 2 years from the visit when a safety
    check flagged it or it has been under a legal hold. Nothing is deleted
    while a hold is in place; once released, the 2-year clock applies (and an
    already-expired visit goes at the next run).

    What goes: the visit's hash-chained transcript/event log (the whole chain
    at once, never part of it), the visit row, its recording files (storage
    and Daily) and transcriptions, and any call-monitor records of the same
    call. The KidComs call row and its chat follow their own schedules.

    Flagged: any strike, an ``ended_for_violation`` outcome, a ``flag`` event,
    a flagged call monitor, or a safety-flagged recording.
    Held: ``legal_hold`` on the visit, its call or its monitor, or a protected
    recording. "Was held": a recording with ``legal_hold_set_at`` (the visit
    and call hold flags keep no history; see DATA_RETENTION_POLICY.md).
    """
    from app.models.call_monitor import CallMonitorEvent, CallMonitorSession
    from app.models.kidcoms import KidComsSession
    from app.models.recording import Recording, RecordingStatus, Transcription
    from app.models.supervision import SupervisedSession, SupervisionEvent
    from app.services.daily_video import daily_service

    res = PolicyResult("supervised_visits", dry_run)
    plain = now - timedelta(days=SUPERVISED_VISIT_DAYS)
    flagged_cutoff = now - timedelta(days=SUPERVISED_VISIT_FLAGGED_DAYS)

    reg = await register_held_family_ids(db, "supervised_visits")
    sups = (await db.execute(select(SupervisedSession).where(
        func.coalesce(SupervisedSession.ended_at, SupervisedSession.started_at) < plain))).scalars().all()
    doomed: List[Any] = []
    files: List[Tuple[str, str]] = []
    daily_ids: List[str] = []
    recs_to_clear: List[Any] = []
    for sup in sups:
        visit_at = sup.ended_at or sup.started_at
        ks = (await db.execute(select(KidComsSession).where(
            KidComsSession.id == sup.kidcoms_session_id))).scalar_one_or_none()
        recs = (await db.execute(select(Recording).where(
            Recording.kidcoms_session_id == sup.kidcoms_session_id))).scalars().all()
        mons = (await db.execute(select(CallMonitorSession).where(
            CallMonitorSession.kidcoms_session_id == sup.kidcoms_session_id))).scalars().all()
        events = (await db.execute(select(SupervisionEvent).where(
            SupervisionEvent.session_id == sup.id))).scalars().all()

        on_hold = (sup.legal_hold or sup.family_file_id in reg or bool(ks and ks.legal_hold)
                   or any(r.is_protected for r in recs) or any(m.legal_hold for m in mons))
        if on_hold:
            res.held += 1
            continue
        flagged = (
            (sup.strikes or 0) > 0 or sup.outcome == "ended_for_violation"
            or any(e.kind == "flag" for e in events)
            or any((m.strikes or 0) > 0 or m.outcome == "ended_for_violation" for m in mons)
            or any(r.safety_flagged for r in recs)
            or any(r.legal_hold_set_at for r in recs)
        )
        if flagged and visit_at >= flagged_cutoff:
            continue

        res.rows += 1
        for rec in recs:
            if rec.status != RecordingStatus.DELETED.value:
                if rec.s3_bucket and rec.s3_key:
                    files.append((rec.s3_bucket, rec.s3_key))
                if rec.daily_recording_id:
                    daily_ids.append(rec.daily_recording_id)
                recs_to_clear.append(rec)
            trans = (await db.execute(select(Transcription).where(
                Transcription.recording_id == rec.id))).scalars().all()
            for t in trans:
                if t.s3_bucket and t.s3_key:
                    files.append((t.s3_bucket, t.s3_key))
            doomed += list(trans)  # chunks go with it (ORM cascade)
        for mon in mons:
            doomed += list((await db.execute(select(CallMonitorEvent).where(
                CallMonitorEvent.session_id == mon.id))).scalars().all())
            doomed.append(mon)
        doomed += list(events)
        doomed.append(sup)

    if dry_run:
        res.files, res.daily = len(files), len(daily_ids)
        return res
    await _delete_storage(files, res)
    for rid in daily_ids:
        res.daily += int(bool(await daily_service.delete_recording(rid)))
    for rec in recs_to_clear:
        rec.status = RecordingStatus.DELETED.value
        rec.s3_key = None
        rec.download_url = None
    await _delete_rows(db, doomed)
    return res


async def audit_logs(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """``audit_logs``: 7 years from creation; held cases are kept.

    Anchor rows written by ``event_logs`` are kept while their case still has
    event-log entries (they prove where the remaining chain starts).
    """
    from app.models.audit import AuditLog, EventLog

    res = PolicyResult("audit_logs", dry_run)
    cutoff = years_before(now, AUDIT_LOG_YEARS)
    held = await held_case_keys(db, "audit_logs")
    live_chains = select(EventLog.case_id).distinct()
    old = AuditLog.created_at < cutoff
    keep_anchor = (AuditLog.action == EVENT_LOG_PURGE_ACTION) & AuditLog.case_id.in_(live_chains)
    if held:
        res.held = (await db.execute(select(func.count()).select_from(AuditLog).where(
            old, AuditLog.case_id.in_(held)))).scalar() or 0
    cond = [old, ~keep_anchor]
    if held:
        cond.append((AuditLog.case_id.is_(None)) | (AuditLog.case_id.notin_(held)))
    res.rows = (await db.execute(select(func.count()).select_from(AuditLog).where(*cond))).scalar() or 0
    if not dry_run and res.rows:
        await db.execute(delete(AuditLog).where(*cond).execution_options(synchronize_session=False))
        await db.flush()
    return res


async def event_logs(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Court-evidence ``event_logs``: 7 years from creation; held cases are kept.

    Each case's log is a hash chain (``previous_hash`` -> the prior row's
    ``content_hash``). Deleting rows from the middle would break it, so only
    the oldest unbroken run of expired rows (by ``sequence_number``) is
    deleted, and an anchor row is written to ``audit_logs`` recording how many
    went, the last deleted sequence number and its hash. The first remaining
    row's ``previous_hash`` equals that anchor hash, so the remaining chain
    still verifies end to end and its start is accounted for. The chain
    verifiers check each pair of adjacent rows, so a trimmed chain passes.
    """
    from app.models.audit import AuditLog, EventLog

    res = PolicyResult("event_logs", dry_run)
    cutoff = years_before(now, AUDIT_LOG_YEARS)
    held = await held_case_keys(db, "event_logs")
    case_ids = (await db.execute(select(EventLog.case_id).where(
        EventLog.created_at < cutoff).distinct())).scalars().all()
    for case_id in case_ids:
        if case_id in held:
            res.held += (await db.execute(select(func.count()).select_from(EventLog).where(
                EventLog.case_id == case_id, EventLog.created_at < cutoff))).scalar() or 0
            continue
        chain = (await db.execute(select(EventLog).where(EventLog.case_id == case_id).order_by(
            EventLog.sequence_number, EventLog.created_at))).scalars().all()
        prefix: List[Any] = []
        for ev in chain:
            if ev.created_at >= cutoff:
                break
            prefix.append(ev)
        # Expired rows after a newer one stay until everything before them expires.
        res.held += sum(1 for ev in chain[len(prefix):] if ev.created_at < cutoff)
        if not prefix:
            continue
        res.rows += len(prefix)
        if dry_run:
            continue
        last = prefix[-1]
        nxt = chain[len(prefix)] if len(prefix) < len(chain) else None
        db.add(AuditLog(
            user_id=None, action=EVENT_LOG_PURGE_ACTION, resource_type="event_log_chain",
            resource_id=case_id, case_id=case_id, method="SYSTEM", endpoint=None,
            status="success", created_at=now, updated_at=now,
            description=(f"Retention: deleted the {len(prefix)} oldest event-log entries "
                         f"(over {AUDIT_LOG_YEARS} years old) for this case"),
            extra_metadata={
                "deleted_count": len(prefix),
                "first_deleted_sequence": prefix[0].sequence_number,
                "last_deleted_sequence": last.sequence_number,
                "anchor_hash": last.content_hash,
                "first_deleted_previous_hash": prefix[0].previous_hash,
                "first_retained_sequence": nxt.sequence_number if nxt else None,
                "first_retained_previous_hash": nxt.previous_hash if nxt else None,
                "cutoff": cutoff.isoformat(),
            },
        ))
        await _delete_rows(db, prefix)
    return res


async def chat_safety_events(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    from app.models.circle_message import ChatSafetyEvent

    res = PolicyResult("chat_safety_events", dry_run)
    rows = (await db.execute(select(ChatSafetyEvent).where(
        ChatSafetyEvent.created_at < now - timedelta(days=SAFETY_EVENT_DAYS)))).scalars().all()
    reg = await register_held_family_ids(db, "chat_safety_events")
    res.held = sum(1 for r in rows if r.legal_hold or r.family_file_id in reg)
    doomed = [r for r in rows if not (r.legal_hold or r.family_file_id in reg)]
    res.rows = len(doomed)
    if not dry_run:
        await _delete_rows(db, doomed)
    return res


async def kidspace_usage(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    from app.models.kidcoms import KidSpaceUsage

    res = PolicyResult("kidspace_usage", dry_run)
    rows = (await db.execute(select(KidSpaceUsage).where(
        KidSpaceUsage.usage_date < (now - timedelta(days=USAGE_DAYS)).date()))).scalars().all()
    held_kids = await _register_held_child_ids(db, "kidspace_usage")
    res.held = sum(1 for r in rows if r.child_id in held_kids)
    rows = [r for r in rows if r.child_id not in held_kids]
    res.rows = len(rows)
    if not dry_run:
        await _delete_rows(db, list(rows))
    return res


async def kidspace_activity(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Watching and reading history (title id and times): 90 days."""
    from app.services import kidspace_activity as activity

    res = PolicyResult("kidspace_activity", dry_run)
    held_kids = await _register_held_child_ids(db, "kidspace_activity")
    res.rows = await activity.purge_old(db, now=now, dry_run=dry_run, held_child_ids=held_kids)
    return res


async def goodnight_calls(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Goodnight call details (length, story/game opened): 90 days."""
    from app.services import call_windows

    res = PolicyResult("goodnight_calls", dry_run)
    reg = await register_held_family_ids(db, "goodnight_calls")
    res.rows = await call_windows.purge_old_goodnight_calls(
        db, now=now, dry_run=dry_run, held_family_ids=reg
    )
    return res


async def chore_photos(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Photo proofs: 30 days after the chore was completed (the chore row stays)."""
    from app.models.chore import Chore

    res = PolicyResult("chore_photos", dry_run)
    cutoff = now - timedelta(days=CHORE_PHOTO_DAYS)
    rows = (await db.execute(select(Chore).where(
        Chore.completion_photo_key.isnot(None),
        func.coalesce(Chore.completed_at, Chore.updated_at, Chore.created_at) < cutoff,
    ))).scalars().all()
    reg = await register_held_family_ids(db, "chore_photos")
    if reg:
        held_kids = await _register_held_child_ids(db, "chore_photos")
        keep = [r for r in rows if getattr(r, "family_file_id", None) in reg
                or getattr(r, "child_id", None) in held_kids]
        res.held = len(keep)
        rows = [r for r in rows if r not in keep]
    res.rows = len(rows)
    if dry_run:
        res.files = len(rows)
        return res
    await _delete_storage([(r.completion_photo_bucket, r.completion_photo_key) for r in rows], res)
    for r in rows:
        r.completion_photo_url = None
        r.completion_photo_bucket = None
        r.completion_photo_key = None
    await db.flush()
    return res


async def device_setup_codes(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    from app.models.kidcoms import ChildUser

    res = PolicyResult("device_setup_codes", dry_run)
    rows = (await db.execute(select(ChildUser).where(
        ChildUser.device_setup_code.isnot(None),
        (ChildUser.device_setup_expires_at.is_(None)) | (ChildUser.device_setup_expires_at < now)
        | (ChildUser.device_setup_expires_at > now + timedelta(hours=SETUP_CODE_HOURS)),
    ))).scalars().all()
    res.rows = len(rows)
    if not dry_run:
        for r in rows:
            r.device_setup_code = None
            r.device_setup_expires_at = None
        await db.flush()
    return res


async def video_frame_evidence(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """The video-frame feature was removed: delete its leftover rows and frames."""
    from app.models.call_video_flag import VideoFrameAnalysis
    from app.services.storage import StorageBucket

    res = PolicyResult("video_frame_evidence", dry_run)
    rows = (await db.execute(select(VideoFrameAnalysis))).scalars().all()
    res.rows = len(rows)
    files = [(StorageBucket.ARIA_FRAME_EVIDENCE, r.frame_storage_path) for r in rows if r.frame_storage_path]
    if dry_run:
        res.files = len(files)
        return res
    await _delete_storage(files, res)
    await _delete_rows(db, list(rows))
    return res


async def daily_leftovers(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Recordings still at Daily 48h after they started.

    A safety recording we have not copied yet is copied first; it is only
    deleted at Daily once our copy exists (or it is past the retention limit).
    """
    from app.models.circle_call import CircleCallSession
    from app.services.daily_video import daily_service
    from app.services.recording import copy_circle_recording

    res = PolicyResult("daily_leftovers", dry_run)
    cutoff = epoch(now - timedelta(hours=DAILY_LEFTOVER_HOURS))
    hard = epoch(now - timedelta(days=RECORDING_FLAGGED_DAYS))
    try:
        page, after, pages = None, None, 0
        while pages < 20:
            page = await daily_service.list_recordings(limit=100, starting_after=after)
            pages += 1
            if not page:
                break
            for r in page:
                rid, started = r.get("id"), r.get("start_ts") or 0
                if not rid or started > cutoff:
                    continue
                call = (await db.execute(select(CircleCallSession).where(
                    CircleCallSession.daily_recording_id == str(rid)))).scalars().first()
                if call is not None and not call.recording_storage_path and started > hard:
                    if dry_run:
                        res.rows += 1
                        continue
                    try:
                        if await copy_circle_recording(db, call):  # also deletes at Daily
                            res.daily += 1
                        continue
                    except Exception as e:  # noqa: BLE001
                        res.errors.append(f"copy {rid}: {e}")
                        continue
                res.rows += 1
                if not dry_run:
                    res.daily += int(bool(await daily_service.delete_recording(str(rid))))
            after = page[-1].get("id")
            if len(page) < 100:
                break
    except Exception as e:  # noqa: BLE001
        res.errors.append(f"daily: {e}")
    return res


async def export_files(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Child data export ZIPs: 24 hours."""
    from app.services.child_data import EXPORT_FOLDER
    from app.services.storage import StorageBucket, storage_service

    res = PolicyResult("export_files", dry_run)
    cutoff = now - timedelta(hours=EXPORT_FILE_HOURS)
    try:
        items = await storage_service.list_files(StorageBucket.REPORTS, EXPORT_FOLDER, limit=1000)
    except Exception as e:  # noqa: BLE001
        res.errors.append(f"list: {e}")
        return res
    old = []
    for it in items or []:
        name = it.get("name") or ""
        stamp = name.split("-", 1)[0]
        made = datetime.utcfromtimestamp(int(stamp)) if stamp.isdigit() else None
        if made and made < cutoff:
            old.append((StorageBucket.REPORTS, f"{EXPORT_FOLDER}/{name}"))
    res.rows = len(old)
    if dry_run:
        res.files = len(old)
        return res
    await _delete_storage(old, res)
    return res


async def account_deletions(db: AsyncSession, now: datetime, dry_run: bool) -> PolicyResult:
    """Accounts whose 30-day deletion grace period is over."""
    from app.models.user import User

    from app.models.family_file import FamilyFile

    res = PolicyResult("account_deletions", dry_run)
    users = (await db.execute(select(User).where(
        User.is_deleted.is_(False), User.deleted_at.isnot(None), User.deleted_at <= now,
    ))).scalars().all()
    # A parent in a family under any active legal hold (register) is
    # not finalised: the hold preserves the family's records. Retried nightly.
    from app.models.legal_hold import LegalHold

    reg = set((await db.execute(
        select(LegalHold.family_file_id).where(LegalHold.released_at.is_(None)).distinct()
    )).scalars().all())
    if reg and users:
        held_parents = set((await db.execute(
            select(FamilyFile.parent_a_id).where(FamilyFile.id.in_(list(reg)))
            .union(select(FamilyFile.parent_b_id).where(FamilyFile.id.in_(list(reg))))
        )).scalars().all())
        res.held = sum(1 for u in users if u.id in held_parents)
        users = [u for u in users if u.id not in held_parents]
    res.rows = len(users)
    if dry_run:
        return res
    for user in users:
        try:
            out = await finalise_account_deletion(db, user, reason="scheduled")
            res.files += out.get("child_files_deleted", 0)
        except Exception as e:  # noqa: BLE001
            res.errors.append(f"user {user.id}: {e}")
            await db.rollback()
    return res


POLICIES: List[Policy] = [
    chat_messages, call_recordings, call_monitoring_records, chat_safety_events,
    kidspace_usage, kidspace_activity, goodnight_calls, chore_photos, device_setup_codes, video_frame_evidence,
    daily_leftovers, export_files, account_deletions, supervised_visits,
    event_logs, audit_logs,
]


async def run_all(db: AsyncSession, *, dry_run: bool = False, now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """Run every policy; one failing never stops the others. Commits each."""
    now = now or datetime.utcnow()
    results = []
    for policy in POLICIES:
        try:
            res = await policy(db, now, dry_run)
            if dry_run:
                await db.rollback()
            else:
                await db.commit()
        except Exception as e:  # noqa: BLE001
            await db.rollback()
            logger.exception("retention: %s failed", policy.__name__)
            res = PolicyResult(policy.__name__, dry_run, errors=[str(e)[:300]])
        logger.info(
            "retention: %s dry_run=%s rows=%d files=%d daily=%d held=%d errors=%d",
            res.name, dry_run, res.rows, res.files, res.daily, res.held, len(res.errors),
        )
        results.append(asdict(res))
    return results


# ---------------------------------------------------------------------------
# Account deletion finalisation
# ---------------------------------------------------------------------------


async def finalise_account_deletion(db: AsyncSession, user, *, reason: str = "scheduled") -> Dict[str, Any]:
    """Erase a parent account and handle their children.

    For each family file the parent is on:
      * the other parent is still active -> the children stay with that
        parent's family file (nothing about them is deleted);
      * no parent remains -> every child's data is deleted (child_data,
        scope="all").
    Commits.
    """
    from app.models.child import Child
    from app.models.family_file import FamilyFile
    from app.models.user import User
    from app.services import child_data

    out: Dict[str, Any] = {"user_id": user.id, "children_deleted": [], "children_kept": [],
                           "child_files_deleted": 0}
    fams = (await db.execute(select(FamilyFile).where(
        (FamilyFile.parent_a_id == user.id) | (FamilyFile.parent_b_id == user.id)))).scalars().all()
    for fam in fams:
        other_id = fam.parent_b_id if fam.parent_a_id == user.id else fam.parent_a_id
        other = None
        if other_id:
            other = (await db.execute(select(User).where(User.id == other_id))).scalar_one_or_none()
        # A co-parent with a pending deletion still counts until it is finalised;
        # their own finalisation then deletes the children.
        other_remains = bool(other and not other.is_deleted)
        children = (await db.execute(select(Child).where(Child.family_file_id == fam.id))).scalars().all()
        for child in children:
            if other_remains:
                out["children_kept"].append(child.id)
                continue
            report = await child_data.delete_child_data(db, child, scope="all", requested_by=user.id)
            out["children_deleted"].append(child.id)
            out["child_files_deleted"] += report.get("files", {}).get("deleted", 0)

    await scrub_user(db, user, reason=reason)
    await db.commit()
    return out


async def scrub_user(db: AsyncSession, user, *, reason: str) -> None:
    """Soft-delete the account, clear its personal data, revoke its sessions."""
    import asyncio

    from sqlalchemy.orm import selectinload

    from app.models.audit import AuditLog
    from app.models.user import User

    user = (await db.execute(
        select(User).options(selectinload(User.profile)).where(User.id == user.id)
    )).scalar_one()
    deleted_user_id, deleted_email = str(user.id), user.email
    stripe_cancelled, stripe_customer_id = False, None

    profile = user.profile
    if profile is not None and getattr(profile, "stripe_subscription_id", None):
        stripe_customer_id = getattr(profile, "stripe_customer_id", None)
        try:
            import stripe

            from app.core.config import settings as _settings
            if _settings.STRIPE_SECRET_KEY:
                stripe.api_key = _settings.STRIPE_SECRET_KEY
                await asyncio.to_thread(stripe.Subscription.cancel, profile.stripe_subscription_id)
                stripe_cancelled = True
        except Exception as e:  # noqa: BLE001
            logger.warning("account deletion: Stripe cancel failed for %s: %s", user.id, e)

    user.is_active = False
    user.is_deleted = True
    user.deleted_at = datetime.utcnow()
    user.email = f"deleted_{user.id}@deleted.local"
    user.first_name = "Deleted"
    user.last_name = "User"
    user.phone = None
    if profile is not None:
        profile.first_name = "Deleted"
        profile.last_name = "User"
        for name in ("preferred_name", "avatar_url", "address_line1", "address_line2",
                     "city", "state", "zip_code"):
            if hasattr(profile, name):
                setattr(profile, name, None)

    try:
        db.add(AuditLog(
            user_id=deleted_user_id, user_email=deleted_email, action="user.delete",
            resource_type="user", resource_id=deleted_user_id, method="DELETE",
            endpoint="/users/me", status="success", status_code=204,
            description=f"Account deleted (GDPR/CCPA erasure, {reason})",
            extra_metadata={"stripe_customer_id": stripe_customer_id,
                            "stripe_subscription_cancelled": stripe_cancelled,
                            "supabase_id": user.supabase_id},
        ))
    except Exception as e:  # noqa: BLE001
        logger.warning("account deletion: audit row failed: %s", e)

    try:
        from app.core.supabase import get_supabase_admin_client

        if user.supabase_id:
            get_supabase_admin_client().auth.admin.delete_user(user.supabase_id)
    except Exception as e:  # noqa: BLE001
        logger.warning("account deletion: Supabase auth delete failed: %s", e)

    try:
        from app.core.redis_client import get_redis

        r = await get_redis()
        if r is not None:
            await r.setex(f"user_revoked:{deleted_user_id}", 7 * 24 * 60 * 60, "1")
    except Exception as e:  # noqa: BLE001
        logger.warning("account deletion: revocation sentinel failed: %s", e)
