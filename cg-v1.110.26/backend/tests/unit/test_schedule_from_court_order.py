"""Court-order extraction -> ScheduleRules mapping."""

from datetime import date, time, timedelta

import pytest

from tests.security import _fixtures  # noqa: F401

from app.schemas.custody_order import (
    CustodyOrderExtraction,
    ExtractedHoliday,
    ExtractedVisitationSchedule,
    WeekdaySchedule,
    WeekendSchedule,
)
from app.services.schedule_engine import generate
from app.services.schedule_engine.from_court_order import rules_from_custody_order

TODAY = date(2026, 11, 30)


def _order(**kw):
    base = dict(physical_custody="petitioner", legal_custody="joint")
    base.update(kw)
    return CustodyOrderExtraction(**base)


def test_fl311_first_third_fifth_weekends_and_wednesday_dinner():
    order = _order(visitation_schedules=[ExtractedVisitationSchedule(
        parent="respondent", schedule_type="weekend",
        weekends=[WeekendSchedule(weekend_number="1st, 3rd and 5th", start_day="Friday",
                                  end_day="Sunday", start_time="6:00 PM", end_time="6:00 PM")],
        weekdays=[WeekdaySchedule(days=["Wednesday"], start_after_school=True, end_time="7:00 PM")],
    )])
    m = rules_from_custody_order(order, "America/Los_Angeles", TODAY, petitioner_is="A")
    assert m.rules is not None, m.warnings
    assert m.rules.pattern == "primary_with_visits" and m.rules.first_parent == "A"
    kinds = sorted(v.kind for v in m.rules.visits)
    assert kinds == ["month_weekends", "weekly"]
    wk = next(v for v in m.rules.visits if v.kind == "month_weekends")
    assert wk.weekends == [1, 3, 5] and wk.parent == "B" and wk.start_time == time(18)
    dinner = next(v for v in m.rules.visits if v.kind == "weekly")
    assert dinner.start_weekday == 2 and dinner.start_time == time(15) and dinner.end_time == time(19)
    sched = generate(m.rules, TODAY, TODAY + timedelta(days=60))
    assert any(iv.parent == "B" for iv in sched.intervals)


def test_petitioner_as_parent_b_flips_roles():
    order = _order(physical_custody="respondent", visitation_schedules=[ExtractedVisitationSchedule(
        parent="petitioner", schedule_type="weekend",
        weekends=[WeekendSchedule(weekend_number="alternate", start_day="Friday", end_day="Sunday")],
    )])
    m = rules_from_custody_order(order, "America/Chicago", TODAY, petitioner_is="B")
    assert m.rules.first_parent == "A"  # respondent is A when petitioner is B
    assert m.rules.visits[0].parent == "B" and m.rules.visits[0].every_other


def test_holidays_map_with_parity_and_unknowns_warn():
    order = _order(
        visitation_schedules=[ExtractedVisitationSchedule(
            parent="respondent", schedule_type="weekend",
            weekends=[WeekendSchedule(weekend_number="alternate", start_day="Friday", end_day="Sunday")])],
        holiday_schedule=[
            ExtractedHoliday(holiday_name="Thanksgiving", assigned_to="alternate",
                             odd_years_to="petitioner", even_years_to="respondent",
                             start_description="Wednesday at 3pm", duration_days=5),
            ExtractedHoliday(holiday_name="Child's Birthday", assigned_to="alternate"),
        ],
    )
    m = rules_from_custody_order(order, "America/Los_Angeles", TODAY)
    tg = m.rules.holidays[0]
    assert tg.date_kind == "nth_weekday" and tg.assignment == "A_odd_years"
    assert tg.start_time == time(15) and tg.duration_days == 5
    assert any("Birthday" in w for w in m.warnings)


def test_joint_custody_without_rotation_is_not_guessed():
    m = rules_from_custody_order(_order(physical_custody="joint"), "America/Los_Angeles", TODAY)
    assert m.rules is None
    assert "Joint physical custody" in m.warnings[0]


def test_supervised_order_is_flagged():
    from app.schemas.custody_order import ExtractedSupervisedVisitation

    order = _order(
        supervised_visitation=ExtractedSupervisedVisitation(required=True, supervised_parent="respondent"),
        visitation_schedules=[ExtractedVisitationSchedule(
            parent="respondent", schedule_type="weekday",
            weekdays=[WeekdaySchedule(days=["Saturday"], start_time="10:00 AM", end_time="12:00 PM")])],
    )
    m = rules_from_custody_order(order, "America/Los_Angeles", TODAY)
    assert any("supervised" in w.lower() for w in m.warnings)
