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


def _fresh_session():
    """A session on a pool-less engine, safe to use from any event loop/thread."""
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import NullPool

    return async_sessionmaker(create_async_engine(url, poolclass=NullPool), expire_on_commit=False)()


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
        # schedule_v2 / custody_tracker_v2 default ON since the closed beta;
        # flags_on=False is a family an admin switched back to the legacy path.
        for flag in ("schedule_v2", "custody_tracker_v2"):
            await feature_flags.set_flag(db, fam.id, flag, flags_on, users[0].id)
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
        check("event times are sent as UTC with Z", e["start_time"].endswith("Z"), e["start_time"])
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
# Flags ON (schedule_v2 + custody_tracker_v2)
# ---------------------------------------------------------------------------

# Written out independently of app.services.schedule_engine.rules.
CYCLES = {
    "2-2-3": "AABBAAABBAABBB",
    "week_on_week_off": "AAAAAAABBBBBBB",
}


async def seed_agreement(fam: Fam, pattern: str, day: str, at: str) -> str:
    from app.models.agreement import Agreement, AgreementSection

    async with _fresh_session() as db:
        ag = Agreement(id=_id(), family_file_id=fam.id, title=f"SCA {pattern}", status="pending_approval",
                       agreement_version="v2_standard")
        db.add(ag)
        db.add(AgreementSection(
            id=_id(), agreement_id=ag.id, section_number="3", section_title="Parenting Time",
            section_type="parenting_time", content="", display_order=3,
            structured_data={"schedule_pattern": pattern, "transition_day": day,
                             "transition_time": at, "primary_residence": "equal"}))
        await db.commit()
        return ag.id


def expected_parent(fam: Fam, rules: dict, d: date) -> str:
    """Who has the children overnight (11 PM local) on local day d."""
    cyc = CYCLES[rules["pattern"]]
    if rules.get("first_parent") == "B":
        cyc = cyc.translate(str.maketrans("AB", "BA"))
    anchor = date.fromisoformat(rules["anchor_date"])
    ex_h, ex_m = map(int, rules["exchange_time"].split(":")[:2])
    assert (ex_h, ex_m) < (23, 0)
    who = cyc[(d - anchor).days % len(cyc)]
    return fam.a.id if who == "A" else fam.b.id


def local_today(tz: str) -> date:
    return datetime.now(ZoneInfo(tz)).date()


def journey_v2_schedule(fam: Fam, pattern: str, outsider: Parent) -> dict:
    print(f"\n== J1/J2 v2 agreement-derived {pattern} ({fam.tz})")
    ag_id = asyncio.run(seed_agreement(fam, pattern, "Monday", "6:00 PM"))
    r1 = fam.a.post(f"/agreements/{ag_id}/approve", json={"disclaimer_accepted": True})
    r2 = fam.b.post(f"/agreements/{ag_id}/approve", json={"disclaimer_accepted": True})
    check("both parents approve; agreement activates", r1.status_code == 200 and r2.status_code == 200
          and r2.json().get("auto_activated") is True, f"{r1.text[:150]} | {r2.text[:300]}")
    det = (r2.json() if r2.status_code == 200 else {}).get("activation_details") or {}
    check("activation created handoffs, no errors", (det.get("exchanges_created") or 0) > 0 and not det.get("errors"),
          str(det)[:300])
    r = fam.a.post(f"/schedule-v2/agreements/{ag_id}/preview", params={"days": 7})
    rules = r.json().get("rules", {}) if r.status_code == 200 else {}
    check("preview returns stored rules", r.status_code == 200 and r.json().get("rules_origin") == "stored"
          and rules.get("pattern") == pattern and rules.get("timezone") == fam.tz, r.text[:300])
    check("anchor is a Monday", rules and date.fromisoformat(rules["anchor_date"]).weekday() == 0, str(rules)[:200])

    today = local_today(fam.tz)
    start, end = today, today + timedelta(days=63)
    r = fam.b.get(f"/schedule-v2/family-files/{fam.id}/custody-days",
                  params={"start": start.isoformat(), "end": end.isoformat()})
    check("custody-days 200", r.status_code == 200, r.text[:300])
    days = r.json().get("days", []) if r.status_code == 200 else []
    anchor = date.fromisoformat(rules.get("anchor_date", today.isoformat()))
    wrong = [(d["day"], d["planned_parent_id"] == fam.a.id) for d in days
             if date.fromisoformat(d["day"]) >= anchor
             and d["planned_parent_id"] != expected_parent(fam, rules, date.fromisoformat(d["day"]))]
    check("planned parent each night matches the pattern for 9 weeks", days and not wrong, str(wrong[:5]))
    covered = [d for d in days if date.fromisoformat(d["day"]) >= anchor]
    exp_a = sum(1 for d in covered if expected_parent(fam, rules, date.fromisoformat(d["day"])) == fam.a.id)
    po = r.json().get("planned_overnights", {}) if r.status_code == 200 else {}
    check("planned overnights add up (A count)", po.get(fam.a.id, 0) >= exp_a, f"{po} vs A>={exp_a}")

    # Handoffs: 6 PM local, direction matches who has the kids before/after.
    r = fam.a.get(f"/exchanges/case/{fam.id}/upcoming", params={
        "start_date": f"{today}T00:00:00Z", "end_date": f"{today + timedelta(days=60)}T00:00:00Z", "limit": 100})
    insts = r.json() if r.status_code == 200 else []
    check("handoffs listed", len(insts) >= 8, f"{r.status_code} {len(insts)}")
    bad = []
    for i in insts:
        lt = utc_naive_to_local(i["scheduled_time"], fam.tz)
        before = expected_parent(fam, rules, lt.date() - timedelta(days=1))
        after = expected_parent(fam, rules, lt.date())
        ex = i["exchange"]
        if lt.time() != time(18, 0) or before == after or ex.get("from_parent_id") not in (None, before) \
                or ex.get("to_parent_id") not in (None, after):
            bad.append((lt.isoformat(), ex.get("from_parent_id") == fam.a.id))
    check("every handoff at 6 PM local, on a change day, right direction", not bad, str(bad[:4]))

    # Authorization
    for path in (f"/schedule-v2/family-files/{fam.id}/custody-days?start={start}&end={end}",
                 f"/schedule-v2/family-files/{fam.id}/intervals?start={start}&end={end}",
                 f"/schedule-v2/family-files/{fam.id}/change-requests",
                 f"/schedule-v2/family-files/{fam.id}/calendar-feed"):
        r = outsider.get(path)
        check(f"outsider blocked: {path.split('?')[0].rsplit('/', 1)[-1]}", r.status_code in (403, 404), str(r.status_code))
        r = httpx.get(API + path)
        check(f"anonymous blocked: {path.split('?')[0].rsplit('/', 1)[-1]}", r.status_code == 401, str(r.status_code))
    r = outsider.post(f"/schedule-v2/agreements/{ag_id}/preview")
    check("outsider cannot preview the agreement", r.status_code in (403, 404), str(r.status_code))
    return rules


def journey_v2_changes(fam: Fam, rules: dict, outsider: Parent) -> None:
    print(f"\n== J4/J5 v2 change requests + tracker ({fam.tz})")
    today = local_today(fam.tz)
    anchor = date.fromisoformat(rules["anchor_date"])
    # Find a night >= 7 days out that A has; B asks to have the kids then.
    d = next(x for x in (today + timedelta(days=k) for k in range(7, 40))
             if x >= anchor and expected_parent(fam, rules, x) == fam.a.id)
    before_a = len(notifications(fam.a))
    r = fam.b.post(f"/schedule-v2/family-files/{fam.id}/change-requests", json={
        "start_local": f"{d}T18:00:00", "end_local": f"{d + timedelta(days=1)}T18:00:00",
        "with_parent": "me", "reason": "Grandma visiting"})
    check("B proposes a change", r.status_code == 200 and r.json().get("status") == "pending", r.text[:300])
    req = r.json() if r.status_code == 200 else {}
    check("change times echo back in local time", req.get("start_local", "").startswith(f"{d}T18:00"), str(req)[:200])
    check("A notified of the change request", len(notifications(fam.a)) > before_a)
    r = fam.b.post(f"/schedule-v2/change-requests/{req.get('id')}/respond", json={"approve": True})
    check("B cannot approve own request", r.status_code == 403, str(r.status_code))
    r = outsider.post(f"/schedule-v2/change-requests/{req.get('id')}/respond", json={"approve": True})
    check("outsider cannot answer", r.status_code in (403, 404), str(r.status_code))
    before_b = len(notifications(fam.b))
    r = fam.a.post(f"/schedule-v2/change-requests/{req.get('id')}/respond", json={"approve": True, "note": "Sure"})
    check("A approves", r.status_code == 200 and r.json().get("status") == "approved", r.text[:200])
    check("B notified of the answer", len(notifications(fam.b)) > before_b)

    r = fam.a.get(f"/schedule-v2/family-files/{fam.id}/custody-days",
                  params={"start": d.isoformat(), "end": (d + timedelta(days=1)).isoformat()})
    day = (r.json().get("days") or [{}])[0] if r.status_code == 200 else {}
    check("swapped night now planned with B", day.get("planned_parent_id") == fam.b.id, str(day))
    r = fam.a.get(f"/exchanges/case/{fam.id}/upcoming", params={
        "start_date": local_to_utc_iso(d, time(0), fam.tz),
        "end_date": local_to_utc_iso(d + timedelta(days=2), time(0), fam.tz), "limit": 20})
    times = sorted(utc_naive_to_local(i["scheduled_time"], fam.tz) for i in r.json()) if r.status_code == 200 else []
    def with_swap(x: date) -> str:
        return fam.b.id if x == d else expected_parent(fam, rules, x)
    want = [datetime.combine(x, time(18)) for x in (d, d + timedelta(days=1))
            if with_swap(x) != with_swap(x - timedelta(days=1))]
    check("handoffs follow the swap (only where custody now changes, 6 PM local)",
          [t for t in times if t.date() in (d, d + timedelta(days=1))] == want,
          f"got {[t.isoformat() for t in times]} want {[w.isoformat() for w in want]}")

    # Stats over 8 weeks from today match the independent count (+1 night for B).
    end = today + timedelta(days=56)
    r = fam.a.get(f"/schedule-v2/family-files/{fam.id}/custody-days",
                  params={"start": anchor.isoformat(), "end": end.isoformat()})
    po = r.json().get("planned_overnights", {}) if r.status_code == 200 else {}
    exp_b = sum(1 for k in range((end - anchor).days)
                if expected_parent(fam, rules, anchor + timedelta(days=k)) == fam.b.id) + 1
    check("planned overnights after swap: B = pattern + 1", po.get(fam.b.id) == exp_b, f"{po} expected B={exp_b}")
    r = fam.a.get(f"/custody-time/family/{fam.id}/stats", params={"start_date": anchor.isoformat(),
                                                                "end_date": (end - timedelta(days=1)).isoformat()})
    check("custody-time family stats readable with tracker v2", r.status_code == 200, r.text[:200])
    if r.status_code == 200:
        st = r.json()
        kid0 = next((c for c in st.get("children", []) if c.get("child_id") == fam.kids[0]), st)
        check("tracker v2 day records: B days per child = pattern + 1", _days_for(kid0, fam.b.id) == exp_b,
              f"B={_days_for(kid0, fam.b.id)} expected {exp_b}")

    # Expiry: a request nobody answers expires.
    r = fam.a.post(f"/schedule-v2/family-files/{fam.id}/change-requests", json={
        "start_local": f"{d + timedelta(days=3)}T09:00:00", "end_local": f"{d + timedelta(days=3)}T17:00:00",
        "with_parent": "me", "reason": "Dentist", "expires_in_hours": 1})
    req2 = r.json() if r.status_code == 200 else {}
    asyncio.run(_expire(req2.get("id")))
    r = fam.b.post(f"/schedule-v2/change-requests/{req2.get('id')}/respond", json={"approve": True})
    check("answering an expired request -> 409", r.status_code == 409, str(r.status_code))
    r = fam.b.get(f"/schedule-v2/family-files/{fam.id}/change-requests")
    st = {x["id"]: x["status"] for x in r.json()} if r.status_code == 200 else {}
    check("expired request listed as expired", st.get(req2.get("id")) == "expired", str(st))

    # Withdraw the approved one: the plan goes back.
    r = fam.b.post(f"/schedule-v2/change-requests/{req.get('id')}/cancel")
    check("B withdraws the approved change", r.status_code == 200 and r.json().get("status") == "cancelled", r.text[:200])
    r = fam.a.get(f"/schedule-v2/family-files/{fam.id}/custody-days",
                  params={"start": d.isoformat(), "end": (d + timedelta(days=1)).isoformat()})
    day = (r.json().get("days") or [{}])[0] if r.status_code == 200 else {}
    check("night back with A after withdrawal", day.get("planned_parent_id") == fam.a.id, str(day))


async def _expire(req_id):
    from app.models.schedule_change_request import ScheduleChangeRequest

    async with _fresh_session() as db:
        await db.execute(update(ScheduleChangeRequest).where(ScheduleChangeRequest.id == req_id)
                         .values(expires_at=datetime.utcnow() - timedelta(minutes=1)))
        await db.commit()


def journey_ical(fam: Fam, outsider: Parent) -> None:
    print(f"\n== J7 calendar feed ({fam.tz})")
    r = fam.a.get(f"/schedule-v2/family-files/{fam.id}/calendar-feed")
    check("A gets a feed URL", r.status_code == 200, r.text[:200])
    url1 = r.json().get("url", "") if r.status_code == 200 else ""
    path = "/" + url1.split("/api/v1/", 1)[-1]
    r = httpx.get(API + path)
    body = r.text
    check("feed served without login", r.status_code == 200 and body.startswith("BEGIN:VCALENDAR"), body[:100])
    handoffs = [l for l in body.splitlines() if l.startswith("DTSTART:")]
    check("feed has handoffs and custody blocks", len(handoffs) > 8 and "Kids with you" in body, str(len(handoffs)))
    # Every handoff DTSTART is 6 PM local
    starts = []
    lines = body.splitlines()
    for i, l in enumerate(lines):
        if l.startswith("UID:handoff-"):
            dt = next(x for x in lines[i:i + 4] if x.startswith("DTSTART:"))[8:]
            starts.append(datetime.strptime(dt, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc).astimezone(ZoneInfo(fam.tz)))
    check("feed handoffs are 6 PM local (UTC Z times)", starts and all(s.hour == 18 for s in starts),
          str([s.isoformat() for s in starts[:3]]))
    r = httpx.get(API + path[:-8] + "AAAA" + path[-4:])
    check("tampered token -> 404", r.status_code == 404, str(r.status_code))
    r = fam.a.post(f"/schedule-v2/family-files/{fam.id}/calendar-feed/rotate")
    url2 = r.json().get("url", "") if r.status_code == 200 else ""
    check("rotate gives a new URL", r.status_code == 200 and url2 and url2 != url1, r.text[:200])
    check("old URL stops working", httpx.get(API + path).status_code == 404)
    check("new URL works", httpx.get(API + "/" + url2.split("/api/v1/", 1)[-1]).status_code == 200)
    r = fam.b.get(f"/schedule-v2/family-files/{fam.id}/calendar-feed")
    check("B's own link unaffected by A's rotation",
          r.status_code == 200 and httpx.get(API + "/" + r.json()["url"].split("/api/v1/", 1)[-1]).status_code == 200)
    r = outsider.post(f"/schedule-v2/family-files/{fam.id}/calendar-feed/rotate")
    check("outsider cannot rotate", r.status_code in (403, 404), str(r.status_code))



async def seed_court_order(fam: Fam) -> str:
    from app.models.custody_order import AgreementUpload

    order = {
        "physical_custody": "petitioner", "legal_custody": "joint",
        "visitation_schedules": [{
            "parent": "respondent", "schedule_type": "weekend",
            "weekends": [{"weekend_number": "1st, 3rd and 5th", "start_day": "Friday", "end_day": "Sunday",
                          "start_time": "6:00 PM", "end_time": "6:00 PM"}],
        }],
        "holiday_schedule": [{"holiday_name": "Christmas Day", "assigned_to": "respondent",
                              "start_description": "9am", "end_description": "6pm"}],
    }
    async with _fresh_session() as db:
        up = AgreementUpload(id=_id(), family_file_id=fam.id, uploaded_by=fam.a.id, uploaded_by_type="parent",
                             original_filename="order.pdf", file_url="", file_size_bytes=10, file_hash="0" * 64,
                             mime_type="application/pdf", document_type="custody_order",
                             extraction_status="completed", raw_extracted_json=order,
                             extraction_completed_at=datetime.utcnow())
        db.add(up)
        await db.commit()
        return up.id


def nth_weekday_of_month(d: date) -> int:
    return (d.day - 1) // 7 + 1


def journey_court_order(fam: Fam, outsider: Parent) -> None:
    print(f"\n== J2 v2 schedule from a court order ({fam.tz})")
    up = asyncio.run(seed_court_order(fam))
    r = fam.b.get(f"/schedule-v2/court-orders/{up}")
    check("B reviews the extracted order", r.status_code == 200 and r.json().get("proposed_rules", {}).get("pattern")
          == "primary_with_visits", r.text[:300])
    r = outsider.get(f"/schedule-v2/court-orders/{up}")
    check("outsider cannot review the order", r.status_code in (403, 404), str(r.status_code))
    r = fam.a.post(f"/schedule-v2/court-orders/{up}/adopt", json={"petitioner_is": "A"})
    check("A adopts it as a pending agreement", r.status_code == 200, r.text[:300])
    ag_id = r.json().get("agreement_id") if r.status_code == 200 else None
    for p in (fam.a, fam.b):
        r = p.post(f"/agreements/{ag_id}/approve", json={"disclaimer_accepted": True})
    check("both approve; activates", r.status_code == 200 and r.json().get("auto_activated") is True, r.text[:300])
    today = local_today(fam.tz)
    r = fam.a.get(f"/schedule-v2/family-files/{fam.id}/custody-days",
                  params={"start": today.isoformat(), "end": (today + timedelta(days=63)).isoformat()})
    days = r.json().get("days", []) if r.status_code == 200 else []
    wrong = []
    for d in days:
        x = date.fromisoformat(d["day"])
        # B has Fri and Sat nights of the 1st/3rd/5th weekends (Fri 6 PM - Sun 6 PM)
        fri = x - timedelta(days=(x.weekday() - 4) % 7)
        b_night = x.weekday() in (4, 5) and nth_weekday_of_month(fri) in (1, 3, 5)
        want = fam.b.id if b_night else fam.a.id
        if d["planned_parent_id"] != want:
            wrong.append(d["day"])
    check("court-order plan: B on 1st/3rd/5th weekend nights, A otherwise (9 weeks)", days and not wrong, str(wrong[:6]))
    xmas = date(today.year, 12, 25)
    if today <= xmas < today + timedelta(days=60):
        r = fam.a.get(f"/schedule-v2/family-files/{fam.id}/intervals",
                      params={"start": xmas.isoformat(), "end": (xmas + timedelta(days=1)).isoformat()})
        ivs = r.json() if r.status_code == 200 else []
        hol = [i for i in ivs if i["source"].startswith("holiday:")]
        check("Christmas Day interval goes to B (holiday override applied)",
              hol and all(i["custodial_parent_id"] == fam.b.id for i in hol), str(ivs)[:300])


def journey_builder_holidays(fam: Fam) -> None:
    print(f"\n== J6 v2 builder holidays ({fam.tz})")
    from app.models.agreement import AgreementSection  # noqa: F401

    async def seed():
        from app.models.agreement import Agreement, AgreementSection
        async with _fresh_session() as db:
            ag = Agreement(id=_id(), family_file_id=fam.id, title="SCA hol", status="pending_approval",
                           agreement_version="v2_standard")
            db.add(ag)
            db.add(AgreementSection(
                id=_id(), agreement_id=ag.id, section_number="3", section_title="Parenting Time",
                section_type="parenting_time", content="", display_order=3,
                structured_data={"schedule_pattern": "week_on_week_off", "transition_day": "Monday",
                                 "transition_time": "6:00 PM", "primary_residence": "equal",
                                 "holiday_schedule": [
                                     {"holiday_name": "Christmas Day", "arrangement": "always_parent_b"},
                                     {"holiday_name": "New Year's Day", "arrangement": "always_parent_a"}]}))
            await db.commit()
            return ag.id
    ag_id = asyncio.run(seed())
    for p in (fam.a, fam.b):
        r = p.post(f"/agreements/{ag_id}/approve", json={"disclaimer_accepted": True})
    check("holiday agreement activates", r.status_code == 200 and r.json().get("auto_activated") is True, r.text[:300])
    r = fam.a.post(f"/schedule-v2/agreements/{ag_id}/preview", params={"days": 7})
    hols = [h["name"] for h in (r.json().get("rules", {}).get("holidays") or [])] if r.status_code == 200 else []
    check("builder holidays are part of the stored schedule rules", hols == ["Christmas Day", "New Year's Day"], str(hols))
    today = local_today(fam.tz)
    for name, d, who in (("Christmas Day", date(today.year, 12, 25), fam.b.id),
                         ("New Year's Day", date(today.year + 1, 1, 1), fam.a.id)):
        if not (today <= d < today + timedelta(days=80)):
            continue
        r = fam.a.get(f"/schedule-v2/family-files/{fam.id}/intervals",
                      params={"start": d.isoformat(), "end": (d + timedelta(days=1)).isoformat()})
        ivs = r.json() if r.status_code == 200 else []
        hol = [i for i in ivs if i["source"] == f"holiday:{name}"]
        check(f"{name}: holiday interval with the right parent, 9 AM-6 PM local",
              len(hol) == 1 and hol[0]["custodial_parent_id"] == who
              and utc_naive_to_local(hol[0]["start_at"], fam.tz) == datetime.combine(d, time(9))
              and utc_naive_to_local(hol[0]["end_at"], fam.tz) == datetime.combine(d, time(18)), str(ivs)[:400])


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

    # Flags ON
    for tz, pattern in (("America/Los_Angeles", "2-2-3"), ("America/New_York", "week_on_week_off"),
                        ("America/New_York", "2-2-3")):
        fam = await make_family("v2", tz, flags_on=True)
        rules = await asyncio.to_thread(journey_v2_schedule, fam, pattern, outsider)
        if rules:
            await asyncio.to_thread(journey_v2_changes, fam, rules, outsider)
        if pattern == "week_on_week_off":
            await asyncio.to_thread(journey_ical, fam, outsider)
    co = await make_family("court", "America/Los_Angeles", flags_on=True)
    await asyncio.to_thread(journey_court_order, co, outsider)
    hol = await make_family("hol", "America/New_York", flags_on=True)
    await asyncio.to_thread(journey_builder_holidays, hol)

    failed = [r for r in RESULTS if not r[1]]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    for name, _, detail in failed:
        print(f"  FAIL {name}: {detail}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
