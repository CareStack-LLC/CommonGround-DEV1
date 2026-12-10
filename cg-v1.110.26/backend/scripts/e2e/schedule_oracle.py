"""Independent oracle for the schedule engine and custody tracker.

Pure Python, no app imports: written from the product rules, NOT from
app.services.schedule_engine, so the simulation can check the app against
something that could not share its bugs. It answers:

  * who has the children at any instant (base pattern, holidays, approved
    swaps/one-off changes),
  * the handoffs (every instant where custody changes hands, with direction),
  * who has the children overnight (11 PM local) on each local day,
  * the "actual" custody given what happened at each handoff (tracker rules:
    a completed handoff confirms the plan; a missed / one-party handoff means
    custody did NOT change, the child stays with the parent who had them until
    the next completed handoff; a disputed handoff flags days until the next
    completed one; future days are planned only).

Product rules (from the agreement builder / court-order terms):
  * cycle patterns: day k of the cycle (counted from the anchor date) runs
    from the exchange time on that day to the exchange time on the next day;
  * every other weekend: the primary parent has the children except
    alternating weekends, Friday 6 PM to Sunday 6 PM, starting at the anchor;
  * visits: the primary parent has the children except for visit windows
    (weekly, or every other week counted from the anchor's week);
  * holidays: a window from (holiday date + offset) at start time for N days
    until the end time; later holidays in the list win; who has it may
    alternate by the holiday's year (even/odd);
  * approved swaps / one-off changes override everything for their window;
    a later-starting one wins where they overlap.

Times are local wall-clock in the family's zone; storage is naive UTC.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Dict, List, Optional, Sequence, Tuple
from zoneinfo import ZoneInfo

OVERNIGHT = time(23, 0)
MINUTE = timedelta(minutes=1)

# ---------------------------------------------------------------------------
# Calendar helpers (own implementations)
# ---------------------------------------------------------------------------


def easter_sunday(year: int) -> date:
    """Western (Gregorian) Easter: the anonymous Gregorian algorithm (Meeus)."""
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(year, month, day + 1)


def nth_weekday(year: int, month: int, weekday: int, n: int) -> Optional[date]:
    """n-th `weekday` (0=Mon) of month; n=-1 is the last one. None if absent."""
    days = []
    d = date(year, month, 1)
    while d.month == month:
        if d.weekday() == weekday:
            days.append(d)
        d += timedelta(days=1)
    if n == -1:
        return days[-1]
    return days[n - 1] if 1 <= n <= len(days) else None


def to_utc(local: datetime, tz: str) -> datetime:
    return local.replace(tzinfo=ZoneInfo(tz)).astimezone(timezone.utc).replace(tzinfo=None)


def to_local(utc: datetime, tz: str) -> datetime:
    return utc.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(tz)).replace(tzinfo=None)


# ---------------------------------------------------------------------------
# Plan description (the oracle's own model)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Holiday:
    name: str
    kind: str  # fixed | nth | easter
    month: int = 0
    day: int = 0
    weekday: int = 0
    n: int = 0
    offset_days: int = 0
    days: int = 1
    start: time = time(9, 0)
    end: time = time(18, 0)
    who: str = "A"  # A | B | even_A (A in even years) | odd_A

    def date_in(self, year: int) -> Optional[date]:
        if self.kind == "fixed":
            try:
                return date(year, self.month, self.day)
            except ValueError:
                return None
        if self.kind == "easter":
            return easter_sunday(year)
        return nth_weekday(year, self.month, self.weekday, self.n)

    def parent_in(self, year: int) -> str:
        if self.who in ("A", "B"):
            return self.who
        a_has_it = (year % 2 == 0) == (self.who == "even_A")
        return "A" if a_has_it else "B"

    def window(self, year: int) -> Optional[Tuple[datetime, datetime, str]]:
        d = self.date_in(year)
        if d is None:
            return None
        first = d + timedelta(days=self.offset_days)
        s = datetime.combine(first, self.start)
        e = datetime.combine(first + timedelta(days=self.days - 1), self.end)
        if e <= s:
            e += timedelta(days=1)
        return s, e, self.parent_in(d.year)


@dataclass(frozen=True)
class Visit:
    start_weekday: int
    start: time
    end_weekday: int
    end: time
    every_other: bool = False
    parent: str = "B"


@dataclass
class Plan:
    tz: str
    kind: str  # cycle | eow | visits
    anchor: date
    cycle: str = ""  # cycle kind: "AABB..." with first parent already applied
    exchange_time: time = time(18, 0)
    primary: str = "A"  # eow / visits
    weekend: Tuple[int, time, int, time] = (4, time(18, 0), 6, time(18, 0))
    visits: Tuple[Visit, ...] = ()
    holidays: Tuple[Holiday, ...] = ()
    # Approved changes: (utc start, utc end, parent). Later start wins.
    overrides: List[Tuple[datetime, datetime, str]] = field(default_factory=list)

    # ---- who has the children -------------------------------------------

    def _base(self, lt: datetime) -> str:
        if self.kind == "cycle":
            custody_day = lt.date() if lt.time() >= self.exchange_time else lt.date() - timedelta(days=1)
            return self.cycle[(custody_day - self.anchor).days % len(self.cycle)]
        other = "B" if self.primary == "A" else "A"
        if self.kind == "eow":
            swd, st, ewd, et = self.weekend
            span = (ewd - swd) % 7
            # the weekend that could cover lt starts within the 13 days before it
            for back in range(0, 15):
                sd = lt.date() - timedelta(days=back)
                if (sd - self.anchor).days % 14 != 0:
                    continue
                if datetime.combine(sd, st) <= lt < datetime.combine(sd + timedelta(days=span), et):
                    return other
            return self.primary
        who = self.primary
        for v in self.visits:  # later visits win
            span = (v.end_weekday - v.start_weekday) % 7
            if span == 0 and v.end <= v.start:
                span = 7
            for back in range(0, 8):
                sd = lt.date() - timedelta(days=back)
                if sd.weekday() != v.start_weekday:
                    continue
                if v.every_other:
                    # weeks counted from the anchor date (7-day blocks)
                    if ((sd - self.anchor).days // 7) % 2 != 0:
                        continue
                if datetime.combine(sd, v.start) <= lt < datetime.combine(sd + timedelta(days=span), v.end):
                    who = v.parent
        return who

    def _holiday(self, lt: datetime) -> Optional[Tuple[str, str]]:
        found = None
        for h in self.holidays:  # later rules win
            for y in (lt.year - 1, lt.year, lt.year + 1):
                w = h.window(y)
                if w and w[0] <= lt < w[1]:
                    found = (w[2], h.name)
        return found

    def who_local(self, lt: datetime) -> str:
        hol = self._holiday(lt)
        return hol[0] if hol else self._base(lt)

    def who_utc(self, t: datetime) -> str:
        best = None
        for s, e, p in self.overrides:
            if s <= t < e and (best is None or s >= best[0]):
                best = (s, p)
        if best:
            return best[1]
        return self.who_local(to_local(t, self.tz))

    def overnight(self, d: date) -> str:
        return self.who_utc(to_utc(datetime.combine(d, OVERNIGHT), self.tz))

    # ---- handoffs ----------------------------------------------------------

    def _candidates_local(self, start: date, end: date) -> List[datetime]:
        out = set()
        d = start - timedelta(days=1)
        while d <= end:
            if self.kind == "cycle":
                out.add(datetime.combine(d, self.exchange_time))
            elif self.kind == "eow":
                swd, st, ewd, et = self.weekend
                out.add(datetime.combine(d, st))
                out.add(datetime.combine(d, et))
            else:
                for v in self.visits:
                    out.add(datetime.combine(d, v.start))
                    out.add(datetime.combine(d, v.end))
            d += timedelta(days=1)
        for h in self.holidays:
            for y in range(start.year - 1, end.year + 2):
                w = h.window(y)
                if w:
                    out.update((w[0], w[1]))
        return sorted(out)

    def handoffs(self, start: date, end: date) -> List[Tuple[datetime, str, str]]:
        """[(utc instant, from, to)] for handoffs with local date in [start, end)."""
        lo, hi = to_utc(datetime.combine(start, time(0)), self.tz), to_utc(datetime.combine(end, time(0)), self.tz)
        cands = {to_utc(c, self.tz) for c in self._candidates_local(start, end)}
        for s, e, _ in self.overrides:
            cands.update((s, e))
        out = []
        for t in sorted(cands):
            if not (lo <= t < hi):
                continue
            before, after = self.who_utc(t - MINUTE), self.who_utc(t)
            if before != after:
                out.append((t, before, after))
        return out

    def copy(self) -> "Plan":
        import copy as _c

        p = _c.copy(self)
        p.overrides = list(self.overrides)
        return p


# ---------------------------------------------------------------------------
# Handoff ledger + actual custody (tracker rules)
# ---------------------------------------------------------------------------


@dataclass
class LedgerEntry:
    at: datetime  # naive UTC
    frm: str
    to: str
    status: str = "scheduled"  # scheduled | completed | missed | disputed | cancelled


class Ledger:
    """The handoffs a family should have, as the plan changes over time.

    When the plan changes at time T, handoffs before T are history and stay as
    they were (a handoff that already happened is evidence); from T on, the
    family has exactly the new plan's handoffs.
    """

    def __init__(self) -> None:
        self.entries: Dict[datetime, LedgerEntry] = {}

    def apply_plan(self, plan: Plan, changed_at: datetime, start: date, end: date) -> None:
        for at, e in list(self.entries.items()):
            if at >= changed_at and e.status == "scheduled":
                del self.entries[at]
        for at, frm, to in plan.handoffs(start, end):
            if at >= changed_at and at not in self.entries:
                self.entries[at] = LedgerEntry(at, frm, to)

    def live(self) -> List[LedgerEntry]:
        return sorted((e for e in self.entries.values() if e.status != "cancelled"), key=lambda e: e.at)


@dataclass
class Night:
    day: date
    planned: str
    actual: str
    deviating: bool
    disputed: bool


def nights(plan: Plan, ledger: Sequence[LedgerEntry], start: date, end: date, now: datetime) -> List[Night]:
    """Planned and actual overnight custody for local days [start, end).

    `ledger` is every non-cancelled handoff (any status) with its outcome.
    """
    events = sorted((e for e in ledger if e.at <= now), key=lambda e: e.at)
    out: List[Night] = []
    holder, deviating, disputed = None, False, False
    i = 0
    d = min([start] + [to_local(e.at, plan.tz).date() for e in events[:1]])
    while d < end:
        t = to_utc(datetime.combine(d, OVERNIGHT), plan.tz)
        while i < len(events) and events[i].at <= t:
            e = events[i]
            if e.status == "completed":
                holder, deviating, disputed = e.to, False, False
            elif e.status == "missed":
                if not deviating:
                    holder = e.frm
                deviating = True
            elif e.status == "disputed":
                disputed = True
            i += 1
        planned = plan.who_utc(t)
        if d >= start:
            past = t <= now
            actual = holder if (past and deviating) else planned
            out.append(Night(d, planned, actual, past and deviating, past and disputed))
        d += timedelta(days=1)
    return out


# ---------------------------------------------------------------------------
# Standard patterns written out by hand (independent of the app's table)
# ---------------------------------------------------------------------------

CYCLES = {
    "week_on_week_off": "AAAAAAABBBBBBB",
    "2-2-3": "AABBAAABBAABBB",
    "2-2-5-5": "AABBAAAAABBBBB",
    "3-4-4-3": "AAABBBBAAAABBB",
}


def flip(cycle: str) -> str:
    return cycle.translate(str.maketrans("AB", "BA"))
