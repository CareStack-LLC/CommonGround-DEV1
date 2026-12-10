"""Seed LOCAL families for the schedule UI spec (frontend/e2e/schedule).

Prints one JSON line: refresh tokens for each family's parent A plus what
the calendar should show. LOCAL ONLY (same guards as scheduling_walkthrough).

    DATABASE_URL=... SECRET_KEY=... API=http://localhost:8402 \
        python -m scripts.e2e.seed_schedule_ui

Families:
  off     Los Angeles, schedule_v2 turned OFF by an admin (legacy path)
  on      Los Angeles, v2 (the default), 2-2-3 Mondays 6 PM
  on_ny   New York,    v2 (the default), week-on/week-off Sundays 7:30 PM
  legacy  Chicago, made the v1 way (flags off at activation), then switched to
          the default: the schedule page must backfill it on first visit and
          keep the handoffs it already had.
"""

import asyncio
import json

from sqlalchemy import delete

from app.core.security import create_refresh_token
from scripts.e2e.scheduling_walkthrough import (
    _fresh_session, asyncio as _a, date, datetime, local_to_utc_iso, make_family, next_weekday, seed_agreement,
    time, timedelta, utc_naive_to_local,
)


def _approve(fam, ag):
    for p in (fam.a, fam.b):
        p.post(f"/agreements/{ag}/approve", json={"disclaimer_accepted": True}).raise_for_status()


def _handoffs(fam, days=21):
    start = datetime.utcnow()
    r = fam.a.get(f"/exchanges/case/{fam.id}/upcoming", params={
        "start_date": start.isoformat() + "Z", "end_date": (start + timedelta(days=days)).isoformat() + "Z",
        "limit": 50})
    r.raise_for_status()
    return [utc_naive_to_local(i["scheduled_time"], fam.tz).isoformat() for i in r.json()]


async def _clear_flags(fam_id):
    from app.models.family_feature_flag import FamilyFeatureFlag

    async with _fresh_session() as db:
        await db.execute(delete(FamilyFeatureFlag).where(FamilyFeatureFlag.family_file_id == fam_id))
        await db.commit()


async def main() -> None:
    off = await make_family("ui-off", "America/Los_Angeles")
    on = await make_family("ui-on", "America/Los_Angeles", flags_on=True)
    ny = await make_family("ui-ny", "America/New_York", flags_on=True)
    legacy = await make_family("ui-legacy", "America/Chicago")

    def setup():
        fri = next_weekday(date.today() + timedelta(days=1), 4)
        r = off.a.post("/exchanges/", json={
            "case_id": off.id, "exchange_type": "both", "title": "Friday handoff",
            "from_parent_id": off.a.id, "to_parent_id": off.b.id, "child_ids": off.kids,
            "scheduled_time": local_to_utc_iso(fri, time(18, 0), off.tz),
            "is_recurring": True, "recurrence_pattern": "weekly", "recurrence_days": [5]})
        r.raise_for_status()
        out = {}
        for fam, pattern, day, at in ((on, "2-2-3", "Monday", "6:00 PM"),
                                      (ny, "week_on_week_off", "Sunday", "7:30 PM")):
            ag = _a.run(seed_agreement(fam, pattern, day, at))
            _approve(fam, ag)
            rules = fam.a.post(f"/schedule-v2/agreements/{ag}/preview", params={"days": 7}).json()["rules"]
            out[fam.id] = (rules, _handoffs(fam))
        ag = _a.run(seed_agreement(legacy, "week_on_week_off", "Monday", "6:00 PM"))
        _approve(legacy, ag)  # legacy activation (flags off)
        legacy_handoffs = _handoffs(legacy, 35)
        _a.run(_clear_flags(legacy.id))  # now on the default (v2) - not yet backfilled
        return fri, out, legacy_handoffs

    fri, out, legacy_handoffs = await asyncio.to_thread(setup)
    on_rules, on_handoffs = out[on.id]
    ny_rules, ny_handoffs = out[ny.id]
    print(json.dumps({
        "off": {"family_id": off.id, "refresh_token": create_refresh_token({"sub": off.a.id}),
                "handoff_friday": fri.isoformat(), "other_parent_id": off.b.id},
        "on": {"family_id": on.id, "refresh_token": create_refresh_token({"sub": on.a.id}),
               "anchor_date": on_rules["anchor_date"], "pattern": on_rules["pattern"], "handoffs": on_handoffs},
        "on_ny": {"family_id": ny.id, "refresh_token": create_refresh_token({"sub": ny.a.id}),
                  "anchor_date": ny_rules["anchor_date"], "pattern": ny_rules["pattern"], "handoffs": ny_handoffs},
        "legacy": {"family_id": legacy.id, "refresh_token": create_refresh_token({"sub": legacy.a.id}),
                   "handoffs": legacy_handoffs},
    }))


if __name__ == "__main__":
    asyncio.run(main())
