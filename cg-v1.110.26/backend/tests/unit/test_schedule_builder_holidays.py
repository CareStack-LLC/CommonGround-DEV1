"""Holidays chosen in the agreement builder reach the v2 schedule.

Regression: with schedule_v2 on, activation skipped the legacy holiday events
and rules_from_parenting never looked at holiday_schedule, so the regular
pattern ran straight through Christmas, Thanksgiving, etc.
"""

from datetime import date, datetime, time

import pytest
import pytest_asyncio

from tests.security._fixtures import make_family, make_session, make_user, new_id

from app.models.agreement import Agreement, AgreementSection
from app.models.child import Child
from app.schemas.parenting_schedule import HolidayScheduleData
from app.services import feature_flags
from app.services.agreement_activation import AgreementActivationService
from app.services.schedule_engine import ScheduleRules, generate
from app.services.schedule_engine import sync as schedule_sync
from app.services.schedule_engine.generator import parent_on

TZ = "America/Los_Angeles"


def test_builder_holidays_map_to_rules_and_override_the_pattern():
    hol, warnings = schedule_sync.builder_holiday_rules([
        HolidayScheduleData(holiday_name="Christmas Day", arrangement="always_parent_b"),
        HolidayScheduleData(holiday_name="Thanksgiving", arrangement="parent_a_even_years",
                            start_time="6:00 PM day before", end_time="6:00 PM"),
        HolidayScheduleData(holiday_name="Diwali", arrangement="always_parent_a"),
        HolidayScheduleData(holiday_name="Child's Birthday", arrangement="split_day"),
    ])
    assert [h.name for h in hol] == ["Christmas Day", "Thanksgiving"]
    assert any("Diwali" in w for w in warnings)
    # week on/week off anchored so A has the whole Christmas week of 2026
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=date(2026, 12, 21), timezone=TZ, holidays=hol)
    sched = generate(rules, date(2026, 11, 1), date(2027, 1, 10))
    from zoneinfo import ZoneInfo

    def utc(d, t):
        return datetime.combine(d, t).replace(tzinfo=ZoneInfo(TZ)).astimezone(ZoneInfo("UTC")).replace(tzinfo=None)

    assert parent_on(sched, utc(date(2026, 12, 25), time(12))) == "B"   # holiday wins
    assert parent_on(sched, utc(date(2026, 12, 26), time(12))) == "A"   # back to the pattern
    # Thanksgiving 2026 (Nov 26, even year -> A) from 6 PM the day before
    assert parent_on(sched, utc(date(2026, 11, 25), time(19))) == "A"
    assert parent_on(sched, utc(date(2026, 11, 26), time(17))) == "A"


@pytest_asyncio.fixture
async def db():
    engine, session = await make_session()
    yield session
    await session.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_activation_stores_builder_holidays_in_rules(db):
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.timezone = TZ
    child = Child(id=new_id(), family_file_id=fam.id, first_name="K", last_name="T",
                  date_of_birth=date(2018, 1, 1), status="active")
    ag = Agreement(id=new_id(), family_file_id=fam.id, title="SCA", status="active",
                   agreement_version="v2_standard")
    sec = AgreementSection(
        id=new_id(), agreement_id=ag.id, section_number="3", section_title="Parenting Time",
        section_type="parenting_time", content="", display_order=3,
        structured_data={"schedule_pattern": "2-2-3", "transition_day": "Monday",
                         "transition_time": "6:00 PM", "primary_residence": "equal",
                         "holiday_schedule": [{"holiday_name": "Christmas Day", "arrangement": "always_parent_b"}]},
    )
    db.add_all([a, b, fam, child, ag, sec])
    await db.commit()
    await feature_flags.set_flag(db, fam.id, "schedule_v2", True, None)
    await AgreementActivationService(db).activate_agreement(agreement=ag, activated_by=a.id)
    rules = schedule_sync.load_rules(ag)
    assert rules is not None and [h.name for h in rules.holidays] == ["Christmas Day"]
    assert rules.holidays[0].assignment == "B"


@pytest.mark.parametrize("start_text,first_day", [
    ("Christmas Eve 10:00 PM", date(2027, 12, 24)),  # found by the simulation: was Dec 25 10 PM
    ("the day before at 6 PM", date(2027, 12, 24)),
    ("10:00 AM", date(2027, 12, 25)),
])
def test_holiday_that_starts_the_evening_before(start_text, first_day):
    hol, _ = schedule_sync.builder_holiday_rules([
        HolidayScheduleData(holiday_name="Christmas", arrangement="always_parent_b",
                            start_time=start_text, end_time="6:00 PM"),
    ])
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=date(2027, 12, 6), timezone=TZ, holidays=hol)
    sched = generate(rules, date(2027, 12, 20), date(2027, 12, 30))
    win = [iv for iv in sched.intervals if iv.source == "holiday:Christmas"]
    assert len(win) == 1
    from zoneinfo import ZoneInfo

    local_start = win[0].start.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(TZ))
    local_end = win[0].end.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(TZ))
    assert local_start.date() == first_day
    assert local_end.date() == date(2027, 12, 25) and local_end.hour == 18


def test_christmas_eve_itself_is_not_shifted():
    hol, _ = schedule_sync.builder_holiday_rules([
        HolidayScheduleData(holiday_name="Christmas Eve", arrangement="always_parent_a",
                            start_time="12:00 PM", end_time="10:00 PM"),
    ])
    assert hol[0].start_offset_days == 0 and hol[0].day == 24
