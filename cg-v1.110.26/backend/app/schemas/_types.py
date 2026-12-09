"""Shared Pydantic field types.

The persistence layer stores all timestamps as *naive UTC* (SQLAlchemy
``DateTime`` columns without ``timezone=True``, populated from
``datetime.utcnow()``, and compared against naive ``datetime.utcnow()`` in
model properties such as ``Obligation.is_overdue``).

Clients — including any browser that serializes a ``Date`` to ISO 8601 with a
``Z`` / offset suffix — send *timezone-aware* datetimes. Inserting a tz-aware
value into a ``timestamp without time zone`` column raises asyncpg
``DataError``, and mixing it into naive comparisons raises ``TypeError``. This
was a 100% failure on event/obligation creation from any tz-aware caller.

``NaiveUTCDatetime`` normalizes an incoming datetime to naive UTC at the API
boundary, matching the storage convention without a risky column-type
migration across dozens of tables.
"""

from datetime import datetime, timezone
from typing import Annotated

from pydantic import AfterValidator, PlainSerializer


def to_naive_utc(value: datetime) -> datetime:
    """Coerce a tz-aware datetime to naive UTC; pass naive datetimes through."""
    if isinstance(value, datetime) and value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


# Use on request/input datetime fields that land in naive DateTime columns.
NaiveUTCDatetime = Annotated[datetime, AfterValidator(to_naive_utc)]


def to_utc_iso(value: datetime) -> str:
    """ISO 8601 with an explicit UTC 'Z'. Naive values are UTC (storage convention)."""
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value.isoformat() + "Z"


# Use on response datetime fields read by browsers. Without the 'Z' a naive
# "2026-12-13T01:00:00" is parsed by JS as LOCAL time, so a 5 PM PT handoff
# showed at 1 AM the next day.
UTCDatetime = Annotated[datetime, PlainSerializer(to_utc_iso, return_type=str, when_used="json")]
