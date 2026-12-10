"""A settable clock for in-process simulations (LOCAL TESTING ONLY).

Replaces the `datetime` / `date` names inside already-imported `app.*`
modules with subclasses whose now()/utcnow()/today() read a simulated
instant, so the real services and endpoints run as if it were that moment
(the nightly roller, check-in windows, "tonight", the tracker's past/future
line...). Like freezegun, but scoped to the app's own modules and without a
new dependency. `isinstance(x, datetime)` keeps working for real datetimes.

app.core.security is left alone: JWTs are signed and checked on the real
clock (PyJWT validates `iat` against real time).
"""

from __future__ import annotations

import datetime as _dt
import sys
from typing import Optional

_real_datetime = _dt.datetime
_real_date = _dt.date

_NOW: Optional[_real_datetime] = None  # naive UTC
_SKIP = {"app.core.security"}


class _DateMeta(type(_real_date)):
    def __instancecheck__(cls, obj):
        return isinstance(obj, _real_date)


class _DatetimeMeta(type(_real_datetime)):
    def __instancecheck__(cls, obj):
        return isinstance(obj, _real_datetime)


def _now() -> _real_datetime:
    return _NOW if _NOW is not None else _real_datetime.utcnow()


class FakeDate(_real_date, metaclass=_DateMeta):
    @classmethod
    def today(cls):
        return _now().date()


class FakeDatetime(_real_datetime, metaclass=_DatetimeMeta):
    @classmethod
    def utcnow(cls):
        return _now()

    @classmethod
    def now(cls, tz=None):
        n = _now()
        if tz is None:
            return n  # servers run in UTC
        return n.replace(tzinfo=_dt.timezone.utc).astimezone(tz)

    @classmethod
    def today(cls):
        return _now()


_patched: set = set()


def _patch_modules() -> None:
    for name, mod in list(sys.modules.items()):
        if mod is None or name in _patched or name in _SKIP:
            continue
        if not (name == "app" or name.startswith("app.")):
            continue
        d = getattr(mod, "__dict__", {})
        for attr, val in list(d.items()):
            if val is _real_datetime:
                setattr(mod, attr, FakeDatetime)
            elif val is _real_date:
                setattr(mod, attr, FakeDate)
        _patched.add(name)


def set_now(utc_naive: _real_datetime) -> None:
    """Move the simulated clock (naive UTC). Also patches newly loaded modules."""
    global _NOW
    _NOW = _real_datetime(*utc_naive.timetuple()[:6], utc_naive.microsecond)
    _patch_modules()


def now() -> _real_datetime:
    return _now()
