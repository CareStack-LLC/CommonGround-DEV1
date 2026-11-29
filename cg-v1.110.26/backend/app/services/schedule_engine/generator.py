"""Pure schedule generator: ScheduleRules -> custody intervals + exchanges.

No database, no clock. Given rules and a date range it returns a gap-free,
non-overlapping list of intervals (who has the child from when to when) and the
exchanges at every boundary where custody changes hands.

Approach:
1. Build the base timeline in local wall-clock time from the pattern.
2. Overlay seasons (e.g. summer), then holidays, each replacing whatever is
   underneath for its window. Later overlays win.
3. Merge adjacent segments with the same parent and source; every boundary
   where the parent changes is an exchange.
4. Convert local times to naive UTC with zoneinfo, per instant, so a 6 PM
   exchange stays 6 PM local across DST changes.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import List, Optional, Tuple
from zoneinfo import ZoneInfo

from dateutil.easter import easter

from app.services.schedule_engine.rules import (
    HolidayRule,
    PATTERN_CYCLES,
    ScheduleRules,
    SeasonOverride,
)


@dataclass(frozen=True)
class Interval:
    start: datetime  # naive UTC
    end: datetime  # naive UTC, exclusive
    parent: str  # "A" | "B"
    source: str  # "base" | "season:<name>" | "holiday:<name>"


@dataclass(frozen=True)
class Exchange:
    at: datetime  # naive UTC
    from_parent: str
    to_parent: str
    source: str  # source of the interval being entered


@dataclass(frozen=True)
class GeneratedSchedule:
    intervals: List[Interval]
    exchanges: List[Exchange]


# A segment in local wall-clock time: (start, end, parent, source)
_Seg = Tuple[datetime, datetime, str, str]


def _at(d: date, t: time) -> datetime:
    return datetime.combine(d, t)


def _cycle_segments(
    cycle: List[str], anchor: date, boundary: time, start: datetime, end: datetime, source: str
) -> List[_Seg]:
    """Segments for a day-cycle; custody day d runs boundary(d) -> boundary(d+1)."""
    n = len(cycle)
    segs: List[_Seg] = []
    day = (start - timedelta(days=1)).date()
    while _at(day, boundary) < end:
        s, e = _at(day, boundary), _at(day + timedelta(days=1), boundary)
        parent = cycle[(day - anchor).days % n]
        segs.append((max(s, start), min(e, end), parent, source))
        day += timedelta(days=1)
    return [sg for sg in segs if sg[0] < sg[1]]


def _every_other_weekend(rules: ScheduleRules, start: datetime, end: datetime) -> List[_Seg]:
    """Parent A by default; parent B every other weekend starting at the anchor."""
    other = "A" if rules.first_parent == "B" else "B"
    primary = rules.first_parent
    segs: List[_Seg] = [(start, end, primary, "base")]
    span = (rules.weekend_end_weekday - rules.weekend_start_weekday) % 7
    # first anchored weekend at or before the range start
    weeks_back = ((start.date() - rules.anchor_date).days // 14) * 14
    wk = rules.anchor_date + timedelta(days=weeks_back - 14)
    windows = []
    while _at(wk, rules.weekend_start_time) < end:
        ws = _at(wk, rules.weekend_start_time)
        we = _at(wk + timedelta(days=span), rules.weekend_end_time)
        windows.append((ws, we))
        wk += timedelta(days=14)
    for ws, we in windows:
        segs = _overlay(segs, ws, we, other, "base")
    return segs


def _visit_windows(rules: ScheduleRules, visit, start: datetime, end: datetime):
    """Yield (start, end) local windows for one VisitRule within [start, end)."""
    span = (visit.end_weekday - visit.start_weekday) % 7
    if span == 0 and visit.end_time <= visit.start_time:
        span = 7
    day = start.date() - timedelta(days=7)
    day += timedelta(days=(visit.start_weekday - day.weekday()) % 7)
    while _at(day, visit.start_time) < end:
        include = True
        if visit.kind == "weekly" and visit.every_other:
            include = ((day - rules.anchor_date).days // 7) % 2 == 0
        elif visit.kind == "month_weekends":
            include = ((day.day - 1) // 7 + 1) in visit.weekends
        if include:
            ws = _at(day, visit.start_time)
            we = _at(day + timedelta(days=span), visit.end_time)
            if we > start and ws < end:
                yield max(ws, start), min(we, end)
        day += timedelta(days=7)


def _overlay(segs: List[_Seg], ws: datetime, we: datetime, parent: str, source: str) -> List[_Seg]:
    """Replace [ws, we) in the segment list with `parent`."""
    out: List[_Seg] = []
    for s, e, p, src in segs:
        if e <= ws or s >= we:
            out.append((s, e, p, src))
            continue
        if s < ws:
            out.append((s, ws, p, src))
        out.append((max(s, ws), min(e, we), parent, source))
        if e > we:
            out.append((we, e, p, src))
    return out


def _holiday_anchor(rule: HolidayRule, year: int) -> Optional[date]:
    if rule.date_kind == "fixed":
        try:
            return date(year, rule.month, rule.day)
        except ValueError:  # Feb 29 in a non-leap year
            return None
    if rule.date_kind == "easter":
        return easter(year)
    # nth weekday of month; n=-1 => last
    if rule.n and rule.n > 0:
        first = date(year, rule.month, 1)
        offset = (rule.weekday - first.weekday()) % 7
        d = first + timedelta(days=offset + 7 * (rule.n - 1))
        return d if d.month == rule.month else None
    nxt = date(year + (rule.month == 12), rule.month % 12 + 1, 1)
    last = nxt - timedelta(days=1)
    return last - timedelta(days=(last.weekday() - rule.weekday) % 7)


def _holiday_parent(rule: HolidayRule, year: int) -> str:
    if rule.assignment in ("A", "B"):
        return rule.assignment
    even = year % 2 == 0
    a_gets_it = even if rule.assignment == "A_even_years" else not even
    return "A" if a_gets_it else "B"


def _season_window(season: SeasonOverride, year: int, boundary: time) -> Optional[Tuple[datetime, datetime, date]]:
    try:
        s = date(year, season.start_month, season.start_day)
        e = date(year, season.end_month, season.end_day)
    except ValueError:
        return None
    if e <= s:  # wraps the new year
        e = date(year + 1, season.end_month, season.end_day)
    return _at(s, boundary), _at(e, boundary), s


def _merge(segs: List[_Seg]) -> List[_Seg]:
    segs = sorted(segs, key=lambda x: x[0])
    merged: List[_Seg] = []
    for s, e, p, src in segs:
        # Merge only same parent AND same source, so a holiday that lands on
        # the parent who already has the child stays visible as a holiday.
        if merged and merged[-1][2] == p and merged[-1][3] == src and merged[-1][1] == s:
            ps, _, pp, psrc = merged[-1]
            merged[-1] = (ps, e, pp, psrc)
        else:
            merged.append((s, e, p, src))
    return merged


def _to_utc(local: datetime, tz: ZoneInfo) -> datetime:
    # fold=0 picks the first occurrence of an ambiguous (fall-back) time and
    # zoneinfo shifts a non-existent (spring-forward) time forward.
    return local.replace(tzinfo=tz).astimezone(timezone.utc).replace(tzinfo=None)


def generate(rules: ScheduleRules, start: date, end: date) -> GeneratedSchedule:
    """Generate custody intervals and exchanges for [start, end) (local dates)."""
    if end <= start:
        return GeneratedSchedule([], [])
    tz = ZoneInfo(rules.timezone)
    lo, hi = _at(start, time(0, 0)), _at(end, time(0, 0))

    if rules.pattern == "every_other_weekend":
        segs = _every_other_weekend(rules, lo, hi)
    elif rules.pattern == "primary_with_visits":
        segs = [(lo, hi, rules.first_parent, "base")]
        for visit in rules.visits:
            for ws, we in _visit_windows(rules, visit, lo, hi):
                segs = _overlay(segs, ws, we, visit.parent, "base")
    else:
        segs = _cycle_segments(rules.cycle(), rules.anchor_date, rules.exchange_time, lo, hi, "base")

    years = range(start.year - 1, end.year + 1)

    for season in rules.seasons:
        for y in years:
            win = _season_window(season, y, rules.exchange_time)
            if not win:
                continue
            ws, we, s_anchor = win
            if we <= lo or ws >= hi:
                continue
            base = (
                season.custom_cycle
                if season.pattern == "custom" and season.custom_cycle
                else PATTERN_CYCLES.get(season.pattern, PATTERN_CYCLES["week_on_week_off"])
            )
            cycle = base if season.first_parent == "A" else ["B" if p == "A" else "A" for p in base]
            for s, e, p, _ in _cycle_segments(
                cycle, s_anchor, rules.exchange_time, max(ws, lo), min(we, hi), f"season:{season.name}"
            ):
                segs = _overlay(segs, s, e, p, f"season:{season.name}")

    for rule in rules.holidays:
        for y in years:
            anchor = _holiday_anchor(rule, y)
            if anchor is None:
                continue
            first_day = anchor + timedelta(days=rule.start_offset_days)
            ws = _at(first_day, rule.start_time)
            we = _at(first_day + timedelta(days=rule.duration_days - 1), rule.end_time)
            if we <= ws:
                we += timedelta(days=1)
            ws, we = max(ws, lo), min(we, hi)
            if ws < we:
                segs = _overlay(segs, ws, we, _holiday_parent(rule, anchor.year), f"holiday:{rule.name}")

    merged = _merge(segs)
    intervals = [Interval(_to_utc(s, tz), _to_utc(e, tz), p, src) for s, e, p, src in merged]
    # An exchange happens only where custody actually changes hands.
    exchanges = [
        Exchange(intervals[i].start, intervals[i - 1].parent, intervals[i].parent, intervals[i].source)
        for i in range(1, len(intervals))
        if intervals[i].parent != intervals[i - 1].parent
    ]
    return GeneratedSchedule(intervals, exchanges)


def parent_on(schedule: GeneratedSchedule, at_utc: datetime) -> Optional[str]:
    for iv in schedule.intervals:
        if iv.start <= at_utc < iv.end:
            return iv.parent
    return None


def apply_overrides(
    schedule: GeneratedSchedule, overrides: List[Tuple[datetime, datetime, str, str]]
) -> GeneratedSchedule:
    """Overlay approved one-off changes (UTC start, UTC end, parent, source).

    Used for approved swap/change requests: the base schedule is regenerated
    from rules and these are laid on top, so a swap survives every rebuild.
    """
    if not overrides or not schedule.intervals:
        return schedule
    lo, hi = schedule.intervals[0].start, schedule.intervals[-1].end
    segs: List[_Seg] = [(iv.start, iv.end, iv.parent, iv.source) for iv in schedule.intervals]
    for start, end, parent, source in sorted(overrides, key=lambda o: o[0]):
        s, e = max(start, lo), min(end, hi)
        if s < e:
            segs = _overlay(segs, s, e, parent, source)
    merged = _merge(segs)
    intervals = [Interval(s, e, p, src) for s, e, p, src in merged]
    exchanges = [
        Exchange(intervals[i].start, intervals[i - 1].parent, intervals[i].parent, intervals[i].source)
        for i in range(1, len(intervals))
        if intervals[i].parent != intervals[i - 1].parent
    ]
    return GeneratedSchedule(intervals, exchanges)
