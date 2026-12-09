"""The schedule generator agrees with an independent oracle (pure, no DB).

scripts/e2e/schedule_oracle.py is written from the product rules, not from
the generator. These cases are the oracle cases the DB simulation
(scripts/e2e/schedule_simulation.py) runs end to end, checked here in
milliseconds: patterns x timezones x DST / month-end anchors x holidays x
approved changes, 400+ days each.
"""

from datetime import date, datetime, time, timedelta

import pytest
from dateutil.easter import easter

from app.services.schedule_engine.generator import apply_overrides, generate, parent_on
from app.services.schedule_engine.rules import HolidayRule, ScheduleRules, VisitRule
from scripts.e2e import schedule_oracle as O

TZS = ["America/Los_Angeles", "America/New_York", "America/Chicago", "America/Phoenix", "Pacific/Honolulu"]

HOLIDAYS = [
    # (app rule kwargs, oracle Holiday)
    (dict(name="Thanksgiving", date_kind="nth_weekday", month=11, weekday=3, n=4, assignment="A_even_years"),
     O.Holiday("Thanksgiving", "nth", month=11, weekday=3, n=4, who="even_A")),
    (dict(name="Easter", date_kind="easter", assignment="A_odd_years", start_time=time(10), end_time=time(19)),
     O.Holiday("Easter", "easter", who="odd_A", start=time(10), end=time(19))),
    (dict(name="Mother's Day", date_kind="nth_weekday", month=5, weekday=6, n=2, assignment="A"),
     O.Holiday("Mother's Day", "nth", month=5, weekday=6, n=2, who="A")),
    (dict(name="Father's Day", date_kind="nth_weekday", month=6, weekday=6, n=3, assignment="B"),
     O.Holiday("Father's Day", "nth", month=6, weekday=6, n=3, who="B")),
    (dict(name="Memorial Day", date_kind="nth_weekday", month=5, weekday=0, n=-1, assignment="B",
          start_offset_days=-3, duration_days=4, start_time=time(18), end_time=time(18)),
     O.Holiday("Memorial Day", "nth", month=5, weekday=0, n=-1, who="B", offset_days=-3, days=4,
               start=time(18), end=time(18))),
    # Winter break split: first half / second half alternate by year.
    (dict(name="Winter break (first half)", date_kind="fixed", month=12, day=19, duration_days=8,
          start_time=time(18), end_time=time(12), assignment="A_even_years"),
     O.Holiday("Winter break (first half)", "fixed", month=12, day=19, days=8, start=time(18), end=time(12),
               who="even_A")),
    (dict(name="Winter break (second half)", date_kind="fixed", month=12, day=26, duration_days=8,
          start_time=time(12), end_time=time(18), assignment="A_odd_years"),
     O.Holiday("Winter break (second half)", "fixed", month=12, day=26, days=8, start=time(12), end=time(18),
               who="odd_A")),
    (dict(name="Christmas Eve", date_kind="fixed", month=12, day=24, start_time=time(12), end_time=time(22),
          assignment="A_odd_years"),
     O.Holiday("Christmas Eve", "fixed", month=12, day=24, start=time(12), end=time(22), who="odd_A")),
]


def _case(pattern, anchor, tz, ex=time(18), first="A", hol=False, custom=None):
    kw = dict(pattern=pattern, anchor_date=anchor, timezone=tz, exchange_time=ex, first_parent=first)
    if pattern == "custom":
        kw["custom_cycle"] = list(custom)
    if hol:
        kw["holidays"] = [HolidayRule(**h) for h, _ in HOLIDAYS]
    rules = ScheduleRules(**kw)
    cyc = custom if pattern == "custom" else O.CYCLES[pattern]
    plan = O.Plan(tz=tz, kind="cycle", anchor=anchor, cycle=cyc if first == "A" else O.flip(cyc),
                  exchange_time=ex, holidays=tuple(o for _, o in HOLIDAYS) if hol else ())
    return rules, plan


CASES = []
for i, tz in enumerate(TZS):
    CASES += [
        _case("week_on_week_off", date(2027, 3, 14), tz, hol=True),
        _case("2-2-3", date(2027, 11, 7), tz, ex=time(9), first="B", hol=i % 2 == 0),
        _case("2-2-5-5", date(2027, 1, 31), tz, ex=time(15)),
        _case("3-4-4-3", date(2027, 12, 31), tz, hol=True),
        _case("custom", date(2027, 2, 28), tz, custom="AAABBAAB", ex=time(17, 30)),
    ]


def _compare(rules, plan, start, days=420):
    end = start + timedelta(days=days)
    sched = generate(rules, start - timedelta(days=1), end + timedelta(days=1))
    wrong = []
    for k in range(days):
        d = start + timedelta(days=k)
        t = O.to_utc(datetime.combine(d, O.OVERNIGHT), rules.timezone)
        if parent_on(sched, t) != plan.overnight(d):
            wrong.append(d)
    got = [(e.at, e.from_parent, e.to_parent) for e in sched.exchanges
           if start <= O.to_local(e.at, rules.timezone).date() < end]
    want = plan.handoffs(start, end)
    return wrong, got, want


@pytest.mark.parametrize("rules,plan", CASES, ids=lambda x: getattr(x, "pattern", "") or "")
def test_generator_matches_oracle(rules, plan):
    wrong, got, want = _compare(rules, plan, rules.anchor_date - timedelta(days=20))
    assert not wrong, wrong[:5]
    assert got == want, (set(got) ^ set(want))


@pytest.mark.parametrize("tz", TZS)
def test_every_other_weekend_and_midweek_dinner(tz):
    anchor = date(2027, 3, 12)  # Friday before the spring DST change
    rules = ScheduleRules(
        pattern="primary_with_visits", anchor_date=anchor, timezone=tz,
        visits=[VisitRule(kind="weekly", every_other=True, start_weekday=4, start_time=time(18),
                          end_weekday=6, end_time=time(18)),
                VisitRule(kind="weekly", start_weekday=2, start_time=time(17), end_weekday=2,
                          end_time=time(19, 30))],
        holidays=[HolidayRule(**h) for h, _ in HOLIDAYS[:4]],
    )
    plan = O.Plan(tz=tz, kind="visits", anchor=anchor, visits=(
        O.Visit(4, time(18), 6, time(18), every_other=True), O.Visit(2, time(17), 2, time(19, 30))),
        holidays=tuple(o for _, o in HOLIDAYS[:4]))
    wrong, got, want = _compare(rules, plan, date(2027, 1, 1))
    assert not wrong, wrong[:5]
    assert got == want, sorted(set(got) ^ set(want))[:6]
    # two dinner handoffs every Wednesday
    weds = [g for g in got if O.to_local(g[0], tz).weekday() == 2]
    assert len(weds) >= 2 * 55


@pytest.mark.parametrize("tz", TZS)
def test_every_other_weekend_pattern(tz):
    anchor = date(2027, 11, 5)
    rules = ScheduleRules(pattern="every_other_weekend", anchor_date=anchor, timezone=tz)
    plan = O.Plan(tz=tz, kind="eow", anchor=anchor)
    wrong, got, want = _compare(rules, plan, date(2027, 1, 1))
    assert not wrong and got == want


def test_approved_changes_overlay_like_the_oracle():
    tz = "America/Chicago"
    rules, plan = _case("2-2-3", date(2027, 3, 14), tz, hol=True)
    ov = [
        (O.to_utc(datetime(2027, 3, 20, 20), tz), O.to_utc(datetime(2027, 3, 22, 18), tz), "B"),
        (O.to_utc(datetime(2027, 3, 21, 9), tz), O.to_utc(datetime(2027, 3, 21, 12), tz), "A"),
        (O.to_utc(datetime(2027, 11, 6, 18), tz), O.to_utc(datetime(2027, 11, 8, 18), tz), "A"),
    ]
    sched = apply_overrides(generate(rules, date(2027, 3, 1), date(2028, 3, 1)),
                            [(s, e, p, "swap") for s, e, p in ov])
    plan.overrides = list(ov)
    got = [(e.at, e.from_parent, e.to_parent) for e in sched.exchanges]
    assert got == plan.handoffs(date(2027, 3, 1), date(2028, 3, 1))


def test_oracle_calendar_helpers():
    for y in range(1990, 2100):
        assert O.easter_sunday(y) == easter(y)
    assert O.nth_weekday(2027, 11, 3, 4) == date(2027, 11, 25)  # Thanksgiving
    assert O.nth_weekday(2027, 5, 6, 2) == date(2027, 5, 9)  # Mother's Day
    assert O.nth_weekday(2027, 6, 6, 3) == date(2027, 6, 20)  # Father's Day
    assert O.nth_weekday(2027, 5, 0, -1) == date(2027, 5, 31)  # Memorial Day


def test_tracker_rules_missed_then_completed():
    tz = "America/New_York"
    plan = O.Plan(tz=tz, kind="cycle", anchor=date(2027, 1, 4), cycle=O.CYCLES["week_on_week_off"])
    hs = plan.handoffs(date(2027, 1, 4), date(2027, 2, 15))
    led = [O.LedgerEntry(at, f, t, "completed") for at, f, t in hs]
    led[1].status = "missed"  # A -> B on Jan 11 missed: A keeps them until Jan 18
    led[2].status = "completed"  # B -> A on Jan 18 completes: back on plan
    nights = O.nights(plan, led, date(2027, 1, 4), date(2027, 2, 1), now=datetime(2027, 3, 1))
    by = {n.day: n for n in nights}
    assert by[date(2027, 1, 12)].planned == "B" and by[date(2027, 1, 12)].actual == "A"
    assert by[date(2027, 1, 19)].actual == "A" and not by[date(2027, 1, 19)].deviating
