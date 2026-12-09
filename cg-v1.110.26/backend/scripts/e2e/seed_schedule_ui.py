"""Seed two LOCAL families for the schedule UI spec (frontend/e2e/schedule).

Prints one JSON line: refresh tokens for each family's parent A plus what
the calendar should show. LOCAL ONLY (same guards as scheduling_walkthrough).

    DATABASE_URL=... SECRET_KEY=... API=http://localhost:8402 \
        python -m scripts.e2e.seed_schedule_ui
"""

import asyncio
import json

from app.core.security import create_refresh_token
from scripts.e2e.scheduling_walkthrough import (
    asyncio as _a, date, local_to_utc_iso, make_family, next_weekday, seed_agreement, time, timedelta,
)


async def main() -> None:
    off = await make_family("ui-off", "America/Los_Angeles")
    on = await make_family("ui-on", "America/Los_Angeles", flags_on=True)

    def setup():
        fri = next_weekday(date.today() + timedelta(days=1), 4)
        r = off.a.post("/exchanges/", json={
            "case_id": off.id, "exchange_type": "both", "title": "Friday handoff",
            "from_parent_id": off.a.id, "to_parent_id": off.b.id, "child_ids": off.kids,
            "scheduled_time": local_to_utc_iso(fri, time(18, 0), off.tz),
            "is_recurring": True, "recurrence_pattern": "weekly", "recurrence_days": [5]})
        r.raise_for_status()
        ag = _a.run(seed_agreement(on, "2-2-3", "Monday", "6:00 PM"))
        for p in (on.a, on.b):
            p.post(f"/agreements/{ag}/approve", json={"disclaimer_accepted": True}).raise_for_status()
        rules = on.a.post(f"/schedule-v2/agreements/{ag}/preview", params={"days": 7}).json()["rules"]
        return fri, rules

    fri, rules = await asyncio.to_thread(setup)
    print(json.dumps({
        "off": {"family_id": off.id, "refresh_token": create_refresh_token({"sub": off.a.id}),
                "handoff_friday": fri.isoformat(), "other_parent_id": off.b.id},
        "on": {"family_id": on.id, "refresh_token": create_refresh_token({"sub": on.a.id}),
               "anchor_date": rules["anchor_date"], "pattern": rules["pattern"]},
    }))


if __name__ == "__main__":
    asyncio.run(main())
