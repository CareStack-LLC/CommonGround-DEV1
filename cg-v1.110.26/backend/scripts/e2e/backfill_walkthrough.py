"""v1 -> v2 switch-over walkthrough against a LOCAL server (LOCAL ONLY).

Seeds families the v1 way through the real API with schedule_v2 OFF:
  * agreement families (week-on/week-off, 2-2-3, every other weekend), legacy
    activation; one handoff checked in by both parents (completed history);
  * a family with no agreement and hand-typed alternating Friday handoffs;
  * a family with one irregular weekly handoff (can't be a rotation).
Then removes the flag overrides (= the new default ON) and checks:
  * scripts/backfill_schedule_v2 dry run writes nothing;
  * the first calendar / tracker visit backfills (lazy path) for some families,
    the script --apply does the rest;
  * every handoff the family had coming is still on the calendar at the same
    time, nothing is duplicated, completed history is untouched, the tracker
    has a planned parent every night from today on, and a second run is a no-op.

    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_gap_sched \
    SECRET_KEY=... API=http://localhost:8501 python -m scripts.e2e.backfill_walkthrough
"""

from __future__ import annotations

import asyncio
import os
import subprocess
import sys
from collections import Counter
from datetime import date, datetime, time, timedelta

from sqlalchemy import delete, select

from scripts.e2e.scheduling_walkthrough import (
    RESULTS, _fresh_session, check, local_to_utc_iso, make_family, next_weekday, seed_agreement, utc_naive_to_local,
)


def upcoming(fam, days=35):
    now = datetime.utcnow()
    r = fam.a.get(f"/exchanges/case/{fam.id}/upcoming", params={
        "start_date": now.isoformat() + "Z", "end_date": (now + timedelta(days=days)).isoformat() + "Z", "limit": 100})
    return r.json() if r.status_code == 200 else []


def calendar_times(fam, days=35):
    now = datetime.utcnow()
    r = fam.b.get(f"/calendar/cases/{fam.id}", params={
        "start_date": now.isoformat() + "Z", "end_date": (now + timedelta(days=days)).isoformat() + "Z"})
    return [x["scheduled_time"] for x in r.json().get("exchanges", [])] if r.status_code == 200 else None


async def clear_flags(fid):
    from app.models.family_feature_flag import FamilyFeatureFlag

    async with _fresh_session() as db:
        await db.execute(delete(FamilyFeatureFlag).where(FamilyFeatureFlag.family_file_id == fid))
        await db.commit()


async def statuses(fid):
    from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance

    async with _fresh_session() as db:
        rows = (await db.execute(select(CustodyExchangeInstance.id, CustodyExchangeInstance.status)
                                 .join(CustodyExchange).where(CustodyExchange.family_file_id == fid))).all()
    return dict(rows)


def norm(ts):
    return ts.replace("Z", "").split("+")[0][:19]


def run_script(*args):
    out = subprocess.run([sys.executable, "-m", "scripts.backfill_schedule_v2", *args], capture_output=True,
                         text=True, env=os.environ)
    return out.returncode, out.stdout


async def main() -> int:
    fams = {}
    for tag, tz in (("bf-wowo", "America/Los_Angeles"), ("bf-223", "America/New_York"),
                    ("bf-eow", "America/Chicago"), ("bf-manual", "America/Phoenix"), ("bf-odd", "Pacific/Honolulu")):
        fams[tag] = await make_family(tag, tz)  # flags explicitly OFF = a v1 family

    def setup():
        for tag, pattern, day in (("bf-wowo", "week_on_week_off", "Wednesday"), ("bf-223", "2-2-3", "Monday"),
                                  ("bf-eow", "every_other_weekend", "Friday")):
            f = fams[tag]
            ag = asyncio.run(seed_agreement(f, pattern, day, "6:00 PM"))
            for p in (f.a, f.b):
                r = p.post(f"/agreements/{ag}/approve", json={"disclaimer_accepted": True})
            check(f"{tag}: legacy activation", r.status_code == 200 and r.json().get("auto_activated"), r.text[:200])
        f = fams["bf-manual"]
        fri = next_weekday(date.today() + timedelta(days=1), 4)
        for i, (frm, to) in enumerate(((f.a, f.b), (f.b, f.a))):
            r = f.a.post("/exchanges/", json={
                "case_id": f.id, "exchange_type": "both", "title": f"Alt week {i}", "from_parent_id": frm.id,
                "to_parent_id": to.id, "child_ids": f.kids, "is_recurring": True, "recurrence_pattern": "biweekly",
                "scheduled_time": local_to_utc_iso(fri + timedelta(days=7 * i), time(18), f.tz)})
            check(f"bf-manual: handoff series {i}", r.status_code == 201, r.text[:200])
        f = fams["bf-odd"]
        r = f.a.post("/exchanges/", json={
            "case_id": f.id, "exchange_type": "pickup", "title": "Wed dinner", "from_parent_id": f.a.id,
            "to_parent_id": f.b.id, "child_ids": f.kids, "is_recurring": True, "recurrence_pattern": "weekly",
            "recurrence_days": [3], "scheduled_time": local_to_utc_iso(next_weekday(date.today(), 2), time(17), f.tz)})
        check("bf-odd: irregular weekly handoff", r.status_code == 201, r.text[:200])

    await asyncio.to_thread(setup)
    before = {tag: sorted(norm(i["scheduled_time"]) for i in await asyncio.to_thread(upcoming, f))
              for tag, f in fams.items()}
    for tag, f in fams.items():
        check(f"{tag}: has upcoming v1 handoffs", len(before[tag]) >= 2, str(len(before[tag])))
    status_before = {tag: await statuses(f.id) for tag, f in fams.items()}

    for f in fams.values():
        await clear_flags(f.id)

    code, out = await asyncio.to_thread(run_script)
    ours = [ln for ln in out.splitlines() if any(f.id in ln for f in fams.values())]
    check("dry run: our 4 derivable families would be backfilled",
          sum("would_backfill" in ln for ln in ours) == 4, "\n".join(ours)[:800])
    check("dry run: the irregular one is skipped with a reason",
          any(fams["bf-odd"].id in ln and "skipped" in ln and "alternate" in ln for ln in ours), "\n".join(ours)[:800])
    for tag, f in fams.items():
        after_dry = sorted(norm(i["scheduled_time"]) for i in await asyncio.to_thread(upcoming, f))
        check(f"{tag}: dry run changed nothing", after_dry == before[tag])

    # Lazy path: the calendar visit backfills wowo + manual; the script does the rest.
    for tag in ("bf-wowo", "bf-manual"):
        await asyncio.to_thread(calendar_times, fams[tag])
    code, out = await asyncio.to_thread(run_script, "--apply")
    check("backfill --apply exit 0", code == 0, out[-400:])
    ours = {f_tag: next((ln for ln in out.splitlines() if f.id in ln), "") for f_tag, f in fams.items()}
    check("lazy path already did wowo + manual", "already" in ours["bf-wowo"] and "already" in ours["bf-manual"],
          str(ours)[:600])
    check("script backfilled 223 + eow", "backfilled" in ours["bf-223"] and "backfilled" in ours["bf-eow"],
          str(ours)[:600])

    for tag, f in fams.items():
        cal = await asyncio.to_thread(calendar_times, f, 35)
        times = [norm(t) for t in cal or []]
        dup = [t for t, n in Counter(times).items() if n > 1]
        check(f"{tag}: calendar has no duplicate handoffs", cal is not None and not dup, str(dup[:3]))
        kept = [t for t in before[tag] if t in times]
        check(f"{tag}: every v1 handoff still on the calendar at the same time", kept == before[tag],
              f"missing {[t for t in before[tag] if t not in times][:4]}")
        st = await statuses(f.id)
        changed = [i for i, s in status_before[tag].items() if s == "completed" and st.get(i) != "completed"]
        check(f"{tag}: completed history untouched", not changed, str(changed[:3]))
        today = datetime.now().date()
        r = f.a.get(f"/schedule-v2/family-files/{f.id}/custody-days",
                    params={"start": today.isoformat(), "end": (today + timedelta(days=28)).isoformat()})
        days = r.json().get("days", []) if r.status_code == 200 else []
        if tag == "bf-odd":
            check("bf-odd: left on its own handoffs (no plan invented)",
                  r.status_code == 200 and not any(d["planned_parent_id"] for d in days))
        else:
            check(f"{tag}: tracker has a planned parent every night for 4 weeks",
                  len(days) == 28 and all(d["planned_parent_id"] for d in days), r.text[:200])
    code, out = await asyncio.to_thread(run_script, "--apply")
    check("second --apply is a no-op for our families",
          all(("already" in ln or "skipped" in ln) for ln in out.splitlines() if any(f.id in ln for f in fams.values())))

    failed = [x for x in RESULTS if not x[1]]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    for name, _, detail in failed:
        print(f"  FAIL {name}: {detail}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
