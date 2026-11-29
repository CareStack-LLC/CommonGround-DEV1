"""ScheduleRules: the one canonical description of a parenting schedule.

Every intake path (court-order extraction, the ARIA builder v1/v2, the manual
builder) maps into this model, and the generator turns it into custody
intervals and exchanges. Parents are referred to as "A" and "B" here; the
caller maps them to user ids.

All times are LOCAL wall-clock times in `timezone`; the generator converts to
naive UTC (the repo-wide storage convention) per occurrence, so DST is handled.
"""

from __future__ import annotations

from datetime import date, time
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

Parent = Literal["A", "B"]

# Base patterns as day-cycles starting on the anchor date. Each entry is the
# parent who has the child for that "custody day" (exchange_time to
# exchange_time). All are 14-day cycles with a 7/7 split.
PATTERN_CYCLES = {
    "week_on_week_off": ["A"] * 7 + ["B"] * 7,
    "2-2-3": ["A", "A", "B", "B", "A", "A", "A", "B", "B", "A", "A", "B", "B", "B"],
    "2-2-5-5": ["A", "A", "B", "B", "A", "A", "A", "A", "A", "B", "B", "B", "B", "B"],
    "3-4-4-3": ["A", "A", "A", "B", "B", "B", "B", "A", "A", "A", "A", "B", "B", "B"],
}

PatternName = Literal[
    "week_on_week_off", "2-2-3", "2-2-5-5", "3-4-4-3", "every_other_weekend", "custom",
    "primary_with_visits",
]


class HolidayRule(BaseModel):
    """A recurring holiday that overrides the regular schedule.

    `date_kind` picks how the anchor day is computed each year:
      - fixed:        month/day (e.g. Christmas Day 12/25)
      - nth_weekday:  nth `weekday` (0=Mon) of `month`; n=-1 means last
                      (Thanksgiving = 4th Thursday of November)
      - easter:       Western Easter Sunday
    The window runs from `start_offset_days` (relative to the anchor day) at
    `start_time` for `duration_days` days, ending at `end_time`.
    """

    name: str
    date_kind: Literal["fixed", "nth_weekday", "easter"]
    month: Optional[int] = Field(None, ge=1, le=12)
    day: Optional[int] = Field(None, ge=1, le=31)
    weekday: Optional[int] = Field(None, ge=0, le=6)
    n: Optional[int] = None
    start_offset_days: int = 0
    duration_days: int = Field(1, ge=1, le=60)
    start_time: time = time(9, 0)
    end_time: time = time(18, 0)
    # Who has the child: a fixed parent, or alternating by year parity.
    assignment: Literal["A", "B", "A_even_years", "A_odd_years"]

    @model_validator(mode="after")
    def _check_fields(self):
        if self.date_kind == "fixed" and (self.month is None or self.day is None):
            raise ValueError("fixed holidays need month and day")
        if self.date_kind == "nth_weekday" and (
            self.month is None or self.weekday is None or not self.n
        ):
            raise ValueError("nth_weekday holidays need month, weekday and n")
        return self


class VisitRule(BaseModel):
    """Time the non-primary parent has, on top of a primary-parent base.

    Court orders (e.g. California FL-311) usually say "Respondent has the
    1st, 3rd and 5th weekends from Friday 6 PM to Sunday 6 PM" or "every
    Wednesday 3-7 PM". `kind`:
      - weekly:          every week (or every other week if `every_other`,
                         counted from the schedule anchor) from
                         start_weekday/start_time to end_weekday/end_time
      - month_weekends:  the weekends of each month whose start day is the
                         nth such weekday of the month, for n in `weekends`
                         (1-5); e.g. [1, 3, 5] Fridays
    """

    kind: Literal["weekly", "month_weekends"]
    parent: Parent = "B"
    start_weekday: int = Field(4, ge=0, le=6)
    start_time: time = time(18, 0)
    end_weekday: int = Field(6, ge=0, le=6)
    end_time: time = time(18, 0)
    every_other: bool = False
    weekends: List[int] = Field(default_factory=list)

    @model_validator(mode="after")
    def _check(self):
        if self.kind == "month_weekends" and (
            not self.weekends or any(n < 1 or n > 5 for n in self.weekends)
        ):
            raise ValueError("month_weekends needs weekends between 1 and 5")
        return self


class SeasonOverride(BaseModel):
    """A recurring season (e.g. summer) with its own pattern.

    From `start_month/start_day` at `exchange_time` to `end_month/end_day`
    at `exchange_time` each year, the base schedule is replaced by `pattern`
    (or `custom_cycle`) anchored on the season's first day.
    """

    name: str = "Summer"
    start_month: int = Field(..., ge=1, le=12)
    start_day: int = Field(..., ge=1, le=31)
    end_month: int = Field(..., ge=1, le=12)
    end_day: int = Field(..., ge=1, le=31)
    pattern: Literal["week_on_week_off", "2-2-3", "2-2-5-5", "3-4-4-3", "custom"] = (
        "week_on_week_off"
    )
    custom_cycle: Optional[List[Parent]] = None
    first_parent: Parent = "A"


class ScheduleRules(BaseModel):
    pattern: PatternName
    # Day 0 of the cycle. For every_other_weekend: a Friday that starts one of
    # parent B's weekends.
    anchor_date: date
    timezone: str = "America/Los_Angeles"
    # Daily custody boundary for cycle patterns ("custody day" starts here).
    exchange_time: time = time(18, 0)
    # Parent on day 0 of the cycle ("A" keeps the pattern as written).
    first_parent: Parent = "A"
    custom_cycle: Optional[List[Parent]] = None

    # every_other_weekend: parent A is primary; B has alternating weekends.
    weekend_start_weekday: int = Field(4, ge=0, le=6)  # Friday
    weekend_start_time: time = time(18, 0)
    weekend_end_weekday: int = Field(6, ge=0, le=6)  # Sunday
    weekend_end_time: time = time(18, 0)

    # primary_with_visits: first_parent is primary; these add the other
    # parent's time.
    visits: List[VisitRule] = Field(default_factory=list)

    holidays: List[HolidayRule] = Field(default_factory=list)
    seasons: List[SeasonOverride] = Field(default_factory=list)

    @field_validator("timezone")
    @classmethod
    def _valid_tz(cls, v: str) -> str:
        from zoneinfo import ZoneInfo

        ZoneInfo(v)  # raises for unknown zones
        return v

    @model_validator(mode="after")
    def _check_pattern(self):
        if self.pattern == "custom":
            if not self.custom_cycle or len(self.custom_cycle) < 2:
                raise ValueError("custom pattern needs a custom_cycle of at least 2 days")
        if self.pattern == "primary_with_visits" and not self.visits:
            raise ValueError("primary_with_visits needs at least one visit rule")
        if self.pattern == "every_other_weekend" and self.anchor_date.weekday() != self.weekend_start_weekday:
            raise ValueError("every_other_weekend anchor_date must fall on weekend_start_weekday")
        return self

    def cycle(self) -> List[Parent]:
        if self.pattern == "primary_with_visits":
            return [self.first_parent]
        base = self.custom_cycle if self.pattern == "custom" else PATTERN_CYCLES[self.pattern]
        if self.first_parent == "B":
            return ["B" if p == "A" else "A" for p in base]
        return list(base)
