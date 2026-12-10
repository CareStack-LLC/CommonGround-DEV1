"""'Show on KidSpace calendar' controls whether a tagged child sees an event.

The event form sent sync_to_kidspace but the API dropped it, so every event
tagging a child showed on their KidSpace calendar regardless of the toggle.
"""

from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from tests.security._fixtures import make_family, make_session, make_user, new_id


@pytest.mark.asyncio
async def test_child_sees_only_events_shown_on_kidspace():
    from app.api.v1.endpoints.events import _with_kidspace_flag, get_child_upcoming_events
    from app.models.child import Child
    from app.models.schedule import ScheduleEvent

    engine, db = await make_session()
    try:
        a, b = make_user("A"), make_user("B")
        db.add_all([a, b])
        fam = make_family(a, b)
        db.add(fam)
        kid = Child(id=new_id(), family_file_id=fam.id, first_name="Maya", last_name="T",
                    date_of_birth=datetime(2016, 1, 1).date(), status="active")
        sib = Child(id=new_id(), family_file_id=fam.id, first_name="Leo", last_name="T",
                    date_of_birth=datetime(2018, 1, 1).date(), status="active")
        db.add_all([kid, sib])
        start = datetime.utcnow() + timedelta(days=1)

        def ev(title, child_ids, data):
            return ScheduleEvent(id=new_id(), family_file_id=fam.id, created_by=a.id, custodial_parent_id=a.id, event_type="event",
                                 title=title, start_time=start, end_time=start + timedelta(hours=1),
                                 child_ids=child_ids, visibility="co_parent", status="scheduled",
                                 category_data=data)

        db.add_all([
            ev("Dentist (hidden)", [kid.id], _with_kidspace_flag(None, False)),
            ev("Soccer (shown)", [kid.id], _with_kidspace_flag({"team": "Owls"}, True)),
            ev("Old event (no flag)", [kid.id], None),
            ev("Sibling only", [sib.id], _with_kidspace_flag(None, True)),
            ev("Made by the child", [], {"created_by_child_id": kid.id, "show_in_kidspace": False}),
        ])
        await db.commit()

        me = SimpleNamespace(child_id=kid.id, family_file_id=fam.id)
        titles = {e["title"] for e in await get_child_upcoming_events(limit=20, current_child=me, db=db)}
        assert titles == {"Soccer (shown)", "Old event (no flag)", "Made by the child"}
    finally:
        await db.close()
        await engine.dispose()


def test_toggle_is_folded_into_category_data():
    from app.api.v1.endpoints.events import _with_kidspace_flag
    from app.schemas.schedule import ScheduleEventCreate, ScheduleEventUpdate

    assert _with_kidspace_flag({"x": 1}, None) == {"x": 1}
    assert _with_kidspace_flag(None, True) == {"show_in_kidspace": True}
    assert _with_kidspace_flag({"x": 1}, False) == {"x": 1, "show_in_kidspace": False}
    body = {"title": "t", "start_time": "2027-01-01T10:00:00Z", "end_time": "2027-01-01T11:00:00Z",
            "sync_to_kidspace": True}
    assert ScheduleEventCreate(**body).sync_to_kidspace is True
    assert ScheduleEventUpdate(sync_to_kidspace=False).sync_to_kidspace is False
