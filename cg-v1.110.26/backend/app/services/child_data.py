"""Everything we hold about one child: export it, or delete it.

One collector (``collect``) finds every row and file about a child. Export
and deletion both use it, so they can never disagree about what exists.

``CHILD_DATA_TABLES`` is the registry: every table that holds data about a
child is listed with what export and deletion do with it. A test scans the
models for child columns and fails when a new table is missing here.

What deletion does NOT touch (by design): the co-parents' own records. The
child's id stays on custody days, schedule events, exchanges, expenses,
agreements and the parents' message history, and the child's name is not
redacted from messages between the parents: those are the parents' court
record, not data collected from the child. The child profile row itself is
kept as an anonymised stub so those records still resolve.

Rows under legal hold are never deleted; they are counted as "held".

Parental consent records (``parental_consents``) are exported in full (minus
the parent's IP address and browser string) and are NOT deleted: COPPA
(16 CFR 312.5, 312.10) and the FTC's enforcement practice expect an operator
to be able to show that it obtained verifiable parental consent before it
collected anything from a child, and when that consent was withdrawn. Deleting
the proof together with the data would leave no record that the collection was
ever lawful. So deletion keeps a minimal record per consent: the anonymised
child stub's id (the profile row becomes "Deleted Child"), method, status,
notice version and text, grant/withdrawal dates and who acted, and the Stripe
ids of the refunded verification charge. The parent's IP address, user agent
and free-text withdrawal reason are cleared, and any still-active consent is
marked withdrawn ("child data deleted"), so the stub can never be used to
sign a child in again. Draft for counsel review.
"""

from __future__ import annotations

import hashlib
import hmac
import io
import json
import logging
import time
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, Iterable, List, Optional, Tuple
from urllib.parse import unquote, urlparse

from sqlalchemy import inspect as sa_inspect
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.call_monitor import CallMonitorEvent, CallMonitorSession
from app.models.call_window import GoodnightCall
from app.models.call_video_flag import CallViolationTracker, VideoFrameAnalysis
from app.models.child import Child
from app.models.chore import Chore
from app.models.circle import CircleContact
from app.models.circle_call import (
    CircleCallFlag,
    CircleCallRoom,
    CircleCallSession,
    CircleCallTranscriptChunk,
)
from app.models.circle_message import ChatSafetyEvent, CircleMessage, CircleMessageUpload
from app.models.cubbie import ChildPhoto, CubbieItem
from app.models.kidcoms import (
    ChildUser,
    CirclePermission,
    KidComsCommunicationLog,
    KidComsMessage,
    KidComsSession,
    KidComsSessionInvite,
    KidSpaceActivity,
    KidSpaceUsage,
)
from app.models.parent_child_message import ParentChildMessage
from app.models.parental_consent import (
    STATUS_ACTIVE as CONSENT_ACTIVE,
    STATUS_PENDING as CONSENT_PENDING,
    STATUS_WITHDRAWN as CONSENT_WITHDRAWN,
    ParentalConsent,
)
from app.models.professional import RecordingAccessRequest
from app.models.recording import (
    Recording,
    RecordingAccessLog,
    RecordingExportLog,
    Transcription,
    TranscriptionChunk,
)
from app.models.reward import RewardRedemption
from app.models.supervision import SupervisedSession, SupervisionEvent
from app.models.wallet import ChildWalletContribution, Wallet, WalletTransaction

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Registry
# ---------------------------------------------------------------------------

DELETE = "delete"            # rows (and their files) are deleted
ANONYMISE = "anonymise"      # row kept, personal fields cleared
DEACTIVATE = "deactivate"    # row kept, switched off
RETAIN = "retain"            # kept (financial/legal record); free text cleared
PARENT_RECORD = "parent_record"  # the co-parents' own record: not exported, not touched
COMPLIANCE_RECORD = "compliance_record"  # kept, minimised, as proof of consent (see module doc)
NOT_CHILD_DATA = "not_child_data"


@dataclass(frozen=True)
class TableRule:
    export: bool
    action: str
    note: str


CHILD_DATA_TABLES: Dict[str, TableRule] = {
    # The child and their login
    "children": TableRule(True, ANONYMISE, "Profile kept as an anonymised stub so the parents' records resolve."),
    "child_users": TableRule(True, DELETE, "KidSpace login (PIN hash never exported)."),
    # Messages of all kinds
    "circle_messages": TableRule(True, DELETE, "Chat with Circle contacts, with pictures."),
    "circle_message_uploads": TableRule(True, DELETE, "Pictures sent in Circle chat."),
    "parent_child_messages": TableRule(True, DELETE, "Chat between the child and a parent."),
    "kidcoms_messages": TableRule(True, DELETE, "Chat inside KidSpace calls."),
    "chat_safety_events": TableRule(True, DELETE, "Safety checks on the child's chats (parents' view)."),
    # Calls, monitoring, supervision, recordings
    "kidcoms_sessions": TableRule(True, DELETE, "KidSpace calls and activities."),
    "kidcoms_session_invites": TableRule(True, DELETE, "Invites to the child's KidSpace calls."),
    "kidspace_goodnight_calls": TableRule(True, DELETE, "Goodnight calls (length and the story or game opened)."),
    "kidcoms_communication_logs": TableRule(True, DELETE, "Call/chat log entries."),
    "circle_call_rooms": TableRule(True, DELETE, "Call rooms for the child and a contact."),
    "circle_call_sessions": TableRule(True, DELETE, "Circle calls (and any safety recording)."),
    "circle_call_transcript_chunks": TableRule(True, DELETE, "Transcribed speech from Circle calls."),
    "circle_call_flags": TableRule(True, DELETE, "Safety flags on Circle calls."),
    "video_frame_analyses": TableRule(True, DELETE, "Old video-frame checks (feature removed)."),
    "call_violation_trackers": TableRule(True, DELETE, "Per-call safety counters."),
    "recording_access_requests": TableRule(True, DELETE, "Professional requests to view a call recording."),
    "call_monitor_sessions": TableRule(True, DELETE, "Live call monitoring records."),
    "call_monitor_events": TableRule(True, DELETE, "Live call monitoring events."),
    "supervised_sessions": TableRule(True, DELETE, "Supervised visits with the child."),
    "supervision_events": TableRule(True, DELETE, "Supervised visit events."),
    "recordings": TableRule(True, DELETE, "Recordings of KidSpace calls."),
    "transcriptions": TableRule(True, DELETE, "Transcripts of those recordings."),
    "transcription_chunks": TableRule(True, DELETE, "Transcript segments."),
    "recording_access_logs": TableRule(True, DELETE, "Who viewed the child's recordings."),
    "recording_export_logs": TableRule(True, DELETE, "Exports of the child's recordings."),
    # Usage, chores, rewards, wallet, photos, contacts
    "kidspace_usage": TableRule(True, DELETE, "Daily KidSpace minutes."),
    "kidspace_activity": TableRule(True, DELETE, "Movies and books the child opened (title id and times)."),
    "chores": TableRule(True, DELETE, "Chores and photo proofs."),
    "reward_redemptions": TableRule(True, DELETE, "Rewards the child redeemed."),
    "child_photos": TableRule(True, DELETE, "Photos of the child."),
    "circle_permissions": TableRule(True, DELETE, "Who may contact the child, and when."),
    "circle_contacts": TableRule(True, DEACTIVATE, "Contacts approved only for this child are switched off (never widened to siblings)."),
    "wallets": TableRule(True, RETAIN, "Money records are kept for accounting; nothing typed by the child is stored here."),
    "wallet_transactions": TableRule(True, RETAIN, "Money records are kept for accounting."),
    "child_wallet_contributions": TableRule(True, RETAIN, "Gift records kept for accounting; gift messages and purposes are cleared."),
    "cubbie_items": TableRule(True, PARENT_RECORD, "Belongings list the parents use at handoffs."),
    # COPPA proof: kept on deletion, minus IP / browser / free text (module doc).
    "parental_consents": TableRule(
        True, COMPLIANCE_RECORD,
        "Parental consent history. Kept after deletion as proof of consent and "
        "withdrawal (method, dates, notice version); IP address and browser are cleared.",
    ),
    # The co-parents' own record (child id only, no child-provided data)
    "custody_day_records": TableRule(False, PARENT_RECORD, "Parents' custody record."),
    "custody_order_children": TableRule(False, PARENT_RECORD, "Court order on file."),
    "custody_exchanges": TableRule(False, PARENT_RECORD, "Parents' exchange schedule."),
    "custody_intervals": TableRule(False, PARENT_RECORD, "Parents' custody schedule."),
    "schedule_events": TableRule(False, PARENT_RECORD, "Parents' calendar."),
    "exchange_check_ins": TableRule(False, PARENT_RECORD, "Parents' handoff check-ins."),
    "expense_requests": TableRule(False, PARENT_RECORD, "Parents' expenses."),
    "obligations": TableRule(False, PARENT_RECORD, "Parents' financial obligations."),
    "quick_accords": TableRule(False, PARENT_RECORD, "Parents' agreements."),
    # Synthetic test-harness data, never a real child
    "bug_hunt_families": TableRule(False, NOT_CHILD_DATA, "Bug-hunt test families (made-up names)."),
}

EXPORT_TABLES = [t for t, r in CHILD_DATA_TABLES.items() if r.export]

# Never leave the server, even in an export.
SECRET_COLUMNS = {
    "child_users": {"pin_hash", "device_setup_code", "failed_pin_attempts", "pin_locked_until"},
    "circle_call_sessions": {"circle_contact_token", "child_token"},
    "recordings": {"download_url"},
    # The consenting parent's network details are not part of the child's data.
    "parental_consents": {"ip_address", "user_agent"},
}

SIGNED_LINK_SECONDS = 24 * 3600
EXPORT_SYNC_ROW_LIMIT = 5000

# Columns on legal hold. Rows (and everything under them) are never deleted.
_HOLD_ATTR = {
    "circle_call_sessions": "legal_hold",
    "kidcoms_sessions": "legal_hold",
    "call_monitor_sessions": "legal_hold",
    "supervised_sessions": "legal_hold",
    "circle_messages": "legal_hold",
    "parent_child_messages": "legal_hold",
    "chat_safety_events": "legal_hold",
    "recordings": "is_protected",
}


# ---------------------------------------------------------------------------
# Collect
# ---------------------------------------------------------------------------


@dataclass
class Collected:
    child: Child
    rows: Dict[str, List[Any]] = field(default_factory=dict)

    def ids(self, table: str) -> List[str]:
        return [r.id for r in self.rows.get(table, [])]

    def count(self) -> int:
        return sum(len(v) for v in self.rows.values())


async def _all(db: AsyncSession, stmt) -> List[Any]:
    return list((await db.execute(stmt)).scalars().all())


async def collect(db: AsyncSession, child: Child) -> Collected:
    """Every row about this child, keyed by table name."""
    cid = child.id
    c = Collected(child=child)
    r = c.rows
    r["children"] = [child]
    r["child_users"] = await _all(db, select(ChildUser).where(ChildUser.child_id == cid))

    r["circle_messages"] = await _all(db, select(CircleMessage).where(CircleMessage.child_id == cid))
    urls = [m.attachment_url for m in r["circle_messages"] if m.attachment_url]
    hashes = [hashlib.sha256(u.encode()).hexdigest() for u in urls]
    uploader_ids = [cid] + [u.id for u in r["child_users"]]
    uploads = await _all(db, select(CircleMessageUpload).where(
        (CircleMessageUpload.uploader_type == "child") & CircleMessageUpload.uploader_id.in_(uploader_ids)
    ))
    if hashes:
        seen = {u.id for u in uploads}
        uploads += [u for u in await _all(db, select(CircleMessageUpload).where(
            CircleMessageUpload.url_hash.in_(hashes))) if u.id not in seen]
    r["circle_message_uploads"] = uploads
    r["parent_child_messages"] = await _all(db, select(ParentChildMessage).where(ParentChildMessage.child_id == cid))
    r["chat_safety_events"] = await _all(db, select(ChatSafetyEvent).where(ChatSafetyEvent.child_id == cid))

    r["kidcoms_sessions"] = await _all(db, select(KidComsSession).where(KidComsSession.child_id == cid))
    k = c.ids("kidcoms_sessions")
    r["kidcoms_messages"] = await _all(db, select(KidComsMessage).where(KidComsMessage.session_id.in_(k)))
    r["kidcoms_session_invites"] = await _all(db, select(KidComsSessionInvite).where(KidComsSessionInvite.session_id.in_(k)))
    r["kidspace_goodnight_calls"] = await _all(db, select(GoodnightCall).where(
        (GoodnightCall.child_id == cid) | GoodnightCall.session_id.in_(k)))
    r["kidcoms_communication_logs"] = await _all(db, select(KidComsCommunicationLog).where(
        (KidComsCommunicationLog.child_id == cid) | KidComsCommunicationLog.session_id.in_(k)))
    r["recordings"] = await _all(db, select(Recording).where(Recording.kidcoms_session_id.in_(k)))
    rec = c.ids("recordings")
    r["transcriptions"] = await _all(db, select(Transcription).where(Transcription.recording_id.in_(rec)))
    r["transcription_chunks"] = await _all(db, select(TranscriptionChunk).where(
        TranscriptionChunk.transcription_id.in_(c.ids("transcriptions"))))
    r["recording_access_logs"] = await _all(db, select(RecordingAccessLog).where(RecordingAccessLog.recording_id.in_(rec)))
    r["recording_export_logs"] = await _all(db, select(RecordingExportLog).where(RecordingExportLog.recording_id.in_(rec)))
    r["supervised_sessions"] = await _all(db, select(SupervisedSession).where(SupervisedSession.kidcoms_session_id.in_(k)))
    r["supervision_events"] = await _all(db, select(SupervisionEvent).where(
        SupervisionEvent.session_id.in_(c.ids("supervised_sessions"))))

    r["circle_call_rooms"] = await _all(db, select(CircleCallRoom).where(CircleCallRoom.child_id == cid))
    r["circle_call_sessions"] = await _all(db, select(CircleCallSession).where(CircleCallSession.child_id == cid))
    s = c.ids("circle_call_sessions")
    r["circle_call_transcript_chunks"] = await _all(db, select(CircleCallTranscriptChunk).where(CircleCallTranscriptChunk.session_id.in_(s)))
    r["circle_call_flags"] = await _all(db, select(CircleCallFlag).where(CircleCallFlag.session_id.in_(s)))
    r["video_frame_analyses"] = await _all(db, select(VideoFrameAnalysis).where(VideoFrameAnalysis.circle_session_id.in_(s)))
    r["call_violation_trackers"] = await _all(db, select(CallViolationTracker).where(CallViolationTracker.circle_session_id.in_(s)))
    r["recording_access_requests"] = await _all(db, select(RecordingAccessRequest).where(RecordingAccessRequest.session_id.in_(s)))
    r["call_monitor_sessions"] = await _all(db, select(CallMonitorSession).where(
        (CallMonitorSession.child_id == cid) | CallMonitorSession.circle_call_session_id.in_(s)
        | CallMonitorSession.kidcoms_session_id.in_(k)))
    r["call_monitor_events"] = await _all(db, select(CallMonitorEvent).where(
        CallMonitorEvent.session_id.in_(c.ids("call_monitor_sessions"))))

    r["kidspace_usage"] = await _all(db, select(KidSpaceUsage).where(KidSpaceUsage.child_id == cid))
    r["kidspace_activity"] = await _all(db, select(KidSpaceActivity).where(KidSpaceActivity.child_id == cid))
    r["chores"] = await _all(db, select(Chore).where(Chore.child_id == cid))
    r["reward_redemptions"] = await _all(db, select(RewardRedemption).where(RewardRedemption.child_id == cid))
    r["child_photos"] = await _all(db, select(ChildPhoto).where(ChildPhoto.child_id == cid))
    r["circle_permissions"] = await _all(db, select(CirclePermission).where(CirclePermission.child_id == cid))
    r["circle_contacts"] = await _all(db, select(CircleContact).where(CircleContact.child_id == cid))
    r["wallets"] = await _all(db, select(Wallet).where((Wallet.owner_type == "child") & (Wallet.owner_id == cid)))
    r["wallet_transactions"] = await _all(db, select(WalletTransaction).where(WalletTransaction.wallet_id.in_(c.ids("wallets"))))
    r["child_wallet_contributions"] = await _all(db, select(ChildWalletContribution).where(ChildWalletContribution.child_id == cid))
    r["cubbie_items"] = await _all(db, select(CubbieItem).where(CubbieItem.child_id == cid))
    r["parental_consents"] = await _all(db, select(ParentalConsent).where(
        ParentalConsent.child_id == cid).order_by(ParentalConsent.created_at))
    return c


# ---------------------------------------------------------------------------
# Serialising
# ---------------------------------------------------------------------------


def _jsonable(v: Any) -> Any:
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return str(v)
    if isinstance(v, bytes):
        return None
    return v


def row_dict(table: str, obj: Any) -> Dict[str, Any]:
    secret = SECRET_COLUMNS.get(table, set())
    out = {}
    for attr in sa_inspect(obj).mapper.column_attrs:
        name = attr.columns[0].name
        if name in secret:
            continue
        out[name] = _jsonable(getattr(obj, attr.key))
    return out


def storage_ref_from_url(url: Optional[str]) -> Optional[Tuple[str, str]]:
    """(bucket, path) for a Supabase storage URL, else None."""
    if not url:
        return None
    parts = urlparse(url).path.split("/storage/v1/object/", 1)
    if len(parts) != 2:
        return None
    segs = parts[1].split("/")
    if len(segs) < 3 or segs[0] not in ("public", "sign", "authenticated"):
        return None
    return segs[1], unquote("/".join(segs[2:]))


def files_for(c: Collected, tables: Optional[Iterable[str]] = None) -> List[Tuple[str, str, str]]:
    """(table, bucket, path) for every stored file about the child."""
    from app.services.storage import StorageBucket

    wanted = set(tables) if tables is not None else None
    out: List[Tuple[str, str, str]] = []

    def add(table: str, bucket: Optional[str], path: Optional[str]) -> None:
        if bucket and path and (wanted is None or table in wanted):
            out.append((table, bucket, path))

    for s in c.rows.get("circle_call_sessions", []):
        add("circle_call_sessions", StorageBucket.CALL_RECORDINGS, s.recording_storage_path)
        add("circle_call_sessions", StorageBucket.CALL_RECORDINGS, s.transcript_storage_path)
    for rec in c.rows.get("recordings", []):
        add("recordings", rec.s3_bucket, rec.s3_key)
    for t in c.rows.get("transcriptions", []):
        add("transcriptions", t.s3_bucket, t.s3_key)
    for f in c.rows.get("video_frame_analyses", []):
        add("video_frame_analyses", StorageBucket.ARIA_FRAME_EVIDENCE, f.frame_storage_path)
    for u in c.rows.get("circle_message_uploads", []):
        add("circle_message_uploads", StorageBucket.MESSAGE_ATTACHMENTS, u.storage_path)
    for ch in c.rows.get("chores", []):
        add("chores", ch.completion_photo_bucket, ch.completion_photo_key)
    for p in c.rows.get("child_photos", []):
        for url in (p.photo_url, p.thumbnail_url):
            ref = storage_ref_from_url(url)
            if ref:
                add("child_photos", *ref)
    ref = storage_ref_from_url(c.child.photo_url)
    if ref:
        add("children", *ref)
    return out


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------


async def _signed_link(bucket: str, path: str) -> Optional[str]:
    from app.services.storage import storage_service

    try:
        return await storage_service.get_signed_url(bucket, path, expires_in=SIGNED_LINK_SECONDS)
    except Exception as e:  # noqa: BLE001
        logger.warning("child export: no signed link for %s/%s: %s", bucket, path, e)
        return None


README = """This archive holds the data CommonGround keeps about your child.

tables/<name>.json   one file per kind of record (see manifest.json)
media.json           download links for recordings, pictures and photos.
                     The links stop working 24 hours after this export.

Records the co-parents keep about the child (custody days, calendar,
expenses, messages between the parents) are part of your own account
data and are not repeated here.
"""


async def build_export(db: AsyncSession, child: Child) -> Tuple[bytes, Dict[str, int]]:
    """ZIP bytes and per-table counts. Every exportable table gets a file."""
    c = await collect(db, child)
    counts: Dict[str, int] = {}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for table in EXPORT_TABLES:
            rows = [row_dict(table, o) for o in c.rows.get(table, [])]
            counts[table] = len(rows)
            zf.writestr(f"tables/{table}.json", json.dumps(rows, indent=2, default=str))
        media = []
        for table, bucket, path in files_for(c):
            media.append({"table": table, "path": path, "url": await _signed_link(bucket, path)})
        zf.writestr("media.json", json.dumps(media, indent=2))
        from app.services import retention

        zf.writestr("manifest.json", json.dumps({
            "child_id": child.id,
            "generated_at": datetime.utcnow().isoformat() + "Z",
            "tables": counts,
            "media_files": len(media),
            "media_links_valid_hours": SIGNED_LINK_SECONDS // 3600,
            "retention": retention.summary(),
            "not_included": {t: r.note for t, r in CHILD_DATA_TABLES.items() if not r.export},
        }, indent=2))
        zf.writestr("README.txt", README)
    return buf.getvalue(), counts


async def export_size(db: AsyncSession, child: Child) -> int:
    return (await collect(db, child)).count()


async def export_in_background(child_id: str, requested_by: str) -> None:
    """Build a large export, store it for 24h, and tell the parent."""
    from app.core.database import AsyncSessionLocal
    from app.services.notification_service import NotificationService
    from app.services.storage import StorageBucket, storage_service

    async with AsyncSessionLocal() as db:
        try:
            child = (await db.execute(select(Child).where(Child.id == child_id))).scalar_one()
            data, _ = await build_export(db, child)
            path = f"{EXPORT_FOLDER}/{int(time.time())}-{hashlib.sha256(f'{child_id}{time.time()}'.encode()).hexdigest()[:24]}.zip"
            await storage_service.upload_file(
                bucket=StorageBucket.REPORTS, path=path, file_content=data,
                content_type="application/zip", upsert=False,
            )
            link = await storage_service.get_signed_url(StorageBucket.REPORTS, path, expires_in=SIGNED_LINK_SECONDS)
            await NotificationService().create(
                db, user_id=requested_by, notification_type="other",
                title="Your child's data is ready",
                body="The download link works for 24 hours.",
                action_url=link, family_file_id=child.family_file_id,
                metadata={"kind": "child_data_export", "child_id": child_id},
            )
        except Exception as e:  # noqa: BLE001
            logger.exception("child export failed for %s: %s", child_id, e)


EXPORT_FOLDER = "child-exports"


# ---------------------------------------------------------------------------
# Deletion
# ---------------------------------------------------------------------------

# Order matters with enforced foreign keys: dependents before parents.
DELETE_ORDER = [
    "circle_call_flags", "circle_call_transcript_chunks", "video_frame_analyses",
    "call_violation_trackers", "recording_access_requests",
    "call_monitor_events", "call_monitor_sessions",
    "supervision_events", "supervised_sessions",
    "transcription_chunks", "transcriptions", "recording_access_logs", "recording_export_logs",
    "recordings",
    "kidcoms_messages", "kidcoms_session_invites", "kidcoms_communication_logs",
    "kidspace_goodnight_calls", "kidcoms_sessions",
    "circle_call_sessions", "circle_call_rooms",
    "circle_messages", "circle_message_uploads", "chat_safety_events", "parent_child_messages",
    "kidspace_usage", "kidspace_activity", "chores", "reward_redemptions", "child_photos", "circle_permissions",
    "child_users",
]

# What KidSpace-only deletion removes (the old /kidcoms/children/{id}/data scope).
KIDSPACE_TABLES = set(DELETE_ORDER) - {"child_photos"}

_PARENT_OF = {
    # table -> (attribute holding the parent id, parent table)
    "circle_call_flags": ("session_id", "circle_call_sessions"),
    "circle_call_transcript_chunks": ("session_id", "circle_call_sessions"),
    "video_frame_analyses": ("circle_session_id", "circle_call_sessions"),
    "call_violation_trackers": ("circle_session_id", "circle_call_sessions"),
    "recording_access_requests": ("session_id", "circle_call_sessions"),
    "call_monitor_events": ("session_id", "call_monitor_sessions"),
    "supervision_events": ("session_id", "supervised_sessions"),
    "supervised_sessions": ("kidcoms_session_id", "kidcoms_sessions"),
    "transcription_chunks": ("transcription_id", "transcriptions"),
    "transcriptions": ("recording_id", "recordings"),
    "recording_access_logs": ("recording_id", "recordings"),
    "recording_export_logs": ("recording_id", "recordings"),
    "recordings": ("kidcoms_session_id", "kidcoms_sessions"),
    "kidcoms_messages": ("session_id", "kidcoms_sessions"),
    "kidcoms_session_invites": ("session_id", "kidcoms_sessions"),
    "kidcoms_communication_logs": ("session_id", "kidcoms_sessions"),
    "kidspace_goodnight_calls": ("session_id", "kidcoms_sessions"),
}

# Profile fields cleared on full deletion (the row stays as a stub).
_PROFILE_CLEAR = [
    "middle_name", "preferred_name", "birth_city", "birth_state", "gender", "pronouns",
    "photo_url", "special_needs_notes", "allergies", "medications", "medical_conditions",
    "blood_type", "pediatrician_name", "pediatrician_phone", "dentist_name", "dentist_phone",
    "therapist_name", "therapist_phone", "insurance_provider", "insurance_policy_number",
    "school_name", "school_address", "grade_level", "teacher_name", "teacher_email",
    "favorite_foods", "food_dislikes", "favorite_activities", "comfort_items",
    "bedtime_routine", "clothing_size", "shoe_size", "temperament_notes",
    "fears_anxieties", "calming_strategies", "emergency_contacts", "field_contributors",
]


def held_ids(c: Collected) -> Dict[str, set]:
    """Ids under legal hold per table, including everything under a held parent."""
    held: Dict[str, set] = {t: set() for t in c.rows}
    for table, attr in _HOLD_ATTR.items():
        held[table] = {o.id for o in c.rows.get(table, []) if getattr(o, attr, False)}
    # Upward: a held recording or supervised visit keeps its call (foreign keys).
    for rec in c.rows.get("recordings", []):
        if rec.id in held["recordings"] and rec.kidcoms_session_id:
            held["kidcoms_sessions"].add(rec.kidcoms_session_id)
    for sup in c.rows.get("supervised_sessions", []):
        if sup.id in held["supervised_sessions"]:
            held["kidcoms_sessions"].add(sup.kidcoms_session_id)
    # A monitor/supervision record of a held call is held too.
    held_calls = held["circle_call_sessions"]
    held_ks = held["kidcoms_sessions"]
    for m in c.rows.get("call_monitor_sessions", []):
        if m.circle_call_session_id in held_calls or m.kidcoms_session_id in held_ks:
            held["call_monitor_sessions"].add(m.id)
    held["circle_call_rooms"] |= {s.room_id for s in c.rows.get("circle_call_sessions", []) if s.id in held_calls}
    # Walk parents before children so holds flow down.
    for table in ["supervised_sessions", "recordings", "transcriptions"] + [
        t for t in _PARENT_OF if t not in ("supervised_sessions", "recordings", "transcriptions")
    ]:
        attr, parent = _PARENT_OF[table]
        held.setdefault(table, set())
        held[table] |= {o.id for o in c.rows.get(table, []) if getattr(o, attr, None) in held.get(parent, set())}
    # Pictures in held chat messages stay with them.
    held_urls = {
        hashlib.sha256(m.attachment_url.encode()).hexdigest()
        for m in c.rows.get("circle_messages", []) if m.id in held["circle_messages"] and m.attachment_url
    }
    held["circle_message_uploads"] = {u.id for u in c.rows.get("circle_message_uploads", []) if u.url_hash in held_urls}
    return held


def _secret_ok(token_secret: str) -> bytes:
    return hashlib.sha256(f"child-data-delete:{token_secret}".encode()).digest()


TOKEN_SECONDS = 15 * 60


def make_deletion_token(child_id: str, user_id: str, secret: str, now: Optional[float] = None) -> str:
    exp = int((now or time.time()) + TOKEN_SECONDS)
    msg = f"{child_id}:{user_id}:{exp}"
    sig = hmac.new(_secret_ok(secret), msg.encode(), hashlib.sha256).hexdigest()
    return f"{exp}.{sig}"


def check_deletion_token(token: str, child_id: str, user_id: str, secret: str, now: Optional[float] = None) -> bool:
    try:
        exp_s, sig = token.split(".", 1)
        exp = int(exp_s)
    except (ValueError, AttributeError):
        return False
    if exp < (now or time.time()):
        return False
    expected = hmac.new(_secret_ok(secret), f"{child_id}:{user_id}:{exp}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)


async def _delete_files(files: List[Tuple[str, str, str]]) -> Dict[str, int]:
    from app.services.storage import storage_service

    by_bucket: Dict[str, List[str]] = {}
    for _, bucket, path in files:
        by_bucket.setdefault(bucket, []).append(path)
    done = failed = 0
    for bucket, paths in by_bucket.items():
        if await storage_service.delete_files(bucket, paths):
            done += len(paths)
        else:
            failed += len(paths)
            logger.error("child data: could not delete %d files in %s", len(paths), bucket)
    return {"deleted": done, "failed": failed}


async def _revoke_child_logins(child_users: List[ChildUser]) -> None:
    try:
        from app.core.redis_client import get_redis

        r = await get_redis()
        if r is not None:
            for u in child_users:
                await r.setex(f"user_revoked:{u.id}", 7 * 24 * 3600, "1")
    except Exception as e:  # noqa: BLE001 - deleting the row already blocks login
        logger.warning("child data: revocation sentinel failed: %s", e)


async def preview_deletion(db: AsyncSession, child: Child, scope: str = "all") -> Dict[str, Any]:
    return await delete_child_data(db, child, scope=scope, dry_run=True)


async def delete_child_data(
    db: AsyncSession,
    child: Child,
    *,
    scope: str = "all",
    dry_run: bool = False,
    requested_by: Optional[str] = None,
) -> Dict[str, Any]:
    """Delete (or anonymise) every row and file about ``child``.

    scope="all": everything in the registry with action delete/anonymise/
    deactivate/retain. scope="kidspace": only KidSpace data; the profile and
    photos stay. Legal-hold rows are kept and counted. Commits unless dry_run.
    """
    from app.services.daily_video import daily_service

    if scope not in ("all", "kidspace"):
        raise ValueError("scope must be 'all' or 'kidspace'")
    c = await collect(db, child)
    held = held_ids(c)
    tables = [t for t in DELETE_ORDER if scope == "all" or t in KIDSPACE_TABLES]

    plan: Dict[str, List[Any]] = {
        t: [o for o in c.rows.get(t, []) if o.id not in held.get(t, set())] for t in tables
    }
    report: Dict[str, Any] = {
        "child_id": child.id, "scope": scope, "dry_run": dry_run,
        "deleted": {t: len(v) for t, v in plan.items() if v},
        "held": {t: len(v) for t, v in held.items() if v and t in tables},
        "anonymised": {}, "deactivated": {}, "retained": {},
    }
    doomed = Collected(child=child, rows=plan)
    files = files_for(doomed, tables=[t for t in tables if t != "children"])
    if scope == "all":
        files += files_for(c, ["children"])
    files = list({(b, p): (t, b, p) for t, b, p in files}.values())
    report["files"] = {"to_delete": len(files)}

    report["retained"]["parental_consents"] = len(c.rows.get("parental_consents", []))
    if not report["retained"]["parental_consents"]:
        del report["retained"]["parental_consents"]
    if scope == "all":
        report["deactivated"]["circle_contacts"] = len([x for x in c.rows["circle_contacts"] if x.is_active])
        report["retained"].update({t: len(c.rows.get(t, [])) for t in ("wallets", "wallet_transactions", "child_wallet_contributions") if c.rows.get(t)})
        report["anonymised"]["children"] = 1
    if dry_run:
        return report

    # Files and Daily first: if the database step fails afterwards the data
    # is still gone, which is what was asked for.
    report["files"].update(await _delete_files(files))
    daily = {"recordings_deleted": 0, "rooms_deleted": 0}
    for s in plan.get("circle_call_sessions", []):
        if s.daily_recording_id and s.daily_recording_id != "pending":
            daily["recordings_deleted"] += int(bool(await daily_service.delete_recording(s.daily_recording_id)))
    for rec in plan.get("recordings", []):
        if rec.daily_recording_id:
            daily["recordings_deleted"] += int(bool(await daily_service.delete_recording(rec.daily_recording_id)))
    for room in plan.get("circle_call_rooms", []):
        try:
            daily["rooms_deleted"] += int(bool(await daily_service.delete_room(room.daily_room_name)))
        except Exception as e:  # noqa: BLE001
            logger.warning("child data: Daily room %s not deleted: %s", room.daily_room_name, e)
    report["daily"] = daily

    await _revoke_child_logins(plan.get("child_users", []))
    for table in tables:
        for obj in plan[table]:
            await db.delete(obj)
        await db.flush()

    _close_consents(c.rows.get("parental_consents", []), requested_by, minimise=scope == "all")

    if scope == "all":
        for contact in c.rows["circle_contacts"]:
            contact.is_active = False
        for gift in c.rows["child_wallet_contributions"]:
            gift.message = None
            gift.purpose = None
        _anonymise_profile(child)
    else:
        child.coppa_consent_given = False
        child.coppa_consent_at = None
        child.coppa_consent_by = None

    try:
        from app.models.audit import AuditLog

        db.add(AuditLog(
            user_id=requested_by, action="child_data.delete", resource_type="child",
            resource_id=child.id, method="DELETE", endpoint="/child-data/{child_id}",
            status="success", status_code=200,
            description=f"Child data deleted (scope={scope})",
            extra_metadata={k: report[k] for k in ("deleted", "held", "files")},
        ))
    except Exception as e:  # noqa: BLE001
        logger.warning("child data: audit row failed: %s", e)
    await db.commit()
    logger.info("child data deleted for %s: %s", child.id, report["deleted"])
    return report


def _close_consents(consents: List[ParentalConsent], requested_by: Optional[str], *, minimise: bool) -> None:
    """Consent records are kept as compliance proof (see module doc).

    Any consent still active or pending ends: KidSpace data is gone, so a
    parent must consent again before the child can use it. On full deletion
    the record is minimised to what proves consent and withdrawal.
    """
    now = datetime.utcnow()
    for row in consents:
        if row.status in (CONSENT_ACTIVE, CONSENT_PENDING):
            row.status = CONSENT_WITHDRAWN
            row.withdrawn_at = row.withdrawn_at or now
            row.withdrawn_by = row.withdrawn_by or requested_by
            row.withdrawal_reason = "child data deleted"
        if minimise:
            row.ip_address = None
            row.user_agent = None
            if row.withdrawal_reason and row.withdrawal_reason != "child data deleted":
                row.withdrawal_reason = None


def _anonymise_profile(child: Child) -> None:
    for name in _PROFILE_CLEAR:
        if hasattr(child, name):
            setattr(child, name, None)
    child.first_name = "Deleted"
    child.last_name = "Child"
    if child.date_of_birth:
        # Year only: keeps age-based support calculations working.
        child.date_of_birth = date(child.date_of_birth.year, 1, 1)
    child.has_special_needs = False
    child.has_iep = False
    child.has_504 = False
    child.is_active = False
    child.coppa_consent_given = False
    child.coppa_consent_at = None
    child.coppa_consent_by = None
