"""Child data export, deletion, retention and account finalisation.

Storage (Supabase) and Daily are mocked; the database is in-memory SQLite.
"""

import calendar
import io
import json
import zipfile
from datetime import date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import func, select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.base import Base
from app.models.call_monitor import CallMonitorEvent, CallMonitorSession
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
    KidSpaceUsage,
)
from app.models.parent_child_message import ParentChildMessage
from app.models.recording import Recording, RecordingAccessLog, Transcription, TranscriptionChunk
from app.models.reward import Reward, RewardRedemption
from app.models.supervision import SupervisedSession, SupervisionEvent, SupervisionProfile
from app.models.wallet import ChildWalletContribution, Wallet, WalletTransaction
from app.services import child_data, retention

NOW = datetime(2026, 12, 4, 12, 0, 0)
OLD = NOW - timedelta(days=400)
SB = "https://example.supabase.co/storage/v1/object/public"


class FakeStorage:
    def __init__(self):
        self.deleted = []
        self.uploaded = []
        self.listing = []

    async def delete_files(self, bucket, paths):
        self.deleted += [(bucket, p) for p in paths]
        return True

    async def get_signed_url(self, bucket, path, expires_in=3600):
        return f"https://signed/{bucket}/{path}?e={expires_in}"

    async def upload_file(self, bucket, path, file_content, content_type, upsert=True):
        self.uploaded.append((bucket, path, file_content))
        return f"https://signed/{bucket}/{path}"

    async def list_files(self, bucket, folder="", limit=100, offset=0):
        return list(self.listing)


class FakeDaily:
    def __init__(self):
        self.deleted_recordings = []
        self.deleted_rooms = []
        self.recordings = []

    async def delete_recording(self, rid):
        self.deleted_recordings.append(rid)
        return True

    async def delete_room(self, room):
        self.deleted_rooms.append(room)
        return True

    async def get_recording_access_link(self, rid):
        return f"https://daily/{rid}.mp4"

    async def get_recordings(self, room):
        return []

    async def list_recordings(self, limit=100, starting_after=None):
        return [] if starting_after else list(self.recordings)


@pytest_asyncio.fixture
async def env(monkeypatch):
    import app.services.daily_video as dv
    import app.services.storage as st

    storage, daily = FakeStorage(), FakeDaily()
    monkeypatch.setattr(st, "storage_service", storage)
    monkeypatch.setattr(dv, "daily_service", daily)
    import app.services.recording as rec_mod
    monkeypatch.setattr(rec_mod, "storage_service", storage)

    notes = []

    async def fake_create(self, db, **kw):
        notes.append(kw)

    from app.services.notification_service import NotificationService
    monkeypatch.setattr(NotificationService, "create", fake_create)

    engine, db = await make_session()
    yield SimpleNamespace(db=db, storage=storage, daily=daily, notes=notes)
    await db.close()
    await engine.dispose()


async def seed(db, *, with_parent_b=True):
    """A family with one child who has something in every table."""
    a = make_user("a")
    b = make_user("b") if with_parent_b else None
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Maya", last_name="T",
                  date_of_birth=date(2017, 6, 9), allergies="peanuts",
                  photo_url=f"{SB}/children/{fam.id}/maya.jpg", status="active")
    sibling = Child(id=new_id(), family_file_id=fam.id, first_name="Leo", last_name="T",
                    date_of_birth=date(2019, 1, 1), status="active")
    contact = CircleContact(id=new_id(), family_file_id=fam.id, contact_name="Grandma",
                            added_by=a.id, child_id=child.id, is_active=True)
    cu = ChildUser(id=new_id(), child_id=child.id, family_file_id=fam.id, username="maya",
                   pin_hash="SECRET-HASH", device_setup_code="ABC123")
    objs = [u for u in (a, b) if u] + [fam, child, sibling, contact, cu]

    url = "https://signed/message_attachments/circle-messages/child/x/pic.png"
    import hashlib
    objs += [
        CircleMessage(id=new_id(), family_file_id=fam.id, child_id=child.id, sender_id=child.id,
                      sender_type="child", sender_name="Maya", recipient_id=contact.id,
                      recipient_type="circle_contact", content="hi grandma", attachment_url=url,
                      sent_at=NOW),
        CircleMessage(id=new_id(), family_file_id=fam.id, child_id=sibling.id, sender_id=sibling.id,
                      sender_type="child", sender_name="Leo", recipient_id=contact.id,
                      recipient_type="circle_contact", content="sibling msg", sent_at=NOW),
        CircleMessageUpload(id=new_id(), uploader_type="child", uploader_id=child.id,
                            family_file_id=fam.id, storage_path="circle-messages/child/x/pic.png",
                            url=url, url_hash=hashlib.sha256(url.encode()).hexdigest(),
                            file_name="pic.png", content_type="image/png", file_size=10),
        ParentChildMessage(id=new_id(), family_file_id=fam.id, child_id=child.id, sender_id=a.id,
                           sender_type="parent", sender_name="Mom", content="dinner at 6"),
        ChatSafetyEvent(id=new_id(), family_file_id=fam.id, child_id=child.id, channel="circle",
                        sender_type="circle_contact", sender_id=contact.id, sender_name="Grandma",
                        severity="moderate", action_taken="blocked"),
    ]
    ks = KidComsSession(id=new_id(), family_file_id=fam.id, child_id=child.id,
                        initiated_by_id=child.id, initiated_by_type="child", daily_room_name="kc-1")
    rec = Recording(id=new_id(), family_file_id=fam.id, kidcoms_session_id=ks.id,
                    recording_type="kidcoms", daily_room_name="kc-1", daily_recording_id="d-rec-1",
                    s3_bucket="call_recordings", s3_key=f"{fam.id}/kidcoms/{ks.id}/r.mp4",
                    status="completed", safety_flagged=True)
    tr = Transcription(id=new_id(), recording_id=rec.id)
    prof = SupervisionProfile(id=new_id(), family_file_id=fam.id, supervised_parent_id=b.id if b else a.id,
                              created_by=a.id, status="active")
    sup = SupervisedSession(id=new_id(), profile_id=prof.id, family_file_id=fam.id,
                            kidcoms_session_id=ks.id, supervised_parent_id=prof.supervised_parent_id)
    objs += [
        ks, rec, tr, prof, sup,
        KidComsMessage(id=new_id(), session_id=ks.id, sender_id=child.id, sender_type="child",
                       sender_name="Maya", content="hello"),
        KidComsSessionInvite(id=new_id(), session_id=ks.id, invited_by_id=a.id, invited_by_type="parent",
                             invite_token=new_id(), invite_url="https://x", expires_at=NOW),
        KidComsCommunicationLog(id=new_id(), family_file_id=fam.id, child_id=child.id,
                                contact_type="parent_a", communication_type="video", started_at=NOW),
        TranscriptionChunk(id=new_id(), transcription_id=tr.id, content="words", start_time=0.0, end_time=1.0),
        RecordingAccessLog(id=new_id(), recording_id=rec.id, family_file_id=fam.id, user_id=a.id,
                           user_role="parent", action="view", content_hash="h", sequence_number=1),
        SupervisionEvent(id=new_id(), session_id=sup.id, seq=1, kind="start", prev_hash="0", hash="1"),
    ]
    room = CircleCallRoom(id=new_id(), family_file_id=fam.id, child_id=child.id, circle_contact_id=contact.id,
                          daily_room_name="cg-circle-1", daily_room_url="https://x.daily.co/cg-circle-1")
    call = CircleCallSession(id=new_id(), family_file_id=fam.id, room_id=room.id, child_id=child.id,
                             circle_contact_id=contact.id, initiated_by_id=child.id, initiated_by_type="child",
                             daily_room_name=room.daily_room_name, daily_room_url=room.daily_room_url,
                             child_token="SECRET-TOKEN", recording_storage_path=f"circle-call-recordings/{fam.id}/c/recording.mp4",
                             daily_recording_id="d-circle-1", safety_flagged=True, safety_flag_reason="flag")
    chunk = CircleCallTranscriptChunk(id=new_id(), session_id=call.id, speaker_id=contact.id, speaker_name="G",
                                      speaker_type="circle_contact", content="text", confidence=0.9,
                                      start_time=0.0, end_time=1.0)
    mon = CallMonitorSession(id=new_id(), family_file_id=fam.id, policy="circle", circle_call_session_id=call.id,
                             child_id=child.id, monitored_party_type="circle_contact",
                             monitored_party_id=contact.id, daily_user_id="u")
    objs += [
        room, call, chunk, mon,
        CircleCallFlag(id=new_id(), session_id=call.id, flag_type="real_time", toxicity_score=0.6,
                       severity="medium", categories=["secrecy"], triggers=[], intervention_message="m"),
        VideoFrameAnalysis(id=new_id(), circle_session_id=call.id, participant_id="p", frame_number=1,
                           call_time_seconds=1.0, frame_hash="h", frame_storage_path="frames/1.jpg"),
        CallViolationTracker(id=new_id(), circle_session_id=call.id, participant_id="p"),
        CallMonitorEvent(id=new_id(), session_id=mon.id, seq=1, kind="flag", text="said",
                         prev_hash="0", hash="1"),
        KidSpaceUsage(id=new_id(), child_id=child.id, usage_date=NOW.date(), minutes=10),
        Chore(id=new_id(), family_file_id=fam.id, child_id=child.id, assigned_by=a.id, title="Dishes",
              completion_photo_bucket="chore-proofs", completion_photo_key=f"{fam.id}/c/1.jpg",
              completed_at=NOW),
        ChildPhoto(id=new_id(), child_id=child.id, uploaded_by=a.id, photo_url=f"{SB}/children/{fam.id}/p1.jpg"),
        CirclePermission(id=new_id(), circle_contact_id=contact.id, child_id=child.id, family_file_id=fam.id),
        CubbieItem(id=new_id(), child_id=child.id, name="Backpack", added_by=a.id),
    ]
    reward = Reward(id=new_id(), family_file_id=fam.id, created_by=a.id, title="Ice cream", cost_amount=Decimal("2"))
    wallet = Wallet(id=new_id(), owner_type="child", owner_id=child.id, wallet_type="child_ledger")
    objs += [
        reward, wallet,
        RewardRedemption(id=new_id(), reward_id=reward.id, child_id=child.id, family_file_id=fam.id,
                         cost_at_redemption=Decimal("2")),
        WalletTransaction(id=new_id(), wallet_id=wallet.id, transaction_type="credit",
                          amount=Decimal("5"), description="chore"),
        ChildWalletContribution(id=new_id(), child_wallet_id=wallet.id, child_id=child.id, family_file_id=fam.id,
                                contributor_name="Aunt", contributor_email="aunt@x.com", amount=Decimal("5"),
                                stripe_payment_intent_id="pi_1", message="Happy birthday Maya!", purpose="bday"),
    ]
    db.add_all(objs)
    await db.commit()
    return SimpleNamespace(a=a, b=b, fam=fam, child=child, sibling=sibling, contact=contact,
                           child_user=cu, call=call, ks=ks, rec=rec)


# --- registry: no table about a child can be missed -------------------------

_CHILD_COLUMNS = {"child_id", "child_ids", "child_name", "children_names", "children_present"}


def _child_tables() -> set:
    """Tables with a child column / FK to children, plus anything hanging off a deleted table."""
    found = set()
    for t in Base.metadata.tables.values():
        if t.name == "children":
            continue
        if any(c.name in _CHILD_COLUMNS or c.name.endswith("_child_ids") for c in t.columns):
            found.add(t.name)
        if any(fk.column.table.name == "children" for c in t.columns for fk in c.foreign_keys):
            found.add(t.name)
    changed = True
    while changed:
        changed = False
        deleted = {n for n in found if child_data.CHILD_DATA_TABLES.get(n) and
                   child_data.CHILD_DATA_TABLES[n].action == child_data.DELETE}
        for t in Base.metadata.tables.values():
            if t.name in found:
                continue
            if any(fk.column.table.name in deleted for c in t.columns for fk in c.foreign_keys):
                found.add(t.name)
                changed = True
    return found


def test_every_table_about_a_child_is_in_the_registry():
    missing = sorted(_child_tables() - set(child_data.CHILD_DATA_TABLES))
    assert not missing, f"Add these to child_data.CHILD_DATA_TABLES (export + delete rule): {missing}"


def test_registry_names_real_tables_and_delete_order_is_complete():
    for name in child_data.CHILD_DATA_TABLES:
        assert name in Base.metadata.tables, name
    deletes = {t for t, r in child_data.CHILD_DATA_TABLES.items() if r.action == child_data.DELETE}
    assert deletes == set(child_data.DELETE_ORDER)


@pytest.mark.asyncio
async def test_collector_covers_every_exported_table(env):
    s = await seed(env.db)
    c = await child_data.collect(env.db, s.child)
    assert set(child_data.EXPORT_TABLES) <= set(c.rows)


# --- export --------------------------------------------------------------------

@pytest.mark.asyncio
async def test_export_has_every_table_media_links_and_no_secrets(env):
    s = await seed(env.db)
    data, counts = await child_data.build_export(env.db, s.child)
    zf = zipfile.ZipFile(io.BytesIO(data))
    names = set(zf.namelist())
    for table in child_data.EXPORT_TABLES:
        assert f"tables/{table}.json" in names, table
    # Everything seeded shows up.
    for table in ("circle_messages", "parent_child_messages", "kidcoms_messages", "chat_safety_events",
                  "circle_call_sessions", "call_monitor_events", "supervision_events", "recordings",
                  "kidspace_usage", "chores", "reward_redemptions", "wallets", "child_wallet_contributions"):
        assert counts[table] >= 1, table
    # Only this child's messages, not the sibling's.
    msgs = json.loads(zf.read("tables/circle_messages.json"))
    assert [m["content"] for m in msgs] == ["hi grandma"]
    blob = zf.read("tables/child_users.json") + zf.read("tables/circle_call_sessions.json")
    assert b"SECRET-HASH" not in blob and b"SECRET-TOKEN" not in blob and b"ABC123" not in blob
    media = json.loads(zf.read("media.json"))
    paths = {m["path"] for m in media}
    assert s.rec.s3_key in paths and s.call.recording_storage_path in paths
    assert all("e=86400" in m["url"] for m in media)  # links valid 24h
    manifest = json.loads(zf.read("manifest.json"))
    assert manifest["retention"]["kidspace_usage"] == "90 days"


@pytest.mark.asyncio
async def test_export_endpoint_parents_only(env):
    from app.api.v1.endpoints import child_data as ep

    s = await seed(env.db)
    resp = await ep.export_child_data(s.child.id, background=SimpleNamespace(add_task=lambda *a: None),
                                      db=env.db, current_user=s.b)
    assert resp.media_type == "application/zip"
    stranger = make_user("x")
    with pytest.raises(HTTPException) as exc:
        await ep.export_child_data(s.child.id, background=None, db=env.db, current_user=stranger)
    assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_large_export_runs_in_background(env, monkeypatch):
    from app.api.v1.endpoints import child_data as ep

    s = await seed(env.db)
    monkeypatch.setattr(child_data, "EXPORT_SYNC_ROW_LIMIT", 3)
    queued = []
    resp = await ep.export_child_data(s.child.id, background=SimpleNamespace(add_task=lambda *a: queued.append(a)),
                                      db=env.db, current_user=s.a)
    assert resp.status_code == 202 and queued[0][1:] == (s.child.id, s.a.id)


# --- deletion ------------------------------------------------------------------

async def _count(db, model, **where):
    q = select(func.count()).select_from(model)
    for k, v in where.items():
        q = q.where(getattr(model, k) == v)
    return (await db.execute(q)).scalar()


@pytest.mark.asyncio
async def test_delete_removes_rows_and_files_and_keeps_parent_records(env):
    s = await seed(env.db)
    report = await child_data.delete_child_data(env.db, s.child, scope="all", requested_by=s.a.id)

    for model in (ChildUser, ParentChildMessage, ChatSafetyEvent, KidComsSession,
                  KidComsMessage, KidComsSessionInvite, KidComsCommunicationLog, Recording, Transcription,
                  TranscriptionChunk, RecordingAccessLog, SupervisedSession, SupervisionEvent,
                  CircleCallRoom, CircleCallSession, CircleCallTranscriptChunk, CircleCallFlag,
                  VideoFrameAnalysis, CallViolationTracker, CallMonitorSession, CallMonitorEvent,
                  KidSpaceUsage, Chore, RewardRedemption, ChildPhoto, CirclePermission, CircleMessageUpload):
        assert await _count(env.db, model) == 0, model.__tablename__
    assert await _count(env.db, CircleMessage, child_id=s.child.id) == 0
    # The sibling's chat is untouched.
    assert await _count(env.db, CircleMessage, child_id=s.sibling.id) == 1
    # Files: recordings, attachments, chore photo, frames, photos, profile photo.
    deleted = {p for _, p in env.storage.deleted}
    for path in (s.rec.s3_key, s.call.recording_storage_path, "circle-messages/child/x/pic.png",
                 f"{s.fam.id}/c/1.jpg", "frames/1.jpg", f"{s.fam.id}/p1.jpg", f"{s.fam.id}/maya.jpg"):
        assert path in deleted, path
    assert set(env.daily.deleted_recordings) == {"d-rec-1", "d-circle-1"}
    assert env.daily.deleted_rooms == ["cg-circle-1"]

    await env.db.refresh(s.child)
    assert s.child.first_name == "Deleted" and s.child.allergies is None and s.child.photo_url is None
    assert s.child.date_of_birth == date(2017, 1, 1) and not s.child.is_active
    await env.db.refresh(s.contact)
    assert s.contact.is_active is False  # never widened to the sibling
    gift = (await env.db.execute(select(ChildWalletContribution))).scalar_one()
    assert gift.message is None and gift.amount == Decimal("5")  # money record kept
    assert await _count(env.db, WalletTransaction) == 1
    assert await _count(env.db, CubbieItem) == 1  # parents' handoff record
    assert report["deleted"]["circle_messages"] == 1 and report["files"]["failed"] == 0


@pytest.mark.asyncio
async def test_delete_respects_legal_hold(env):
    s = await seed(env.db)
    msg = (await env.db.execute(select(CircleMessage).where(CircleMessage.child_id == s.child.id))).scalar_one()
    msg.legal_hold = True
    s.call.legal_hold = True
    await env.db.commit()
    report = await child_data.delete_child_data(env.db, s.child, scope="all")
    assert await _count(env.db, CircleMessage, child_id=s.child.id) == 1
    assert await _count(env.db, CircleCallSession) == 1
    assert await _count(env.db, CircleCallFlag) == 1 and await _count(env.db, CallMonitorSession) == 1
    assert await _count(env.db, CircleCallRoom) == 1
    assert await _count(env.db, CircleMessageUpload) == 1  # the held message's picture
    assert report["held"]["circle_messages"] == 1 and report["held"]["circle_call_sessions"] == 1
    assert s.call.recording_storage_path not in {p for _, p in env.storage.deleted}


@pytest.mark.asyncio
async def test_deletion_endpoint_needs_token_and_typed_name(env):
    from app.api.v1.endpoints import child_data as ep

    s = await seed(env.db)
    step1 = await ep.child_deletion_token(s.child.id, ep.DeletionTokenIn(), db=env.db, current_user=s.a)
    assert step1["preview"]["dry_run"] is True and step1["preview"]["deleted"]["circle_messages"] == 1
    assert await _count(env.db, CircleMessage, child_id=s.child.id) == 1  # preview changed nothing

    with pytest.raises(HTTPException) as exc:
        await ep.delete_child_data(s.child.id, ep.DeleteChildDataIn(
            confirmation_token=step1["token"], confirm_name="Mia"), db=env.db, current_user=s.a)
    assert exc.value.status_code == 400
    with pytest.raises(HTTPException) as exc:  # a token is bound to the parent who asked
        await ep.delete_child_data(s.child.id, ep.DeleteChildDataIn(
            confirmation_token=step1["token"], confirm_name="maya"), db=env.db, current_user=s.b)
    assert exc.value.status_code == 400

    out = await ep.delete_child_data(s.child.id, ep.DeleteChildDataIn(
        confirmation_token=step1["token"], confirm_name=" maya "), db=env.db, current_user=s.a)
    assert out["deleted"]["circle_messages"] == 1
    assert env.notes and env.notes[0]["user_id"] == s.b.id  # the other parent is told


def test_deletion_token_expires():
    t = child_data.make_deletion_token("c", "u", "k", now=1000)
    assert child_data.check_deletion_token(t, "c", "u", "k", now=1001)
    assert not child_data.check_deletion_token(t, "c", "u", "k", now=1000 + child_data.TOKEN_SECONDS + 1)
    assert not child_data.check_deletion_token(t, "other", "u", "k", now=1001)
    assert not child_data.check_deletion_token("junk", "c", "u", "k")


@pytest.mark.asyncio
async def test_old_kidcoms_route_uses_the_new_service_kidspace_scope(env):
    from app.api.v1.endpoints import kidcoms as kc
    from app.core.config import settings

    s = await seed(env.db)
    token = child_data.make_deletion_token(s.child.id, s.a.id, settings.SECRET_KEY)
    out = await kc.delete_child_kidspace_data(
        s.child.id, kc.ChildDataDeleteBody(confirmation_token=token), current_user=s.a, db=env.db)
    assert out["sessions_deleted"] == 1
    assert await _count(env.db, CircleMessage, child_id=s.child.id) == 0
    assert await _count(env.db, ChildUser) == 0
    await env.db.refresh(s.child)
    assert s.child.first_name == "Maya"  # profile kept in KidSpace scope
    assert await _count(env.db, ChildPhoto) == 1
    with pytest.raises(HTTPException):
        await kc.delete_child_kidspace_data(
            s.child.id, kc.ChildDataDeleteBody(confirmation_token="bad"), current_user=s.a, db=env.db)


# --- retention -----------------------------------------------------------------

@pytest.mark.asyncio
async def test_retention_purges_by_age_and_respects_legal_hold(env):
    s = await seed(env.db)
    db = env.db
    old_msg = CircleMessage(id=new_id(), family_file_id=s.fam.id, child_id=s.sibling.id, sender_id=s.sibling.id,
                            sender_type="child", sender_name="Leo", recipient_id="old-contact",
                            recipient_type="circle_contact", content="old", sent_at=OLD)
    held_msg = CircleMessage(id=new_id(), family_file_id=s.fam.id, child_id=s.sibling.id, sender_id="held-contact",
                             sender_type="circle_contact", sender_name="X", recipient_id=s.sibling.id,
                             recipient_type="child", content="held", sent_at=OLD, legal_hold=True)
    old_event = ChatSafetyEvent(id=new_id(), family_file_id=s.fam.id, child_id=s.child.id, channel="circle",
                                sender_type="child", sender_id="x", sender_name="x", severity="mild",
                                action_taken="warned", created_at=NOW - timedelta(days=800))
    old_usage = KidSpaceUsage(id=new_id(), child_id=s.child.id, usage_date=(NOW - timedelta(days=91)).date())
    old_chore = Chore(id=new_id(), family_file_id=s.fam.id, child_id=s.child.id, assigned_by=s.a.id, title="Old",
                      completion_photo_bucket="chore-proofs", completion_photo_key="old.jpg",
                      completed_at=NOW - timedelta(days=31))
    # Recordings: an unflagged 31-day-old one goes; a flagged one stays a year; a held one stays.
    # (s.ks is a supervised visit, which has its own schedule, so these use a plain call.)
    ks2 = KidComsSession(id=new_id(), family_file_id=s.fam.id, child_id=s.child.id,
                         initiated_by_id=s.child.id, initiated_by_type="child", daily_room_name="kc-2")
    plain_rec = Recording(id=new_id(), family_file_id=s.fam.id, kidcoms_session_id=ks2.id, recording_type="kidcoms",
                          daily_room_name="kc-2", s3_bucket="call_recordings", s3_key="plain.mp4",
                          status="completed", created_at=NOW - timedelta(days=31))
    held_rec = Recording(id=new_id(), family_file_id=s.fam.id, kidcoms_session_id=ks2.id, recording_type="kidcoms",
                         daily_room_name="kc-2", s3_bucket="call_recordings", s3_key="held.mp4",
                         status="completed", created_at=NOW - timedelta(days=500), is_protected=True)
    s.rec.created_at = NOW - timedelta(days=31)  # flagged: kept
    s.call.ended_at = NOW - timedelta(days=400)   # flagged circle recording past 12 months
    s.child_user.device_setup_expires_at = NOW - timedelta(hours=1)
    db.add_all([ks2, old_msg, held_msg, old_event, old_usage, old_chore, plain_rec, held_rec])
    await db.commit()
    old_msg_id, held_msg_id, old_event_id = old_msg.id, held_msg.id, old_event.id
    rec_key, call_path, child_id = s.rec.s3_key, s.call.recording_storage_path, s.child.id

    dry = await retention.run_all(db, dry_run=True, now=NOW)
    assert {r["name"]: r["rows"] for r in dry}["chat_messages"] == 1
    assert env.storage.deleted == [] and env.daily.deleted_recordings == []
    assert await _count(db, CircleMessage, id=old_msg_id) == 1  # dry run changed nothing

    results = {r["name"]: r for r in await retention.run_all(db, now=NOW)}
    assert results["chat_messages"]["rows"] == 1 and results["chat_messages"]["held"] == 1
    assert await _count(db, CircleMessage, id=old_msg_id) == 0
    assert await _count(db, CircleMessage, id=held_msg_id) == 1
    assert await _count(db, CircleMessage, child_id=child_id) == 1  # recent chat kept
    assert await _count(db, ChatSafetyEvent, id=old_event_id) == 0
    assert await _count(db, ChatSafetyEvent, child_id=child_id) == 1
    assert await _count(db, KidSpaceUsage) == 1
    await db.refresh(old_chore)
    assert old_chore.completion_photo_key is None
    deleted = {p for _, p in env.storage.deleted}
    assert {"old.jpg", "plain.mp4", call_path} <= deleted
    assert "held.mp4" not in deleted and rec_key not in deleted
    await db.refresh(plain_rec)
    await db.refresh(held_rec)
    assert plain_rec.status == "deleted" and held_rec.status == "completed"
    await db.refresh(s.call)
    assert s.call.recording_storage_path is None and "d-circle-1" in env.daily.deleted_recordings
    await db.refresh(s.child_user)
    assert s.child_user.device_setup_code is None
    assert results["video_frame_evidence"]["rows"] == 1 and "frames/1.jpg" in deleted
    assert all(not r["errors"] for r in results.values()), results


@pytest.mark.asyncio
async def test_retention_removes_year_old_monitor_records_unless_held(env):
    s = await seed(env.db)
    mon = (await env.db.execute(select(CallMonitorSession))).scalar_one()
    mon.started_at = OLD
    s.call.legal_hold = True
    await env.db.commit()
    await retention.run_all(env.db, now=NOW)
    assert await _count(env.db, CallMonitorSession) == 1  # its call is on hold
    s.call.legal_hold = False
    await env.db.commit()
    await retention.run_all(env.db, now=NOW)
    assert await _count(env.db, CallMonitorSession) == 0 and await _count(env.db, CallMonitorEvent) == 0


@pytest.mark.asyncio
async def test_retention_clears_daily_leftovers_and_old_export_files(env):
    await seed(env.db)
    epoch = lambda dt: calendar.timegm(dt.utctimetuple())  # noqa: E731 - naive UTC
    env.daily.recordings = [{"id": "stray", "start_ts": epoch(NOW - timedelta(days=3))},
                            {"id": "fresh", "start_ts": epoch(NOW)}]
    stamp = epoch(NOW - timedelta(hours=25))
    env.storage.listing = [{"name": f"{stamp}-abc.zip"}, {"name": f"{epoch(NOW)}-new.zip"}]
    await retention.run_all(env.db, now=NOW)
    assert "stray" in env.daily.deleted_recordings and "fresh" not in env.daily.deleted_recordings
    assert ("reports", f"child-exports/{stamp}-abc.zip") in env.storage.deleted
    assert not any("new.zip" in p for _, p in env.storage.deleted)


# --- recordings: copy then delete at Daily -------------------------------------

@pytest.mark.asyncio
async def test_circle_recording_is_deleted_at_daily_after_copy(env, monkeypatch):
    import httpx

    from app.services.recording import copy_circle_recording

    s = await seed(env.db)
    s.call.recording_storage_path = None

    class Resp:
        content = b"mp4-bytes"

        def raise_for_status(self):
            return None

    class Client:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            assert url == "https://daily/d-circle-1.mp4"
            return Resp()

    monkeypatch.setattr(httpx, "AsyncClient", Client)
    assert await copy_circle_recording(env.db, s.call) is True
    assert env.storage.uploaded[0][2] == b"mp4-bytes"
    assert s.call.recording_storage_path.endswith("/recording.mp4")
    assert env.daily.deleted_recordings == ["d-circle-1"]


@pytest.mark.asyncio
async def test_webhook_copy_deletes_the_daily_recording(env, monkeypatch):
    import httpx

    from app.api.v1.endpoints import recording_webhooks as wh

    s = await seed(env.db)
    rec = Recording(id=new_id(), family_file_id=s.fam.id, kidcoms_session_id=s.ks.id, recording_type="kidcoms",
                    daily_room_name="kc-1", daily_recording_id="d-new", status="processing", safety_flagged=True)
    env.db.add(rec)
    await env.db.commit()

    class Resp:
        content = b"vid"

        def raise_for_status(self):
            return None

    class Client:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url):
            return Resp()

    async def fake_upload(**kw):
        return {"path": "p", "file_hash": "abc"}

    monkeypatch.setattr(httpx, "AsyncClient", Client)
    monkeypatch.setattr(wh.recording_service, "upload_recording", fake_upload)
    monkeypatch.setattr(wh, "daily_service", env.daily)

    class Ctx:
        async def __aenter__(self):
            return env.db

        async def __aexit__(self, *a):
            return False

    import app.core.database as cdb
    monkeypatch.setattr(cdb, "AsyncSessionLocal", lambda: Ctx())
    await wh.download_and_store_recording({"recording_id": "d-new", "download_link": "https://d/x", "room_name": "kc-1"})
    await env.db.refresh(rec)
    assert rec.status == "completed" and env.daily.deleted_recordings == ["d-new"]
    # A safety-flagged child recording is kept 12 months, not 7 years.
    assert (rec.retain_until - datetime.utcnow()).days in range(363, 366)


# --- account deletion finalisation ---------------------------------------------

@pytest.mark.asyncio
async def test_finalised_parent_with_remaining_coparent_keeps_children(env):
    s = await seed(env.db)
    s.a.deleted_at = NOW - timedelta(days=1)  # requested 31 days ago
    await env.db.commit()
    results = {r["name"]: r for r in await retention.run_all(env.db, now=NOW)}
    assert results["account_deletions"]["rows"] == 1
    await env.db.refresh(s.a)
    assert s.a.is_deleted and s.a.email.startswith("deleted_")
    await env.db.refresh(s.child)
    assert s.child.first_name == "Maya"
    assert await _count(env.db, CircleMessage, child_id=s.child.id) == 1


@pytest.mark.asyncio
async def test_finalised_last_parent_deletes_child_data(env):
    s = await seed(env.db, with_parent_b=False)
    s.a.deleted_at = NOW - timedelta(days=1)
    await env.db.commit()
    await retention.run_all(env.db, now=NOW)
    await env.db.refresh(s.child)
    assert s.child.first_name == "Deleted"
    assert await _count(env.db, CircleMessage, child_id=s.child.id) == 0
    assert await _count(env.db, ChildUser) == 0


@pytest.mark.asyncio
async def test_pending_deletion_is_not_finalised_early(env):
    s = await seed(env.db)
    s.a.deleted_at = NOW + timedelta(days=5)
    await env.db.commit()
    await retention.run_all(env.db, now=NOW)
    await env.db.refresh(s.a)
    assert not s.a.is_deleted


# --- parental consent records: exported, kept (minimised) on deletion ---------

async def _seed_consent(db, s):
    from app.models.parental_consent import ParentalConsent

    row = ParentalConsent(
        id=new_id(), child_id=s.child.id, family_file_id=s.fam.id, status="active",
        method="card_transaction", notice_version="2026-12-04.1", notice_text="notice",
        granted_by=s.a.id, granted_at=datetime.utcnow(), ip_address="203.0.113.9",
        user_agent="Mozilla/5.0", stripe_payment_intent_id="pi_vpc", amount_cents=50,
        refund_status="succeeded",
    )
    db.add(row)
    await db.commit()
    return row


@pytest.mark.asyncio
async def test_export_includes_consent_history_without_parent_network_details(env):
    s = await seed(env.db)
    await _seed_consent(env.db, s)
    data, counts = await child_data.build_export(env.db, s.child)
    zf = zipfile.ZipFile(io.BytesIO(data))
    rows = json.loads(zf.read("tables/parental_consents.json"))
    assert counts["parental_consents"] == 1
    assert rows[0]["method"] == "card_transaction" and rows[0]["notice_version"] == "2026-12-04.1"
    assert "ip_address" not in rows[0] and "user_agent" not in rows[0]


@pytest.mark.asyncio
async def test_delete_keeps_minimal_consent_record_as_proof(env):
    from app.models.parental_consent import ParentalConsent

    s = await seed(env.db)
    row = await _seed_consent(env.db, s)
    report = await child_data.delete_child_data(env.db, s.child, scope="all", requested_by=s.a.id)
    kept = (await env.db.execute(select(ParentalConsent).where(ParentalConsent.id == row.id))).scalar_one()
    # Proof kept: who, how, which notice, when.
    assert kept.child_id == s.child.id and kept.method == "card_transaction"
    assert kept.notice_version == "2026-12-04.1" and kept.granted_at is not None
    # Consent ends with the data, and the parent's network details are gone.
    assert kept.status == "withdrawn" and kept.withdrawn_at is not None
    assert kept.withdrawal_reason == "child data deleted"
    assert kept.ip_address is None and kept.user_agent is None
    assert report["retained"]["parental_consents"] == 1
    # The child the record points at is the anonymised stub.
    await env.db.refresh(s.child)
    assert s.child.first_name == "Deleted"
