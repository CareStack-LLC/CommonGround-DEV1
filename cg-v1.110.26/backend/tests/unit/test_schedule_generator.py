"""Golden and property tests for the pure schedule generator.

Covers each pattern x two timezones, the US DST boundaries, holidays computed
per year (Thanksgiving, Easter, fixed dates) with odd/even alternation, summer
overrides, and the invariant that every instant has exactly one parent.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest

from tests.security import _fixtures  # noqa: F401 — test env vars

from app.services.schedule_engine import (
    HolidayRule,
    PATTERN_CYCLES,
    ScheduleRules,
    SeasonOverride,
    generate,
    parent_on,
)

TZS = ["America/Los_Angeles", "America/New_York"]
MON = date(2026, 11, 30)  # a Monday


def _local(dt_utc: datetime, tz: str) -> datetime:
    return dt_utc.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo(tz)).replace(tzinfo=None)


def _assert_tiling(sched, start: date, end: date, tz: str):
    """Intervals cover [start, end) in local time with no gaps or overlaps."""
    ivs = sched.intervals
    assert ivs, "no intervals"
    assert _local(ivs[0].start, tz) == datetime.combine(start, time(0))
    assert _local(ivs[-1].end, tz) == datetime.combine(end, time(0))
    for a, b in zip(ivs, ivs[1:]):
        assert a.end == b.start, "gap or overlap"
        assert (a.parent, a.source) != (b.parent, b.source), "should have been merged"
    changes = [b for a, b in zip(ivs, ivs[1:]) if a.parent != b.parent]
    assert [(e.at, e.to_parent) for e in sched.exchanges] == [(b.start, b.parent) for b in changes]


def _days_by_parent(sched, start: date, end: date, tz: str, at: time = time(12, 0)):
    """Which parent has the child at local `at` on each day."""
    out = {}
    d = start
    while d < end:
        local = datetime.combine(d, at).replace(tzinfo=ZoneInfo(tz))
        utc = local.astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
        out[d] = parent_on(sched, utc)
        d += timedelta(days=1)
    return out


# ---------------------------------------------------------------------------
# Cycle patterns
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("tz", TZS)
@pytest.mark.parametrize("pattern", sorted(PATTERN_CYCLES))
def test_cycle_patterns_follow_their_cycle(pattern, tz):
    rules = ScheduleRules(pattern=pattern, anchor_date=MON, timezone=tz, exchange_time=time(18, 0))
    start, end = MON, MON + timedelta(days=28)
    sched = generate(rules, start, end)
    _assert_tiling(sched, start, end, tz)

    # Checked at 8 PM local, after the 6 PM boundary: custody day i belongs
    # to cycle[i].
    late = _days_by_parent(sched, start, end, tz, at=time(20, 0))
    cycle = PATTERN_CYCLES[pattern]
    for i, (d, parent) in enumerate(sorted(late.items())):
        assert parent == cycle[i % 14], (pattern, d)

    # 7/7 split over each full cycle
    assert sum(1 for p in late.values() if p == "A") == 14


@pytest.mark.parametrize("tz", TZS)
def test_exchanges_stay_at_local_time_across_dst(tz):
    # Spans the 2027-03-14 spring-forward and 2026-11-01 fall-back changes.
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=date(2026, 10, 5), timezone=tz)
    start, end = date(2026, 10, 5), date(2027, 4, 5)
    sched = generate(rules, start, end)
    _assert_tiling(sched, start, end, tz)
    assert len(sched.exchanges) >= 24
    for ex in sched.exchanges:
        local = _local(ex.at, tz)
        assert local.time() == time(18, 0), local
        assert local.weekday() == 0  # every exchange on the anchor weekday (Monday)


def test_first_parent_b_swaps_the_cycle():
    a = generate(ScheduleRules(pattern="2-2-3", anchor_date=MON), MON, MON + timedelta(days=14))
    b = generate(ScheduleRules(pattern="2-2-3", anchor_date=MON, first_parent="B"), MON, MON + timedelta(days=14))
    assert [iv.parent for iv in a.intervals] == [
        {"A": "B", "B": "A"}[iv.parent] for iv in b.intervals
    ]


def test_custom_cycle():
    rules = ScheduleRules(pattern="custom", anchor_date=MON, custom_cycle=["A", "A", "A", "B"])
    sched = generate(rules, MON, MON + timedelta(days=8))
    late = _days_by_parent(sched, MON, MON + timedelta(days=8), rules.timezone, at=time(20))
    assert list(late.values()) == ["A", "A", "A", "B", "A", "A", "A", "B"]


def test_range_not_aligned_with_anchor():
    """Generating a later window gives the same answer as one long run."""
    rules = ScheduleRules(pattern="3-4-4-3", anchor_date=MON)
    whole = generate(rules, MON, MON + timedelta(days=70))
    part = generate(rules, MON + timedelta(days=31), MON + timedelta(days=45))
    for iv in part.intervals:
        mid = iv.start + (iv.end - iv.start) / 2
        assert parent_on(whole, mid) == iv.parent


# ---------------------------------------------------------------------------
# Every other weekend
# ---------------------------------------------------------------------------

def test_every_other_weekend_friday_to_sunday():
    fri = date(2026, 12, 4)
    rules = ScheduleRules(
        pattern="every_other_weekend", anchor_date=fri,
        weekend_start_time=time(17, 0), weekend_end_time=time(19, 0),
    )
    start, end = date(2026, 11, 30), date(2027, 1, 4)
    sched = generate(rules, start, end)
    _assert_tiling(sched, start, end, rules.timezone)
    b_windows = [iv for iv in sched.intervals if iv.parent == "B"]
    assert len(b_windows) == 3  # Dec 4, Dec 18, Jan 1
    for iv in b_windows:
        s, e = _local(iv.start, rules.timezone), _local(iv.end, rules.timezone)
        assert s.weekday() == 4 and s.time() == time(17, 0)
        assert e.weekday() == 6 and e.time() == time(19, 0)
    assert _local(b_windows[0].start, rules.timezone).date() == fri


def test_every_other_weekend_requires_anchor_on_start_day():
    with pytest.raises(ValueError):
        ScheduleRules(pattern="every_other_weekend", anchor_date=MON)


# ---------------------------------------------------------------------------
# Holidays and seasons
# ---------------------------------------------------------------------------

THANKSGIVING = HolidayRule(
    name="Thanksgiving", date_kind="nth_weekday", month=11, weekday=3, n=4,
    start_offset_days=-1, duration_days=5, start_time=time(15, 0), end_time=time(18, 0),
    assignment="A_even_years",
)
EASTER = HolidayRule(
    name="Easter", date_kind="easter", start_time=time(9, 0), end_time=time(19, 0),
    assignment="A_odd_years",
)
CHRISTMAS_DAY = HolidayRule(
    name="Christmas Day", date_kind="fixed", month=12, day=25,
    start_time=time(10, 0), end_time=time(20, 0), assignment="B",
)


def test_thanksgiving_uses_the_real_date_and_alternates_by_year():
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=date(2026, 1, 5), holidays=[THANKSGIVING])
    for year, expected in ((2026, "A"), (2027, "B")):
        sched = generate(rules, date(year, 11, 1), date(year, 12, 5))
        tday = {2026: date(2026, 11, 26), 2027: date(2027, 11, 25)}[year]
        days = _days_by_parent(sched, tday, tday + timedelta(days=3), rules.timezone)  # holiday starts Wed 3 PM
        assert set(days.values()) == {expected}, (year, days)
        hol = [iv for iv in sched.intervals if iv.source == "holiday:Thanksgiving"]
        assert hol and _local(hol[0].start, rules.timezone) == datetime.combine(tday - timedelta(days=1), time(15))


def test_easter_is_computed_not_guessed():
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=date(2026, 1, 5), holidays=[EASTER])
    sched = generate(rules, date(2027, 3, 1), date(2027, 4, 30))
    hol = [iv for iv in sched.intervals if iv.source == "holiday:Easter"]
    assert len(hol) == 1
    assert _local(hol[0].start, rules.timezone).date() == date(2027, 3, 28)  # Easter 2027
    assert hol[0].parent == "A"  # odd year


def test_holiday_overrides_regular_schedule_and_returns_after():
    rules = ScheduleRules(pattern="week_on_week_off", anchor_date=date(2026, 12, 21), holidays=[CHRISTMAS_DAY])
    # Week of Dec 21 belongs to A; Christmas Day goes to B, then back to A.
    sched = generate(rules, date(2026, 12, 21), date(2026, 12, 28))
    seq = [(iv.parent, iv.source) for iv in sched.intervals]
    assert ("B", "holiday:Christmas Day") in seq
    xmas = [iv for iv in sched.intervals if iv.source == "holiday:Christmas Day"][0]
    after = parent_on(sched, xmas.end + timedelta(minutes=1))
    assert after == "A"


def test_summer_season_replaces_base_pattern():
    summer = SeasonOverride(start_month=6, start_day=15, end_month=8, end_day=15, pattern="week_on_week_off")
    rules = ScheduleRules(pattern="2-2-3", anchor_date=date(2027, 1, 4), seasons=[summer])
    sched = generate(rules, date(2027, 6, 1), date(2027, 9, 1))
    _assert_tiling(sched, date(2027, 6, 1), date(2027, 9, 1), rules.timezone)
    in_summer = [iv for iv in sched.intervals if iv.source == "season:Summer"]
    assert in_summer
    # Inside the season, blocks are a full week long.
    full_weeks = [iv for iv in in_summer if (iv.end - iv.start) >= timedelta(days=6)]
    assert len(full_weeks) >= 7


@pytest.mark.parametrize("tz", TZS)
def test_one_parent_at_every_instant_over_a_full_year(tz):
    rules = ScheduleRules(
        pattern="2-2-5-5", anchor_date=MON, timezone=tz,
        holidays=[THANKSGIVING, EASTER, CHRISTMAS_DAY],
        seasons=[SeasonOverride(start_month=6, start_day=20, end_month=8, end_day=10)],
    )
    start, end = date(2026, 12, 1), date(2027, 12, 1)
    sched = generate(rules, start, end)
    _assert_tiling(sched, start, end, tz)
    total = sum(((iv.end - iv.start) for iv in sched.intervals), timedelta())
    assert timedelta(days=364, hours=23) <= total <= timedelta(days=365, hours=1)  # DST-adjusted year


def test_rules_validation():
    with pytest.raises(ValueError):
        ScheduleRules(pattern="custom", anchor_date=MON)
    with pytest.raises(Exception):
        ScheduleRules(pattern="2-2-3", anchor_date=MON, timezone="Mars/Olympus")
    with pytest.raises(ValueError):
        HolidayRule(name="x", date_kind="fixed", assignment="A")


# ---------------------------------------------------------------------------
# Primary parent with visits (court-order style)
# ---------------------------------------------------------------------------

from app.services.schedule_engine import VisitRule  # noqa: E402


def test_first_third_fifth_weekends():
    rules = ScheduleRules(
        pattern="primary_with_visits", anchor_date=date(2027, 1, 1),
        visits=[VisitRule(kind="month_weekends", weekends=[1, 3, 5],
                          start_weekday=4, start_time=time(18), end_weekday=6, end_time=time(18))],
    )
    start, end = date(2027, 1, 1), date(2027, 3, 1)
    sched = generate(rules, start, end)
    _assert_tiling(sched, start, end, rules.timezone)
    b_starts = sorted(_local(iv.start, rules.timezone).date() for iv in sched.intervals if iv.parent == "B")
    # Fridays in Jan 2027: 1, 8, 15, 22, 29 -> 1st, 3rd, 5th = 1, 15, 29; Feb: 5, 19
    assert b_starts == [date(2027, 1, 1), date(2027, 1, 15), date(2027, 1, 29),
                        date(2027, 2, 5), date(2027, 2, 19)]


def test_weekday_dinner_visit_and_alternate_weekends():
    rules = ScheduleRules(
        pattern="primary_with_visits", anchor_date=date(2026, 12, 4),  # a Friday
        visits=[
            VisitRule(kind="weekly", start_weekday=2, start_time=time(15), end_weekday=2, end_time=time(19)),
            VisitRule(kind="weekly", every_other=True, start_weekday=4, start_time=time(18),
                      end_weekday=6, end_time=time(18)),
        ],
    )
    start, end = date(2026, 11, 30), date(2026, 12, 28)
    sched = generate(rules, start, end)
    _assert_tiling(sched, start, end, rules.timezone)
    b = [(_local(iv.start, rules.timezone), _local(iv.end, rules.timezone))
         for iv in sched.intervals if iv.parent == "B"]
    wednesdays = [s for s, e in b if s.weekday() == 2]
    assert len(wednesdays) == 4 and all(s.time() == time(15) for s in wednesdays)
    weekends = [s.date() for s, e in b if s.weekday() == 4]
    assert weekends == [date(2026, 12, 4), date(2026, 12, 18)]


def test_primary_with_visits_requires_visits():
    with pytest.raises(ValueError):
        ScheduleRules(pattern="primary_with_visits", anchor_date=MON)
