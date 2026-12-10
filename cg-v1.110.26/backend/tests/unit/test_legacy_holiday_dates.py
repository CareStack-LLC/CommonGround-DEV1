"""Legacy (schedule_v2 off) holiday events land on the real dates, in local time.

The flags-off path is still reachable (an admin turns schedule_v2 off for a
family, or a plan without automatic scheduling). It used guessed dates:
Easter was always April 1, Thanksgiving always Nov 25, Mother's Day May 10,
and 9:00 "UTC" put Hawaii's holidays on the evening before.
"""

from datetime import date, datetime

import pytest

from app.services.agreement_activation import AgreementActivationService, _local_to_utc
from scripts.e2e.schedule_oracle import easter_sunday, nth_weekday


@pytest.mark.parametrize("year", [2026, 2027, 2028, 2029, 2030, 2031])
def test_real_holiday_dates(year):
    svc = AgreementActivationService(db=None)
    d = lambda name: svc._get_holiday_date(name, year)  # noqa: E731
    assert d("Easter").date() == easter_sunday(year)
    assert d("Thanksgiving").date() == nth_weekday(year, 11, 3, 4)
    assert d("Mother's Day").date() == nth_weekday(year, 5, 6, 2)
    assert d("Father's Day").date() == nth_weekday(year, 6, 6, 3)
    assert d("Memorial Day").date() == nth_weekday(year, 5, 0, -1)
    assert d("Labor Day").date() == nth_weekday(year, 9, 0, 1)
    assert d("Christmas Eve") == datetime(year, 12, 24, 17)
    assert d("Christmas") == datetime(year, 12, 25, 9)
    assert d("New Year's Eve").date() == date(year, 12, 31)
    assert d("New Year").date() == date(year, 1, 1)
    # School breaks have no fixed date: not guessed.
    for name in ("Spring Break", "Winter Break", "Summer Break"):
        assert d(name) is None


def test_local_time_is_converted_to_utc():
    # 9 AM Christmas Day in Honolulu is 7 PM UTC the same day (not the 24th).
    assert _local_to_utc(datetime(2027, 12, 25, 9), "Pacific/Honolulu") == datetime(2027, 12, 25, 19)
