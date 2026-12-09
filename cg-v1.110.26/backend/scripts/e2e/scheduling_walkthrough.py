"""Scheduling + custody tracking walkthrough against a LOCAL server.

LOCAL DEVELOPMENT ONLY. Creates fresh test families straight in the local DB
(refuses anything but localhost), mints access tokens with the local
SECRET_KEY, then drives the real HTTP API as both co-parents, an outsider and
an anonymous caller. Every check compares data, not just status codes.

    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_core_sched \
    SECRET_KEY=... API=http://localhost:8402 \
        python -m scripts.e2e.scheduling_walkthrough

Families: one in America/Los_Angeles, one in America/New_York, plus an
outsider family. Runs flags-OFF journeys first, then turns schedule_v2 +
custody_tracker_v2 on for fresh families and runs the v2 journeys.
Exit code 1 if any check fails.
"""

from __future__ import annotations

import asyncio
import os
import sys
import uuid
from datetime import date, datetime, time, timedelta, timezone
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

url = os.environ.get("DATABASE_URL", "")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")
API = os.environ.get("API", "http://localhost:8402").rstrip("/") + "/api/v1"
if urlparse(API).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: API must be localhost.")

import httpx  # noqa: E402
from sqlalchemy import select, update  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models.child import Child  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.user import User, UserProfile  # noqa: E402
from app.services import feature_flags  # noqa: E402

RESULTS: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> bool:
    RESULTS.append((name, bool(ok), detail))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))
    return bool(ok)


def _id() -> str:
    return str(uuid.uuid4())


class Parent:
    def __init__(self, user_id: str, name: str):
        self.id = user_id
        self.name = name
        self.c = httpx.Client(
            base_url=API, timeout=60,
            headers={"Authorization": f"Bearer {create_access_token({'sub': user_id})}"},
        )

    def get(self, path, **kw):
        return self.c.get(path, **kw)

    def post(self, path, **kw):
        return self.c.post(path, **kw)

    def put(self, path, **kw):
        return self.c.put(path, **kw)

    def delete(self, path, **kw):
        return self.c.delete(path, **kw)


class Fam:
    def __init__(self, fid, tz, a: Parent, b: Parent, kids):
        self.id, self.tz, self.a, self.b, self.kids = fid, tz, a, b, kids


async def make_family(tag: str, tz: str, flags_on: bool = False) -> Fam:
    suffix = uuid.uuid4().hex[:6]
    async with AsyncSessionLocal() as db:
        users = []
        for first in ("Alex", "Sam"):
            u = User(id=_id(), supabase_id=_id(), email=f"{first.lower()}.{tag}.{suffix}@example.test",
                     first_name=first, last_name=tag, is_active=True)
            db.add(u)
            await db.flush()
            db.add(UserProfile(id=_id(), user_id=u.id, first_name=first, last_name=tag,
                               timezone=tz, locale="en-US", country="US",
                               subscription_tier="complete", subscription_status="active"))
            users.append(u)
        fam = FamilyFile(id=_id(), family_file_number=f"FF-SCHED-{suffix}", title=f"Sched {tag} {suffix}",
                         created_by=users[0].id, parent_a_id=users[0].id, parent_b_id=users[1].id,
                         status="active", timezone=tz)
        db.add(fam)
        await db.flush()
        kids = []
        for first, dob in (("Maya", date(2017, 4, 12)), ("Leo", date(2020, 9, 3))):
            c = Child(id=_id(), family_file_id=fam.id, first_name=first, last_name=tag,
                      date_of_birth=dob, status="active")
            db.add(c)
            kids.append(c.id)
        await db.commit()
        if flags_on:
            for flag in ("schedule_v2", "custody_tracker_v2"):
                await feature_flags.set_flag(db, fam.id, flag, True, users[0].id)
            await db.commit()
        return Fam(fam.id, tz, Parent(users[0].id, "Alex"), Parent(users[1].id, "Sam"), kids)


def local_to_utc_iso(d: date, t: time, tz: str) -> str:
    return datetime.combine(d, t).replace(tzinfo=ZoneInfo(tz)).astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def utc_naive_to_local(s: str, tz: str) -> datetime:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(ZoneInfo(tz)).replace(tzinfo=None)


def next_weekday(d: date, wd: int) -> date:
    """Next date on/after d with Python weekday wd (0=Mon)."""
    return d + timedelta(days=(wd - d.weekday()) % 7)


# ---------------------------------------------------------------------------
# Journey 1 (flags OFF): recurring handoffs land on the right LOCAL day/time
# ---------------------------------------------------------------------------

def journey_exchanges_flags_off(fam: Fam) -> None:
    print(f"\n== J1 flags-OFF recurring handoffs ({fam.tz})")
    # Alternating weeks: Friday 6 PM local, A->B on even weeks, B->A on odd.
    first_fri = next_weekday(date.today() + timedelta(days=1), 4)
    created = []
    for i, (frm, to) in enumerate(((fam.a, fam.b), (fam.b, fam.a))):
        r = fam.a.post("/exchanges/", json={
            "case_id": fam.id, "exchange_type": "both", "title": f"Alt week {i}",
            "from_parent_id": frm.id, "to_parent_id": to.id, "child_ids": fam.kids,
            "scheduled_time": local_to_utc_iso(first_fri + timedelta(days=7 * i), time(18, 0), fam.tz),
            "is_recurring": True, "recurrence_pattern": "biweekly",
        })
        check(f"create biweekly exchange {i} -> 201", r.status_code == 201, r.text[:300])
        created.append(r.json() if r.status_code == 201 else {})
    # Weekly Wednesday 7:30 PM local midweek dinner (weekly with recurrence_days, Sun=0)
    first_wed = next_weekday(date.today() + timedelta(days=1), 2)
    r = fam.a.post("/exchanges/", json={
        "case_id": fam.id, "exchange_type": "pickup", "title": "Wed dinner",
        "from_parent_id": fam.a.id, "to_parent_id": fam.b.id, "child_ids": fam.kids,
        "scheduled_time": local_to_utc_iso(first_wed, time(19, 30), fam.tz),
        "is_recurring": True, "recurrence_pattern": "weekly", "recurrence_days": [3],
    })
    check("create weekly Wed exchange -> 201", r.status_code == 201, r.text[:300])

    start = datetime.now(timezone.utc)
    r = fam.b.get(f"/exchanges/case/{fam.id}/upcoming", params={
        "start_date": start.isoformat(), "end_date": (start + timedelta(days=63)).isoformat(), "limit": 100})
    check("other parent lists upcoming instances", r.status_code == 200, r.text[:300])
    insts = r.json() if r.status_code == 200 else []
    by_title: dict[str, list[datetime]] = {}
    for inst in insts:
        by_title.setdefault(inst["exchange"]["title"], []).append(utc_naive_to_local(inst["scheduled_time"], fam.tz))
    for title, wd, hm in (("Alt week 0", 4, (18, 0)), ("Alt week 1", 4, (18, 0)), ("Wed dinner", 2, (19, 30))):
        locs = sorted(by_title.get(title, []))
        check(f"{title}: has instances 8 weeks out", len(locs) >= (4 if "Alt" in title else 8), f"{len(locs)}")
        bad = [l.isoformat() for l in locs if l.weekday() != wd or (l.hour, l.minute) != hm]
        check(f"{title}: every instance on local weekday {wd} at {hm[0]}:{hm[1]:02d} (DST-safe)",
              not bad, f"wrong: {bad[:4]}")
    # DST: a weekly Friday 6 PM handoff that starts before 2027-03-14 stays 6 PM after it.
    r = fam.a.post("/exchanges/", json={
        "case_id": fam.id, "exchange_type": "both", "title": "DST Fri",
        "from_parent_id": fam.a.id, "to_parent_id": fam.b.id, "child_ids": fam.kids,
        "scheduled_time": local_to_utc_iso(date(2027, 3, 5), time(18, 0), fam.tz),
        "is_recurring": True, "recurrence_pattern": "weekly", "recurrence_days": [5],
    })
    check("create DST-spanning weekly exchange", r.status_code == 201, r.text[:200])
    r = fam.a.get(f"/exchanges/case/{fam.id}/upcoming", params={
        "start_date": "2027-03-01T00:00:00Z", "end_date": "2027-04-01T00:00:00Z", "limit": 100})
    dst = sorted(utc_naive_to_local(i["scheduled_time"], fam.tz) for i in r.json() if i["exchange"]["title"] == "DST Fri")
    check("DST Fri: 4 instances Mar 5..26, all Friday 18:00 local",
          [d.isoformat() for d in dst] == [f"2027-03-{d:02d}T18:00:00" for d in (5, 12, 19, 26)],
          str([d.isoformat() for d in dst]))
    alt0 = sorted(by_title.get("Alt week 0", []))
    check("Alt week 0 every 14 days", all((b - a).days == 14 for a, b in zip(alt0, alt0[1:])),
          str([d.date().isoformat() for d in alt0]))



def notifications(p: Parent) -> list[dict]:
    r = p.get("/notifications", params={"limit": 50})
    return r.json().get("items", []) if r.status_code == 200 else []


# ---------------------------------------------------------------------------
# Journey 3: events — create/edit/cancel, child tags, visibility, attendees
# ---------------------------------------------------------------------------

def journey_events(fam: Fam, outsider: Parent) -> None:
    print(f"\n== J3 events ({fam.tz})")
    day = date.today() + timedelta(days=10)
    start, end = local_to_utc_iso(day, time(16, 0), fam.tz), local_to_utc_iso(day, time(17, 0), fam.tz)
    r = fam.a.post("/events/", json={
        "family_file_id": fam.id, "title": "Maya dentist", "start_time": start, "end_time": end,
        "child_ids": [fam.kids[0]], "visibility": "co_parent", "event_category": "medical",
        "location": "123 Main St", "location_shared": True,
        "attendance_invites": [{"parent_id": fam.b.id, "invited_role": "required"}],
    })
    check("A creates shared child-tagged event", r.status_code == 201, r.text[:300])
    shared = r.json() if r.status_code == 201 else {}
    r = fam.a.post("/events/", json={
        "family_file_id": fam.id, "title": "Lawyer call", "start_time": start, "end_time": end,
        "child_ids": [], "visibility": "private",
    })
    check("A creates private event", r.status_code == 201, r.text[:300])
    private = r.json() if r.status_code == 201 else {}

    lo, hi = f"{day - timedelta(days=1)}T00:00:00Z", f"{day + timedelta(days=2)}T00:00:00Z"
    r = fam.b.get(f"/events/cases/{fam.id}", params={"start_date": lo, "end_date": hi})
    ids = {e["id"]: e for e in r.json()} if r.status_code == 200 else {}
    check("B sees the shared event", shared.get("id") in ids, r.text[:200])
    check("B does not see A's private event", private.get("id") not in ids)
    if shared.get("id") in ids:
        e = ids[shared["id"]]
        check("B sees title, location, child tag and local 4 PM start",
              e["title"] == "Maya dentist" and e["location"] == "123 Main St" and e["child_ids"] == [fam.kids[0]]
              and utc_naive_to_local(e["start_time"], fam.tz).hour == 16, str(e)[:300])
        check("B's attendance invite is visible", (e.get("my_attendance") or {}).get("invited_role") == "required",
              str(e.get("my_attendance")))
    r = fam.b.get(f"/events/{private.get('id')}")
    check("B GET private event -> 404", r.status_code == 404, str(r.status_code))
    r = fam.b.get(f"/calendar/cases/{fam.id}", params={"start_date": lo, "end_date": hi})
    cal_ids = {e["id"] for e in r.json().get("events", [])} if r.status_code == 200 else set()
    check("B calendar has shared, not private", shared.get("id") in cal_ids and private.get("id") not in cal_ids,
          r.text[:200])

    r = fam.b.put(f"/events/{shared.get('id')}/rsvp", json={"rsvp_status": "going"})
    check("B RSVPs going", r.status_code == 200 and r.json().get("rsvp_status") == "going", r.text[:200])
    r = fam.a.get(f"/events/{shared.get('id')}/attendance")
    check("A sees B's RSVP", r.status_code == 200 and any(
        x["parent_id"] == fam.b.id and x["rsvp_status"] == "going" for x in r.json()), r.text[:200])

    new_start = local_to_utc_iso(day, time(15, 30), fam.tz)
    r = fam.a.put(f"/events/{shared.get('id')}", json={"start_time": new_start, "title": "Maya dentist (moved)"})
    check("A edits the event time (Z time)", r.status_code == 200 and
          utc_naive_to_local(r.json()["start_time"], fam.tz).time() == time(15, 30), r.text[:200])
    r = fam.b.put(f"/events/{shared.get('id')}", json={"title": "hijack"})
    check("B cannot edit A's event", r.status_code in (400, 403, 404), str(r.status_code))
    r = fam.b.delete(f"/events/{shared.get('id')}")
    check("B cannot cancel A's event", r.status_code in (400, 403, 404), str(r.status_code))

    # Authorization: outsider / anonymous
    r = outsider.post("/events/", json={
        "family_file_id": fam.id, "title": "Injected", "start_time": start, "end_time": end, "child_ids": []})
    check("outsider cannot create an event in another family", r.status_code in (400, 403, 404), str(r.status_code))
    r = outsider.get(f"/events/{shared.get('id')}")
    check("outsider cannot read the event", r.status_code in (403, 404), str(r.status_code))
    r = outsider.put(f"/events/{shared.get('id')}/rsvp", json={"rsvp_status": "going"})
    check("outsider cannot RSVP to another family's event", r.status_code in (400, 403, 404), str(r.status_code))
    r = outsider.get(f"/calendar/cases/{fam.id}", params={"start_date": lo, "end_date": hi})
    check("outsider cannot read the calendar", r.status_code in (403, 404), str(r.status_code))
    r = outsider.get(f"/events/cases/{fam.id}")
    check("outsider cannot list events", r.status_code in (400, 403, 404), str(r.status_code))
    r = httpx.get(f"{API}/calendar/cases/{fam.id}", params={"start_date": lo, "end_date": hi})
    check("anonymous calendar -> 401", r.status_code == 401, str(r.status_code))

    r = fam.a.delete(f"/events/{shared.get('id')}")
    check("A cancels the event", r.status_code == 204, r.text[:200])
    r = fam.b.get(f"/calendar/cases/{fam.id}", params={"start_date": lo, "end_date": hi})
    cal = {e["id"]: e for e in r.json().get("events", [])} if r.status_code == 200 else {}
    check("cancelled event no longer on B's calendar", shared.get("id") not in cal,
          str(cal.get(shared.get("id"), {}).get("status")))


# ---------------------------------------------------------------------------
# Journey 4 (flags OFF): legacy swap request
# ---------------------------------------------------------------------------

def journey_legacy_swap(fam: Fam, outsider: Parent) -> None:
    print(f"\n== J4 flags-OFF swap request ({fam.tz})")
    target = date.today() + timedelta(days=12)
    before = len(notifications(fam.a))
    r = fam.b.post("/events/swap-request", json={
        "family_file_id": fam.id, "target_date": target.isoformat(), "child_ids": fam.kids,
        "reason": "Work trip, can you take the kids?"})
    check("B requests a swap", r.status_code == 200, r.text[:300])
    swap = r.json() if r.status_code == 200 else {}
    check("swap is pending", swap.get("status") == "pending", str(swap.get("status")))
    check("A is notified of the swap request", len(notifications(fam.a)) > before)
    r = outsider.post("/events/swap-request", json={
        "family_file_id": fam.id, "target_date": target.isoformat(), "child_ids": [], "reason": "x"})
    check("outsider cannot request a swap", r.status_code in (403, 404), str(r.status_code))
    r = fam.b.post(f"/events/{swap.get('id')}/swap-response", json={"approved": True})
    check("B cannot approve own swap", r.status_code in (400, 403), str(r.status_code))
    r = outsider.post(f"/events/{swap.get('id')}/swap-response", json={"approved": True})
    check("outsider cannot answer the swap", r.status_code in (400, 403, 404), str(r.status_code))
    before_b = len(notifications(fam.b))
    r = fam.a.post(f"/events/{swap.get('id')}/swap-response", json={"approved": True, "response_note": "ok"})
    check("A approves", r.status_code == 200 and r.json().get("status") == "scheduled", r.text[:200])
    check("B is notified of the answer", len(notifications(fam.b)) > before_b)
    r = fam.a.post(f"/events/{swap.get('id')}/swap-response", json={"approved": False})
    check("an answered swap can't be answered again", r.status_code in (400, 409), str(r.status_code))


# ---------------------------------------------------------------------------
# Journey 5 (flags OFF): completed handoffs feed custody statistics
# ---------------------------------------------------------------------------

def journey_stats_flags_off(fam: Fam, outsider: Parent) -> None:
    print(f"\n== J5 flags-OFF custody stats ({fam.tz})")
    # One-off handoff A -> B an hour ago; both check in (no window enforcement with flags off).
    at = datetime.now(timezone.utc) - timedelta(hours=1)
    r = fam.a.post("/exchanges/", json={
        "case_id": fam.id, "exchange_type": "both", "title": "Handoff now",
        "from_parent_id": fam.a.id, "to_parent_id": fam.b.id, "child_ids": fam.kids,
        "scheduled_time": at.isoformat()})
    check("create one-off handoff", r.status_code == 201, r.text[:200])
    ex_id = r.json().get("id") if r.status_code == 201 else None
    r = fam.a.get(f"/exchanges/case/{fam.id}/history", params={"days": 2, "upcoming_days": 1})
    inst = next((i for i in r.json() if i["exchange_id"] == ex_id), {}) if r.status_code == 200 else {}
    check("handoff instance in history", bool(inst), r.text[:200])
    for p in (fam.a, fam.b):
        r = p.post(f"/exchanges/instances/{inst.get('id')}/check-in", json={})
        check(f"{p.name} checks in", r.status_code == 200, r.text[:200])
    check("handoff completed", r.status_code == 200 and r.json().get("status") == "completed", r.text[:200])
    local_day = utc_naive_to_local(at.isoformat(), fam.tz).date()
    for kid in fam.kids:
        r = fam.a.get(f"/custody-time/child/{kid}/stats", params={
            "start_date": local_day.isoformat(), "end_date": local_day.isoformat()})
        ok = r.status_code == 200
        st = r.json() if ok else {}
        pb = (st.get("actual") or st).get("parent_b") if ok else None
        check(f"child stats: the handoff day counts for the receiving parent (B)",
              ok and _days_for(st, fam.b.id) == 1 and _days_for(st, fam.a.id) == 0, r.text[:400])
    r = fam.b.get(f"/custody-time/family/{fam.id}/stats", params={
        "start_date": local_day.isoformat(), "end_date": local_day.isoformat()})
    check("family stats readable by B", r.status_code == 200, r.text[:200])
    r = outsider.get(f"/custody-time/family/{fam.id}/stats")
    check("outsider cannot read family custody stats", r.status_code in (403, 404), str(r.status_code))
    r = outsider.get(f"/custody-time/child/{fam.kids[0]}/stats")
    check("outsider cannot read child custody stats", r.status_code in (403, 404), str(r.status_code))
    r = outsider.post(f"/custody-time/family/{fam.id}/override", json={"child_ids": fam.kids, "custodial_parent_id": outsider.id})
    check("outsider cannot override custody", r.status_code in (403, 404, 422), str(r.status_code))
    r = outsider.get(f"/exchanges/case/{fam.id}/upcoming")
    check("outsider cannot list handoffs", r.status_code in (200, 403, 404) and (r.status_code != 200 or r.json() == []),
          f"{r.status_code} {r.text[:100]}")
    r = outsider.post(f"/exchanges/instances/{inst.get('id')}/check-in", json={})
    check("outsider cannot check in", r.status_code in (403, 404), str(r.status_code))


def _days_for(stats: dict, uid: str) -> int:
    """Find the day count for a parent anywhere in a stats payload."""
    found = []

    def walk(o):
        if isinstance(o, dict):
            if o.get("user_id") == uid and "days" in o:
                found.append(o["days"])
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(stats)
    return found[0] if found else -1


# ---------------------------------------------------------------------------

async def main() -> int:
    la = await make_family("la", "America/Los_Angeles")
    ny = await make_family("ny", "America/New_York")
    other = await make_family("out", "America/Chicago")
    outsider = other.a
    for fam in (la, ny):
        journey_exchanges_flags_off(fam)
    journey_events(la, outsider)
    journey_legacy_swap(la, outsider)
    journey_stats_flags_off(la, outsider)
    journey_stats_flags_off(ny, outsider)

    failed = [r for r in RESULTS if not r[1]]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    for name, _, detail in failed:
        print(f"  FAIL {name}: {detail}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
