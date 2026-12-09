"""Retention: supervised visits (90 days / 2 years), audit logs and the
court-evidence event log (7 years, chain trimmed as a whole prefix).

Storage (Supabase) and Daily are mocked; the database is in-memory SQLite.
"""

import hashlib
import json
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
import pytest_asyncio
from sqlalchemy import func, select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.audit import AuditLog, EventLog
from app.models.call_monitor import CallMonitorEvent, CallMonitorSession
from app.models.case import Case
from app.models.kidcoms import KidComsSession
from app.models.recording import Recording, Transcription
from app.models.supervision import SupervisedSession, SupervisionEvent, SupervisionProfile
from app.services import retention

NOW = datetime(2026, 12, 4, 12, 0, 0)


class FakeStorage:
    def __init__(self):
        self.deleted = []

    async def delete_files(self, bucket, paths):
        self.deleted += [(bucket, p) for p in paths]
        return True

    async def list_files(self, bucket, folder="", limit=100, offset=0):
        return []


class FakeDaily:
    def __init__(self):
        self.deleted_recordings = []

    async def delete_recording(self, rid):
        self.deleted_recordings.append(rid)
        return True

    async def list_recordings(self, limit=100, starting_after=None):
        return []


@pytest_asyncio.fixture
async def env(monkeypatch):
    import app.services.daily_video as dv
    import app.services.storage as st

    storage, daily = FakeStorage(), FakeDaily()
    monkeypatch.setattr(st, "storage_service", storage)
    monkeypatch.setattr(dv, "daily_service", daily)
    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    prof = SupervisionProfile(id=new_id(), family_file_id=fam.id, supervised_parent_id=b.id,
                              created_by=a.id, status="active")
    db.add_all([a, b, fam, prof])
    await db.commit()
    yield SimpleNamespace(db=db, storage=storage, daily=daily, fam=fam, prof=prof, a=a, b=b)
    await db.close()
    await engine.dispose()


async def _count(db, model, **where):
    q = select(func.count()).select_from(model)
    for k, v in where.items():
        q = q.where(getattr(model, k) == v)
    return (await db.execute(q)).scalar()


async def _visit(env, days_ago, *, strikes=0, hold=False, rec_flagged=False, rec_hold_was_set=False):
    """A supervised visit `days_ago` days old, with transcript, recording and monitor."""
    at = NOW - timedelta(days=days_ago)
    ks = KidComsSession(id=new_id(), family_file_id=env.fam.id, child_id=new_id(),
                        initiated_by_id=env.a.id, initiated_by_type="parent", daily_room_name=f"kc-{new_id()[:6]}")
    sup = SupervisedSession(id=new_id(), profile_id=env.prof.id, family_file_id=env.fam.id,
                            kidcoms_session_id=ks.id, supervised_parent_id=env.b.id,
                            started_at=at, ended_at=at + timedelta(minutes=30), status="ended",
                            strikes=strikes, legal_hold=hold)
    rec = Recording(id=new_id(), family_file_id=env.fam.id, kidcoms_session_id=ks.id, recording_type="kidcoms",
                    daily_room_name=ks.daily_room_name, daily_recording_id=f"d-{sup.id}",
                    s3_bucket="call_recordings", s3_key=f"visit-{sup.id}.mp4", status="completed",
                    created_at=at, ended_at=at + timedelta(minutes=30), safety_flagged=rec_flagged,
                    legal_hold_set_at=(at + timedelta(days=1)) if rec_hold_was_set else None)
    tr = Transcription(id=new_id(), recording_id=rec.id, s3_bucket="call_recordings", s3_key=f"visit-{sup.id}.txt")
    mon = CallMonitorSession(id=new_id(), family_file_id=env.fam.id, policy="parent_child",
                             kidcoms_session_id=ks.id, monitored_party_type="parent",
                             monitored_party_id=env.b.id, daily_user_id="u", started_at=at,
                             ended_at=at + timedelta(minutes=30))
    rows = [ks, sup, rec, tr, mon,
            SupervisionEvent(id=new_id(), session_id=sup.id, seq=1, at=at, kind="transcript",
                             text="hello", prev_hash="0" * 64, hash="a" * 64),
            CallMonitorEvent(id=new_id(), session_id=mon.id, seq=1, kind="transcript", text="hi",
                             prev_hash="0" * 64, hash="b" * 64)]
    if strikes:
        rows.append(SupervisionEvent(id=new_id(), session_id=sup.id, seq=2, at=at, kind="flag",
                                     text="x", prev_hash="a" * 64, hash="c" * 64))
    env.db.add_all(rows)
    await env.db.commit()
    return SimpleNamespace(sup_id=sup.id, rec=rec, mon_id=mon.id, tr_id=tr.id)


async def _gone(env, v):
    await env.db.refresh(v.rec)
    return (await _count(env.db, SupervisedSession, id=v.sup_id) == 0
            and await _count(env.db, SupervisionEvent, session_id=v.sup_id) == 0
            and await _count(env.db, CallMonitorSession, id=v.mon_id) == 0
            and await _count(env.db, CallMonitorEvent, session_id=v.mon_id) == 0
            and await _count(env.db, Transcription, id=v.tr_id) == 0
            and v.rec.status == "deleted" and v.rec.s3_key is None)


async def _run(env):
    return {r["name"]: r for r in await retention.run_all(env.db, now=NOW)}


# --- supervised visits --------------------------------------------------------

@pytest.mark.asyncio
async def test_unflagged_visit_is_deleted_after_90_days(env):
    old = await _visit(env, 91)
    recent = await _visit(env, 89)
    old_key, old_daily = old.rec.s3_key, old.rec.daily_recording_id

    dry = {r["name"]: r for r in await retention.run_all(env.db, dry_run=True, now=NOW)}
    assert dry["supervised_visits"]["rows"] == 1
    assert env.storage.deleted == [] and await _count(env.db, SupervisedSession) == 2

    res = await _run(env)
    assert res["supervised_visits"]["rows"] == 1 and not res["supervised_visits"]["errors"]
    assert await _gone(env, old)
    assert ("call_recordings", old_key) in env.storage.deleted
    assert ("call_recordings", f"visit-{old.sup_id}.txt") in env.storage.deleted
    assert old_daily in env.daily.deleted_recordings
    assert not await _gone(env, recent)
    # The generic 30-day call-recording rule leaves visit recordings alone.
    assert recent.rec.status == "completed"


@pytest.mark.asyncio
@pytest.mark.parametrize("kind", ["strike", "recording_flag", "hold_was_set"])
async def test_flagged_or_once_held_visit_is_kept_two_years(env, kind):
    kw = {"strike": {"strikes": 1}, "recording_flag": {"rec_flagged": True},
          "hold_was_set": {"rec_hold_was_set": True}}[kind]
    kept = await _visit(env, 729, **kw)
    expired = await _visit(env, 731, **kw)
    await _run(env)
    assert not await _gone(env, kept)
    assert await _gone(env, expired)


@pytest.mark.asyncio
async def test_visit_under_legal_hold_is_kept_until_released(env):
    v = await _visit(env, 900, hold=True)
    res = await _run(env)
    assert res["supervised_visits"]["held"] == 1
    assert not await _gone(env, v)

    sup = (await env.db.execute(select(SupervisedSession).where(SupervisedSession.id == v.sup_id))).scalar_one()
    sup.legal_hold = False
    await env.db.commit()
    await _run(env)
    assert await _gone(env, v)


@pytest.mark.asyncio
async def test_protected_recording_holds_the_whole_visit(env):
    v = await _visit(env, 900)
    v.rec.is_protected = True
    await env.db.commit()
    await _run(env)
    assert not await _gone(env, v)
    assert await _count(env.db, SupervisionEvent, session_id=v.sup_id) == 1


# --- audit logs ---------------------------------------------------------------

def _audit(created, case_id=None, action="user.login"):
    return AuditLog(id=new_id(), action=action, resource_type="user", method="POST", status="success",
                    case_id=case_id, created_at=created)


@pytest.mark.asyncio
async def test_audit_logs_kept_seven_years_and_held_cases_kept(env):
    seven = retention.years_before(NOW, 7)
    old, young = _audit(seven - timedelta(days=1)), _audit(seven + timedelta(days=1))
    held = _audit(seven - timedelta(days=400), case_id=env.fam.id)
    sup = SupervisedSession(id=new_id(), profile_id=env.prof.id, family_file_id=env.fam.id,
                            kidcoms_session_id=new_id(), supervised_parent_id=env.b.id,
                            started_at=NOW, legal_hold=True)
    env.db.add_all([old, young, held, sup])
    await env.db.commit()
    ids = old.id, young.id, held.id

    res = await _run(env)
    assert res["audit_logs"]["rows"] == 1 and res["audit_logs"]["held"] == 1
    assert await _count(env.db, AuditLog, id=ids[0]) == 0
    assert await _count(env.db, AuditLog, id=ids[1]) == 1
    assert await _count(env.db, AuditLog, id=ids[2]) == 1


def test_years_before_handles_leap_day():
    assert retention.years_before(datetime(2028, 2, 29, 9), 7) == datetime(2021, 2, 28, 9)


# --- court-evidence event log -------------------------------------------------

def _chain(case_id, stamps):
    """Hash-chained EventLog rows like circle.py writes them."""
    rows, prev = [], None
    for i, at in enumerate(stamps, start=1):
        data = {"n": i, "case": case_id}
        h = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
        rows.append(EventLog(id=new_id(), event_type="message.sent", case_id=case_id, event_data=data,
                             content_hash=h, previous_hash=prev, sequence_number=i, source="api",
                             category="communication", created_at=at, event_timestamp=at))
        prev = h
    return rows


def _verifies(events):
    """The same adjacent-pair check the export and report verifiers use."""
    return all(events[i].previous_hash == events[i - 1].content_hash for i in range(1, len(events)))


@pytest.mark.asyncio
async def test_event_log_deletes_oldest_prefix_and_writes_anchor(env):
    seven = retention.years_before(NOW, 7)
    old = seven - timedelta(days=30)
    case = Case(id=new_id(), case_name="A v. B", state="CA", family_file_id=new_id())
    # 1-3 expired, 4 recent, 5 expired-looking (clock skew): 5 must stay with 4.
    chain = _chain(case.id, [old, old + timedelta(hours=1), old + timedelta(hours=2),
                             seven + timedelta(days=10), old])
    env.db.add_all([case] + chain)
    await env.db.commit()
    hashes = [e.content_hash for e in chain]
    case_id = case.id  # the dry run rolls back, which expires loaded objects

    dry = {r["name"]: r for r in await retention.run_all(env.db, dry_run=True, now=NOW)}
    assert dry["event_logs"]["rows"] == 3 and await _count(env.db, EventLog) == 5

    res = await _run(env)
    assert res["event_logs"]["rows"] == 3 and res["event_logs"]["held"] == 1
    left = (await env.db.execute(select(EventLog).where(EventLog.case_id == case_id)
                                 .order_by(EventLog.sequence_number))).scalars().all()
    assert [e.sequence_number for e in left] == [4, 5]
    assert _verifies(left)

    anchor = (await env.db.execute(select(AuditLog).where(
        AuditLog.action == retention.EVENT_LOG_PURGE_ACTION))).scalar_one()
    meta = anchor.extra_metadata
    assert anchor.case_id == case_id
    assert meta["deleted_count"] == 3 and meta["last_deleted_sequence"] == 3
    assert meta["anchor_hash"] == hashes[2] == left[0].previous_hash
    assert meta["first_retained_sequence"] == 4

    # Years later the anchor outlives the audit-log period while the chain lives on.
    later = NOW + timedelta(days=365 * 8)
    assert anchor.created_at == NOW  # stamped with the run's clock
    anchor_id = anchor.id
    env.db.add(EventLog(id=new_id(), event_type="message.sent", case_id=case_id, event_data={"n": 6},
                        content_hash="f" * 64, previous_hash=left[-1].content_hash, sequence_number=6,
                        source="api", category="communication", created_at=later - timedelta(days=1)))
    await env.db.commit()
    await retention.run_all(env.db, now=later)
    assert await _count(env.db, AuditLog, id=anchor_id) == 1
    assert await _count(env.db, EventLog, case_id=case_id) == 1  # 4 and 5 trimmed, 6 kept


@pytest.mark.asyncio
async def test_event_log_on_held_case_is_kept(env):
    seven = retention.years_before(NOW, 7)
    case = Case(id=new_id(), case_name="A v. B", state="CA", family_file_id=env.fam.id)
    chain = _chain(case.id, [seven - timedelta(days=5)] * 2)
    ks = KidComsSession(id=new_id(), family_file_id=env.fam.id, child_id=new_id(), initiated_by_id=env.a.id,
                        initiated_by_type="parent", daily_room_name="kc-held", legal_hold=True)
    env.db.add_all([case, ks] + chain)
    await env.db.commit()
    res = await _run(env)
    assert res["event_logs"]["rows"] == 0 and res["event_logs"]["held"] == 2
    assert await _count(env.db, EventLog, case_id=case.id) == 2
