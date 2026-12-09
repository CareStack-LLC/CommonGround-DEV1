"""PAR-04: parents see what their child watched, read and who they called.

Watching/reading stretches are recorded by the playback grant endpoints for a
signed-in child only; the history is per child, readable by the child's two
parents and nobody else, kept 90 days, and part of the child's data (export
and deletion).
"""

from datetime import date, datetime, timedelta

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import select

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.api.v1.endpoints import activity_history as ah_ep
from app.api.v1.endpoints import kidspace_media as media_ep
from app.models.child import Child
from app.models.circle import CircleContact
from app.models.circle_call import CircleCallSession
from app.models.kidcoms import KidComsSession, KidSpaceActivity
from app.models.kidspace_media import KidSpaceBook, KidSpaceMovie
from app.services import child_data, retention
from app.services import kidspace_activity as svc
from app.services.kidspace_access import Viewer


@pytest_asyncio.fixture
async def fam():
    engine, db = await make_session()
    a, b, stranger = make_user("alex"), make_user("sam"), make_user("other")
    family = make_family(a, b)
    other_family = make_family(stranger, None)
    db.add_all([a, b, stranger, family, other_family])
    await db.commit()
    robin = Child(id=new_id(), family_file_id=family.id, first_name="Robin",
                  last_name="T", date_of_birth=date(2018, 5, 1))
    jo = Child(id=new_id(), family_file_id=family.id, first_name="Jo",
               last_name="T", date_of_birth=date(2016, 5, 1))
    movie = KidSpaceMovie(id=new_id(), title="Big Buck Bunny", is_approved=True)
    book = KidSpaceBook(id=new_id(), title="The Moon Book", is_approved=True)
    rosa = CircleContact(id=new_id(), family_file_id=family.id, child_id=robin.id,
                         contact_name="Grandma Rosa", added_by=a.id)
    db.add_all([robin, jo, movie, book, rosa])
    await db.commit()

    class F:
        pass

    f = F()
    f.db, f.a, f.b, f.stranger, f.family = db, a, b, stranger, family
    f.robin, f.jo, f.movie, f.book, f.rosa = robin, jo, movie, book, rosa
    yield f
    await db.close()
    await engine.dispose()


async def _rows(db):
    return (await db.execute(select(KidSpaceActivity))).scalars().all()


@pytest.mark.asyncio
async def test_renewals_extend_one_stretch_and_a_gap_starts_a_new_one(fam):
    t0 = datetime(2026, 12, 9, 18, 0)
    for minute in range(5):  # start + four renewals, a minute apart
        await svc.record(fam.db, child_id=fam.robin.id, family_file_id=fam.family.id,
                         kind="movie", title_id=fam.movie.id, now=t0 + timedelta(minutes=minute))
    rows = await _rows(fam.db)
    assert len(rows) == 1
    assert rows[0].started_at == t0 and rows[0].last_seen_at == t0 + timedelta(minutes=4)

    # An hour later the same film is a new stretch; a book is its own stretch.
    await svc.record(fam.db, child_id=fam.robin.id, family_file_id=fam.family.id,
                     kind="movie", title_id=fam.movie.id, now=t0 + timedelta(hours=1))
    await svc.record(fam.db, child_id=fam.robin.id, family_file_id=fam.family.id,
                     kind="book", title_id=fam.book.id, now=t0 + timedelta(hours=1))
    assert len(await _rows(fam.db)) == 3


@pytest.mark.asyncio
async def test_only_a_signed_in_child_is_recorded(fam):
    title = fam.movie
    await media_ep._record_child_activity(
        fam.db, Viewer(kind="parent", subject_id=fam.a.id, user=fam.a), "movie", title)
    await media_ep._record_child_activity(
        fam.db, Viewer(kind="contact", subject_id=fam.rosa.id, circle_contact_id=fam.rosa.id,
                       family_file_id=fam.family.id), "movie", title)
    assert await _rows(fam.db) == []
    await media_ep._record_child_activity(
        fam.db, Viewer(kind="child", subject_id="cu", child_id=fam.robin.id,
                       family_file_id=fam.family.id), "movie", title)
    rows = await _rows(fam.db)
    assert [(r.child_id, r.kind, r.title_id) for r in rows] == [(fam.robin.id, "movie", fam.movie.id)]


@pytest.mark.asyncio
async def test_stored_row_holds_only_ids_and_times(fam):
    cols = {c.name for c in KidSpaceActivity.__table__.columns}
    assert cols == {"id", "child_id", "family_file_id", "kind", "title_id", "started_at", "last_seen_at"}


@pytest.mark.asyncio
async def test_parents_see_each_childs_movies_books_and_calls(fam):
    now = datetime.utcnow()
    t = now - timedelta(hours=3)
    for m in range(10):  # ten minutes of the film
        await svc.record(fam.db, child_id=fam.robin.id, family_file_id=fam.family.id,
                         kind="movie", title_id=fam.movie.id, now=t + timedelta(minutes=m))
    await svc.record(fam.db, child_id=fam.robin.id, family_file_id=fam.family.id,
                     kind="book", title_id=fam.book.id, now=now - timedelta(hours=1))
    # Jo's reading must not show in Robin's history.
    await svc.record(fam.db, child_id=fam.jo.id, family_file_id=fam.family.id,
                     kind="book", title_id=fam.book.id, now=now - timedelta(hours=2))
    # Too old: 91 days ago.
    fam.db.add(KidSpaceActivity(child_id=fam.robin.id, family_file_id=fam.family.id, kind="movie",
                                title_id=fam.movie.id, started_at=now - timedelta(days=91),
                                last_seen_at=now - timedelta(days=91)))
    fam.db.add_all([
        KidComsSession(id=new_id(), family_file_id=fam.family.id, child_id=fam.robin.id,
                       session_type="video_call", status="completed", initiated_by_id=fam.robin.id,
                       initiated_by_type="child", started_at=now - timedelta(minutes=30),
                       ended_at=now - timedelta(minutes=20),
                       participants=[{"id": fam.b.id, "type": "parent"}]),
        KidComsSession(id=new_id(), family_file_id=fam.family.id, child_id=fam.robin.id,
                       circle_contact_id=fam.rosa.id, session_type="voice_call", status="completed",
                       initiated_by_id=fam.robin.id, initiated_by_type="child",
                       started_at=now - timedelta(minutes=50), duration_seconds=120, participants=[]),
        # Never connected: not shown.
        KidComsSession(id=new_id(), family_file_id=fam.family.id, child_id=fam.robin.id,
                       session_type="video_call", status="missed", initiated_by_id=fam.robin.id,
                       initiated_by_type="child", participants=[]),
        CircleCallSession(id=new_id(), family_file_id=fam.family.id, room_id=new_id(),
                          child_id=fam.robin.id, circle_contact_id=fam.rosa.id, call_type="video",
                          status="completed", initiated_by_id=fam.rosa.id,
                          initiated_by_type="circle_contact", daily_room_name="r1",
                          daily_room_url="https://x", started_at=now - timedelta(minutes=70),
                          duration_seconds=300),
    ])
    await fam.db.commit()

    for parent in (fam.a, fam.b):
        out = await ah_ep.get_child_activity(fam.robin.id, current_user=parent, db=fam.db)
        assert out.child_name == "Robin" and out.window_days == 90
        got = [(i.kind, i.title, i.duration_seconds) for i in out.items]
        assert got == [
            ("call", "Video call with sam", 600),
            ("call", "Voice call with Grandma Rosa", 120),
            ("book", "The Moon Book", 60),
            ("call", "Video call with Grandma Rosa", 300),
            ("movie", "Big Buck Bunny", 600),
        ], got

    jo = await ah_ep.get_child_activity(fam.jo.id, current_user=fam.a, db=fam.db)
    assert [(i.kind, i.title) for i in jo.items] == [("book", "The Moon Book")]


@pytest.mark.asyncio
async def test_another_family_and_unknown_children_are_refused_alike(fam):
    with pytest.raises(HTTPException) as e:
        await ah_ep.get_child_activity(fam.robin.id, current_user=fam.stranger, db=fam.db)
    assert e.value.status_code == 404
    with pytest.raises(HTTPException) as e:
        await ah_ep.get_child_activity(new_id(), current_user=fam.a, db=fam.db)
    assert e.value.status_code == 404


@pytest.mark.asyncio
async def test_kept_90_days_and_part_of_the_childs_data(fam):
    now = datetime.utcnow()
    fam.db.add_all([
        KidSpaceActivity(child_id=fam.robin.id, kind="movie", title_id=fam.movie.id,
                         started_at=now - timedelta(days=95), last_seen_at=now - timedelta(days=95)),
        KidSpaceActivity(child_id=fam.robin.id, kind="book", title_id=fam.book.id,
                         started_at=now - timedelta(days=5), last_seen_at=now - timedelta(days=5)),
    ])
    await fam.db.commit()
    assert retention.kidspace_activity in retention.POLICIES
    res = await retention.kidspace_activity(fam.db, now, dry_run=False)
    await fam.db.commit()
    assert res.rows == 1
    assert [r.kind for r in await _rows(fam.db)] == ["book"]
    assert retention.summary()["kidspace_activity"] == "90 days"

    rule = child_data.CHILD_DATA_TABLES["kidspace_activity"]
    assert rule.export and rule.action == child_data.DELETE
    assert "kidspace_activity" in child_data.DELETE_ORDER
    collected = await child_data.collect(fam.db, fam.robin)
    assert collected.count() >= 1 and collected.ids("kidspace_activity")


# ---------------------------------------------------------------------------
# PAR-03: guided setup status
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_setup_status_walks_each_child_through_the_steps_in_order(fam):
    from app.api.v1.endpoints import kidspace_setup as setup_ep
    from app.models.kidcoms import ChildUser, KidComsSettings
    from tests.security._fixtures import consent_for

    def by_child(out):
        return {c.first_name: c for c in out.children}

    out = by_child(await setup_ep.get_setup_status(fam.family.id, current_user=fam.a, db=fam.db))
    robin = out["Robin"]
    assert [s.key for s in robin.steps] == ["consent", "login", "screen_time", "contacts", "content"]
    assert [s.optional for s in robin.steps] == [False, False, False, True, True]
    assert robin.next_step == "consent" and not robin.complete

    # Consent, then a sign-in, then a screen-time limit: Robin is set up.
    fam.db.add(consent_for(fam.robin.id, fam.family.id, fam.a.id))
    await fam.db.commit()
    out = by_child(await setup_ep.get_setup_status(fam.family.id, current_user=fam.b, db=fam.db))
    assert out["Robin"].next_step == "login" and out["Jo"].next_step == "consent"

    fam.db.add(ChildUser(id=new_id(), child_id=fam.robin.id, family_file_id=fam.family.id,
                         username="robin", is_active=True))
    fam.db.add(KidComsSettings(id=new_id(), family_file_id=fam.family.id, media_daily_minutes=45,
                               circle_approval_mode="both_parents", blocked_media_ids=[]))
    await fam.db.commit()
    out = by_child(await setup_ep.get_setup_status(fam.family.id, current_user=fam.a, db=fam.db))
    robin = out["Robin"]
    assert robin.complete and robin.next_step is None
    steps = {s.key: s for s in robin.steps}
    assert steps["screen_time"].detail == "45 minutes a day"
    # Rosa is waiting for the second parent: not approved yet (optional step).
    assert steps["contacts"].done is False
    fam.rosa.approve(True)
    fam.rosa.approve(False)
    await fam.db.commit()
    out = by_child(await setup_ep.get_setup_status(fam.family.id, current_user=fam.a, db=fam.db))
    assert {s.key: s.done for s in out["Robin"].steps}["contacts"] is True
    # Rosa is Robin's contact only: Jo's step stays open.
    assert {s.key: s.done for s in out["Jo"].steps}["contacts"] is False


@pytest.mark.asyncio
async def test_setup_status_is_for_the_familys_parents_only(fam):
    from app.api.v1.endpoints import kidspace_setup as setup_ep

    with pytest.raises(HTTPException) as e:
        await setup_ep.get_setup_status(fam.family.id, current_user=fam.stranger, db=fam.db)
    assert e.value.status_code == 404
