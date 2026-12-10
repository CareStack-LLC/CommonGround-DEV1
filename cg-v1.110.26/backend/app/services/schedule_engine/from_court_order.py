"""Map an extracted custody order (CustodyOrderExtraction) onto ScheduleRules.

Court orders name parties as petitioner/respondent; the family file names
them parent A/B. `petitioner_is` says which is which (the review screen asks
the parents to confirm it).

Anything that can't be mapped faithfully is reported in `warnings` (shown on
the review screen) rather than guessed. If the parenting time itself can't be
mapped, `rules` is None and the parents add exchanges by hand.
"""

from __future__ import annotations

import re
from datetime import date, time, timedelta
from typing import List, Optional, Tuple

from app.schemas.custody_order import CustodyOrderExtraction, ExtractedHoliday
from app.services.schedule_engine.rules import HolidayRule, ScheduleRules, VisitRule
from app.services.schedule_engine.sync import MappingResult, parse_time

_WEEKDAYS = {
    d: i for i, d in enumerate(
        ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    )
}
_ORDINALS = {"1st": 1, "first": 1, "2nd": 2, "second": 2, "3rd": 3, "third": 3,
             "4th": 4, "fourth": 4, "5th": 5, "fifth": 5}

# name fragment -> HolidayRule date fields (default window 9 AM - 6 PM)
_HOLIDAYS = [
    ("christmas eve", dict(date_kind="fixed", month=12, day=24)),
    ("christmas", dict(date_kind="fixed", month=12, day=25)),
    ("new year's eve", dict(date_kind="fixed", month=12, day=31)),
    ("new years eve", dict(date_kind="fixed", month=12, day=31)),
    ("new year", dict(date_kind="fixed", month=1, day=1)),
    ("independence", dict(date_kind="fixed", month=7, day=4)),
    ("fourth of july", dict(date_kind="fixed", month=7, day=4)),
    ("july 4", dict(date_kind="fixed", month=7, day=4)),
    ("halloween", dict(date_kind="fixed", month=10, day=31)),
    ("thanksgiving", dict(date_kind="nth_weekday", month=11, weekday=3, n=4)),
    ("easter", dict(date_kind="easter")),
    ("mother", dict(date_kind="nth_weekday", month=5, weekday=6, n=2)),
    ("father", dict(date_kind="nth_weekday", month=6, weekday=6, n=3)),
    ("memorial", dict(date_kind="nth_weekday", month=5, weekday=0, n=-1)),
    ("labor", dict(date_kind="nth_weekday", month=9, weekday=0, n=1)),
    ("martin luther king", dict(date_kind="nth_weekday", month=1, weekday=0, n=3)),
    ("mlk", dict(date_kind="nth_weekday", month=1, weekday=0, n=3)),
    ("president", dict(date_kind="nth_weekday", month=2, weekday=0, n=3)),
    ("veteran", dict(date_kind="fixed", month=11, day=11)),
]


def _party_to_parent(party: Optional[str], petitioner_is: str) -> Optional[str]:
    other = "B" if petitioner_is == "A" else "A"
    p = (party or "").strip().lower()
    if p.startswith("petition"):
        return petitioner_is
    if p.startswith("respond"):
        return other
    return None


def _time_in(text: Optional[str], default: time) -> time:
    if not text:
        return default
    m = re.search(r"(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)", text.lower())
    if m:
        hour = int(m.group(1)) % 12 + (12 if m.group(3).startswith("p") else 0)
        return time(hour, int(m.group(2) or 0))
    if "school" in text.lower():
        return time(15, 0)
    return default


def _holiday_rule(h: ExtractedHoliday, petitioner_is: str) -> Tuple[Optional[HolidayRule], Optional[str]]:
    name = h.holiday_name.strip()
    lowered = name.lower()
    fields = next((f for key, f in _HOLIDAYS if key in lowered), None)
    if fields is None:
        return None, f"Holiday '{name}' needs a date set by hand."

    odd = _party_to_parent(h.odd_years_to, petitioner_is)
    even = _party_to_parent(h.even_years_to, petitioner_is)
    fixed = _party_to_parent(h.assigned_to, petitioner_is)
    if odd and even and odd != even:
        assignment = "A_odd_years" if odd == "A" else "A_even_years"
    elif fixed:
        assignment = fixed
    elif odd and not even:
        assignment = "A_odd_years" if odd == "A" else "A_even_years"
    elif even and not odd:
        assignment = "A_even_years" if even == "A" else "A_odd_years"
    else:
        return None, f"Couldn't tell who has '{name}'; please set it on the review screen."

    start_t = _time_in(h.start_description, time(9, 0))
    end_t = _time_in(h.end_description, time(18, 0))
    duration = max(1, h.duration_days or 1)
    return HolidayRule(
        name=name, start_time=start_t, end_time=end_t, duration_days=duration,
        assignment=assignment, **fields,
    ), None


def rules_from_custody_order(
    order: CustodyOrderExtraction, tz: str, today: date, petitioner_is: str = "A"
) -> MappingResult:
    warnings: List[str] = []
    physical = (order.physical_custody or "").strip().lower()
    primary = _party_to_parent(physical, petitioner_is)

    if order.supervised_visitation and order.supervised_visitation.required:
        warnings.append(
            "This order requires supervised visitation. Supervised visits are scheduled "
            "separately; the regular schedule below is a starting point only."
        )

    visits: List[VisitRule] = []
    for sched in order.visitation_schedules:
        parent = _party_to_parent(sched.parent, petitioner_is)
        if parent is None:
            warnings.append(f"Visits for '{sched.parent}' need to be entered by hand.")
            continue
        for wk in sched.weekends or []:
            sd = _WEEKDAYS.get((wk.start_day or "").strip().lower())
            ed = _WEEKDAYS.get((wk.end_day or "").strip().lower())
            if sd is None or ed is None:
                warnings.append(f"Couldn't read weekend days '{wk.start_day}–{wk.end_day}'.")
                continue
            st = time(15, 0) if (wk.start_at_school or wk.start_after_school) else parse_time(wk.start_time)[0]
            et = time(8, 0) if wk.end_at_school else parse_time(wk.end_time)[0]
            nums = [_ORDINALS[x] for x in re.findall(r"1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth",
                                                     (wk.weekend_number or "").lower())]
            if "alternat" in (wk.weekend_number or "").lower() or "other" in (wk.weekend_number or "").lower():
                visits.append(VisitRule(kind="weekly", every_other=True, parent=parent,
                                        start_weekday=sd, start_time=st, end_weekday=ed, end_time=et))
            elif nums:
                visits.append(VisitRule(kind="month_weekends", weekends=sorted(set(nums)), parent=parent,
                                        start_weekday=sd, start_time=st, end_weekday=ed, end_time=et))
            else:
                warnings.append(f"Couldn't read which weekends ('{wk.weekend_number}').")
        for wd in sched.weekdays or []:
            st = time(15, 0) if wd.start_after_school else parse_time(wd.start_time)[0]
            et = parse_time(wd.end_time)[0] if wd.end_time else time(19, 0)
            for day_name in wd.days:
                d = _WEEKDAYS.get(day_name.strip().lower())
                if d is None:
                    warnings.append(f"Couldn't read weekday '{day_name}'.")
                    continue
                end_day = d if et > st else (d + 1) % 7
                visits.append(VisitRule(kind="weekly", parent=parent, start_weekday=d,
                                        start_time=st, end_weekday=end_day, end_time=et))
        if sched.fifth_weekend_rule and sched.fifth_weekend_rule != "alternate":
            warnings.append(f"Fifth-weekend rule '{sched.fifth_weekend_rule}' needs review.")

    holidays: List[HolidayRule] = []
    for h in order.holiday_schedule:
        rule, warn = _holiday_rule(h, petitioner_is)
        if rule:
            holidays.append(rule)
        if warn:
            warnings.append(warn)

    if primary is None or not visits:
        reason = (
            "Joint physical custody without a written rotation"
            if physical.startswith("joint") else "No visitation schedule was found"
        )
        warnings.insert(0, f"{reason}; choose a schedule pattern on the review screen.")
        return MappingResult(None, warnings)

    # Anchor on the coming Friday so 'alternate weekends' start this week.
    anchor = today + timedelta(days=(4 - today.weekday()) % 7)
    visits = [v for v in visits if v.parent != primary] or visits
    rules = ScheduleRules(
        pattern="primary_with_visits", anchor_date=anchor, timezone=tz,
        first_parent=primary, visits=visits, holidays=holidays,
    )
    if order.fields_needing_review:
        warnings.append("Please double-check: " + ", ".join(order.fields_needing_review))
    return MappingResult(rules, warnings)
