"""Custody exchanges / handoffs: API walkthrough against a LOCAL server.

Drives the real HTTP API as two co-parents (plus an outsider from another
family) and checks the data, not just status codes. Background jobs
(auto-close, reminders) are run in-process against the same database.

LOCAL ONLY: refuses unless DATABASE_URL and --base point at localhost.

    cd cg-v1.110.26/backend
    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/<db> \
    SECRET_KEY=<the server's SECRET_KEY> ... \
        python -m scripts.e2e.exchanges_walkthrough --base http://localhost:8403

Creates a fresh family per run (flags OFF), runs every journey, then turns
checkin_enforcement ON and re-runs the enforcement journeys. Exit code 1 on
any failed check.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

url = os.environ.get("DATABASE_URL", "")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")

import httpx  # noqa: E402
from sqlalchemy import select  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models.child import Child  # noqa: E402
from app.models.custody_exchange import CustodyExchangeInstance  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.notification import Notification  # noqa: E402
from app.models.user import User, UserProfile  # noqa: E402
from app.services import feature_flags  # noqa: E402
from scripts.bug_campaign import geo_oracle  # noqa: E402

TZ = "America/Los_Angeles"
CENTER = (34.052235, -118.243683)
M_PER_DEG_LAT = 111_195.0

RESULTS: list[tuple[bool, str]] = []

# One event loop for every in-process DB call (pooled asyncpg connections are
# bound to the loop that opened them).
_LOOP = asyncio.new_event_loop()
run = _LOOP.run_until_complete


def check(ok: bool, label: str, detail: object = "") -> bool:
    RESULTS.append((bool(ok), label))
    print(f"  [{'PASS' if ok else 'FAIL'}] {label}" + (f"  -> {detail}" if not ok and detail != "" else ""))
    return bool(ok)


def north_of(meters: float) -> tuple[float, float]:
    return CENTER[0] + meters / M_PER_DEG_LAT, CENTER[1]


def iso(dt: datetime) -> str:
    return dt.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


def parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).replace(tzinfo=None)


# --------------------------------------------------------------------------- setup


async def make_user(db, first: str, tag: str) -> User:
    uid = str(uuid.uuid4())
    user = User(id=uid, supabase_id=str(uuid.uuid4()), email=f"{first.lower()}.{tag}@xchg.example.test",
                first_name=first, last_name="Walk", is_active=True)
    db.add(user)
    await db.flush()
    db.add(UserProfile(id=str(uuid.uuid4()), user_id=uid, first_name=first, last_name="Walk",
                       timezone=TZ, locale="en-US", country="US",
                       subscription_tier="complete", subscription_status="active"))
    return user


async def setup() -> dict:
    tag = uuid.uuid4().hex[:8]
    async with AsyncSessionLocal() as db:
        alex = await make_user(db, "Alex", tag)
        sam = await make_user(db, "Sam", tag)
        olivia = await make_user(db, "Olivia", tag)
        pat = await make_user(db, "Pat", tag)
        fam = FamilyFile(id=str(uuid.uuid4()), family_file_number=f"FF-XW-{tag}", title="Exchange walkthrough",
                         created_by=alex.id, parent_a_id=alex.id, parent_b_id=sam.id, status="active", timezone=TZ)
        other = FamilyFile(id=str(uuid.uuid4()), family_file_number=f"FF-XO-{tag}", title="Other family",
                           created_by=olivia.id, parent_a_id=olivia.id, parent_b_id=pat.id, status="active",
                           timezone=TZ)
        db.add_all([fam, other])
        await db.flush()
        kids = [Child(id=str(uuid.uuid4()), family_file_id=fam.id, first_name=n, last_name="Walk",
                      date_of_birth=date(2018, 1, 1), status="active", is_active=True) for n in ("Maya", "Leo")]
        other_kid = Child(id=str(uuid.uuid4()), family_file_id=other.id, first_name="Zoe", last_name="Other",
                          date_of_birth=date(2019, 1, 1), status="active", is_active=True)
        db.add_all(kids + [other_kid])
        await db.commit()
        tok = lambda u: create_access_token({"sub": str(u.id)})  # noqa: E731
        return {
            "fam": fam.id, "other_fam": other.id,
            "alex": alex.id, "sam": sam.id, "olivia": olivia.id,
            "kids": [k.id for k in kids], "other_kid": other_kid.id,
            "h": {n: {"Authorization": f"Bearer {tok(u)}"} for n, u in
                  (("alex", alex), ("sam", sam), ("olivia", olivia))},
        }


async def set_enforcement(fam_id: str, on: bool) -> None:
    async with AsyncSessionLocal() as db:
        await feature_flags.set_family_flag(db, fam_id, "checkin_enforcement", on, None)


async def db_instance(instance_id: str) -> CustodyExchangeInstance:
    async with AsyncSessionLocal() as db:
        return (await db.execute(
            select(CustodyExchangeInstance).where(CustodyExchangeInstance.id == instance_id)
        )).scalar_one()


async def db_children(ids: list) -> dict:
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(select(Child).where(Child.id.in_(ids)))).scalars().all()
        return {c.id: c for c in rows}


# --------------------------------------------------------------------------- helpers


class Api:
    def __init__(self, base: str, ctx: dict):
        self.c = httpx.Client(base_url=base.rstrip("/") + "/api/v1", timeout=30)
        self.ctx = ctx

    def req(self, who: str | None, method: str, path: str, **kw):
        headers = self.ctx["h"][who] if who else {}
        return self.c.request(method, path, headers=headers, **kw)

    def create(self, who: str, **body):
        payload = {
            "case_id": self.ctx["fam"], "exchange_type": "pickup", "child_ids": self.ctx["kids"],
            "location": "Library, 630 W 5th St", "location_lat": CENTER[0], "location_lng": CENTER[1],
            "geofence_radius_meters": 100, "silent_handoff_enabled": True,
            "check_in_window_before_minutes": 30, "check_in_window_after_minutes": 40,
            "qr_confirmation_required": False, "notes_visible_to_coparent": True,
        }
        payload.update(body)
        return self.req(who, "POST", "/exchanges/", json=payload)

    def instances(self, who: str, exchange_id: str) -> list:
        r = self.req(who, "GET", f"/exchanges/case/{self.ctx['fam']}/history",
                     params={"days": 30, "upcoming_days": 120})
        return sorted([i for i in r.json() if i["exchange_id"] == exchange_id], key=lambda i: i["scheduled_time"])

    def gps(self, who: str, instance_id: str, lat: float, lng: float, acc: float = 10.0):
        return self.req(who, "POST", f"/exchanges/instances/{instance_id}/check-in/gps",
                        json={"latitude": lat, "longitude": lng, "device_accuracy_meters": acc})

    def manual(self, who: str | None, instance_id: str):
        return self.req(who, "POST", f"/exchanges/instances/{instance_id}/check-in", json={})


def one_off(api: Api, who: str, minutes_from_now: float, **kw) -> tuple[dict, str]:
    when = datetime.utcnow().replace(microsecond=0) + timedelta(minutes=minutes_from_now)
    r = api.create(who, scheduled_time=iso(when), **kw)
    assert r.status_code == 201, (r.status_code, r.text)
    ex = r.json()
    inst = api.instances(who, ex["id"])
    assert len(inst) == 1, inst
    return ex, inst[0]["id"]


# --------------------------------------------------------------------------- journeys


def j1_create(api: Api, ctx: dict) -> None:
    print("\n== J1 create one-off + recurring (family tz, DST 2027-03-14)")
    ex, iid = one_off(api, "alex", 10)
    check(ex["location_lat"] == CENTER[0] and ex["geofence_radius_meters"] == 100, "one-off keeps geofence settings")
    check(ex["silent_handoff_enabled"] is True and ex["qr_confirmation_required"] is False,
          "silent handoff on / QR off stored")
    # The UI sends no from/to parent: the server must still know who receives the kids.
    check(ex["to_parent_id"] == ctx["alex"] and ex["from_parent_id"] == ctx["sam"],
          "pickup by Alex => from=Sam, to=Alex filled in", (ex["from_parent_id"], ex["to_parent_id"]))
    inst = api.instances("alex", ex["id"])[0]
    st = parse(inst["scheduled_time"])
    check(parse(inst["window_start"]) == st - timedelta(minutes=30)
          and parse(inst["window_end"]) == st + timedelta(minutes=40), "instance window = -30/+40 min")

    # Recurring: every Friday 5:00 PM Los Angeles time, across the DST change.
    first_local = datetime(2027, 3, 5, 17, 0, tzinfo=ZoneInfo(TZ))
    first_utc = first_local.astimezone(timezone.utc).replace(tzinfo=None)
    end_utc = datetime(2027, 3, 31, 12, 0)
    r = api.create("alex", scheduled_time=iso(first_utc), is_recurring=True, recurrence_pattern="weekly",
                   recurrence_days=[5], recurrence_end_date=iso(end_utc), exchange_type="dropoff")
    check(r.status_code == 201, "create recurring weekly", r.text[:200])
    rex = r.json()
    r = api.req("alex", "GET", f"/exchanges/case/{ctx['fam']}/upcoming",
                params={"start_date": iso(first_utc - timedelta(hours=1)), "limit": 100})
    got = sorted(parse(i["scheduled_time"]) for i in r.json() if i["exchange_id"] == rex["id"])
    want = [datetime(2027, 3, d, 17, 0, tzinfo=ZoneInfo(TZ)).astimezone(timezone.utc).replace(tzinfo=None)
            for d in (5, 12, 19, 26)]
    check(got == want, "recurring instances every Friday 5 PM local (PST then PDT)",
          [g.isoformat() for g in got])
    local = [g.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(TZ)) for g in got]
    check(all(x.weekday() == 4 and x.hour == 17 for x in local), "all local Fridays at 17:00",
          [x.isoformat() for x in local])


def j2_gps(api: Api, ctx: dict, enforcing: bool) -> str:
    print(f"\n== J2 GPS check-in by each parent (enforcement={'ON' if enforcing else 'OFF'})")
    async def reset_custody():
        async with AsyncSessionLocal() as db:
            for c in (await db.execute(select(Child).where(Child.id.in_(ctx["kids"])))).scalars():
                c.current_custody_parent_id = ctx["sam"]
                c.custody_override_at = datetime.utcnow() - timedelta(days=2)
            await db.commit()
    run(reset_custody())

    ex, iid = one_off(api, "alex", 5)  # Alex picks up from Sam
    lat_in, lng_in = north_of(40)
    lat_out, lng_out = north_of(500)
    exp_in = geo_oracle.is_within_geofence(lat_in, lng_in, *CENTER, 100, 10)
    exp_out = geo_oracle.is_within_geofence(lat_out, lng_out, *CENTER, 100, 10)

    r = api.gps("alex", iid, lat_in, lng_in)
    check(r.status_code == 200, "Alex GPS check-in inside geofence", r.text[:200])
    body = r.json()
    check(body["to_parent_checked_in"] and not body["from_parent_checked_in"], "Alex recorded as receiving parent")
    check(abs(body["to_parent_distance_meters"] - exp_in[1]) < 1, "distance matches geo oracle (<1 m)",
          (body["to_parent_distance_meters"], exp_in[1]))
    check(body["to_parent_in_geofence"] is exp_in[0] is True, "in_geofence = True")
    check(body["handoff_outcome"] == "one_party_present" and body["status"] == "scheduled", "one party present")

    # Privacy: Sam must not receive Alex's raw coordinates.
    hist = [i for i in api.instances("sam", ex["id"]) if i["id"] == iid][0]
    check(hist.get("to_parent_check_in_lat") is None and hist.get("to_parent_check_in_lng") is None,
          "co-parent cannot see Alex's raw GPS coordinates", (hist.get("to_parent_check_in_lat"),))
    check(hist.get("to_parent_in_geofence") is True, "co-parent still sees Alex's in-geofence result")

    r = api.gps("sam", iid, lat_out, lng_out)
    check(r.status_code == 200, "Sam GPS check-in outside geofence", r.text[:200])
    body = r.json()
    check(abs(body["from_parent_distance_meters"] - exp_out[1]) < 1, "outside distance matches oracle",
          (body["from_parent_distance_meters"], exp_out[1]))
    check(body["from_parent_in_geofence"] is exp_out[0] is False, "in_geofence = False")
    check(body["status"] == "completed", "both checked in => completed", body["status"])
    want_outcome = "completed_unverified" if enforcing else "completed"
    check(body["handoff_outcome"] == want_outcome, f"outcome {want_outcome}", body["handoff_outcome"])
    check(body.get("to_parent_check_in_lat") is None, "Sam's response hides Alex's coordinates")
    check(body.get("from_parent_check_in_lat") == lat_out, "Sam sees his own coordinates")

    kids = run(db_children(ctx["kids"]))
    check(all(k.current_custody_parent_id == ctx["alex"] for k in kids.values()),
          "children's custody flipped to Alex (receiving parent)",
          [k.current_custody_parent_id for k in kids.values()])
    for who, mine in (("alex", True), ("sam", False)):
        r = api.req(who, "GET", f"/exchanges/family-file/{ctx['fam']}/custody-status")
        ok = r.status_code == 200 and all(c["with_current_user"] is mine for c in r.json()["children"])
        check(ok, f"custody-status for {who}: kids with Alex", r.text[:300])

    # Missing GPS: plain check-in on a fresh exchange.
    ex2, iid2 = one_off(api, "alex", 5)
    r = api.manual("sam", iid2)
    check(r.status_code == 200 and r.json()["from_parent_checked_in"], "check-in without GPS accepted", r.text[:200])
    inst = run(db_instance(iid2))
    check(inst.from_parent_check_in_source == "manual" and inst.from_parent_in_geofence is None,
          "no-GPS check-in stored as manual, geofence unknown")
    r = api.manual("sam", iid2)
    check(r.status_code == 409, "second check-in by the same parent refused", r.status_code)
    return iid


def j3_silent_qr(api: Api, ctx: dict) -> None:
    print("\n== J3 silent handoff (zero-tap) + QR")
    ex, iid = one_off(api, "alex", 5)
    lat, lng = north_of(10)
    api.gps("alex", iid, lat, lng)
    r = api.gps("sam", iid, lat, lng)
    inst = run(db_instance(iid))
    check(r.status_code == 200 and inst.status == "completed"
          and inst.from_parent_check_in_source == inst.to_parent_check_in_source == "silent_geofence",
          "both in fence => completes with silent_geofence evidence, no QR / confirm step")
    r = api.req("alex", "GET", f"/exchanges/instances/{iid}/qr-token")
    check(r.status_code == 410, "QR token endpoint retired (410 with explanation)", r.status_code)
    r = api.req("sam", "POST", f"/exchanges/instances/{iid}/confirm-qr", json={"confirmation_token": "bogus"})
    check(r.status_code == 410, "confirm-qr retired (410)", r.status_code)


def j4_late_missed(api: Api, ctx: dict) -> None:
    print("\n== J4 late / missed / auto-close / compliance")
    from app.services.custody_exchange import CustodyExchangeService
    from app.services.exchange_compliance import ExchangeComplianceService

    _, none_iid = one_off(api, "alex", -180)   # nobody shows
    _, one_iid = one_off(api, "alex", -10)     # only Sam shows (window still open)
    r = api.manual("sam", one_iid)
    check(r.status_code == 200, "Sam checks in inside the grace period", r.text[:200])
    inst = run(db_instance(one_iid))
    check(inst.from_parent_check_in_time and inst.from_parent_check_in_time > inst.scheduled_time,
          "late-but-in-grace check-in recorded with its real time")

    async def close_all():
        async with AsyncSessionLocal() as db:
            # Move Sam's window into the past, then run the job.
            row = (await db.execute(select(CustodyExchangeInstance).where(
                CustodyExchangeInstance.id == one_iid))).scalar_one()
            row.scheduled_time -= timedelta(hours=3)
            row.window_start -= timedelta(hours=3)
            row.window_end -= timedelta(hours=3)
            await db.commit()
            await CustodyExchangeService.auto_close_expired_windows(db)
            return await ExchangeComplianceService.get_exchange_metrics(
                db, None, family_file_id=ctx["fam"],
                start_date=datetime.utcnow() - timedelta(days=2), end_date=datetime.utcnow() + timedelta(days=1))
    metrics = run(close_all())
    a, b = run(db_instance(none_iid)), run(db_instance(one_iid))
    check(a.status == "missed" and a.handoff_outcome == "missed" and a.auto_closed, "no-show => missed",
          (a.status, a.handoff_outcome))
    check(b.status == "missed" and b.handoff_outcome == "one_party_present" and b.auto_closed,
          "one parent => missed / one_party_present", (b.status, b.handoff_outcome))
    check(metrics["missed"] >= 1 and metrics["one_party_only"] >= 1, "compliance counts missed + one-party",
          {k: metrics[k] for k in ("total_exchanges", "completed", "missed", "one_party_only")})
    check(metrics["completed"] >= 2, "compliance counts completed handoffs (incl. unverified)", metrics["completed"])



def j5_enforcement(api: Api, ctx: dict, enforcing: bool) -> None:
    print(f"\n== J5 window/geofence enforcement (flag {'ON' if enforcing else 'OFF'})")
    _, early = one_off(api, "alex", 180)
    r = api.gps("alex", early, *north_of(10))
    if enforcing:
        check(r.status_code == 409 and "opens in" in r.json().get("detail", ""), "early check-in refused with reason",
              r.text[:200])
    else:
        check(r.status_code == 200, "early check-in recorded (not enforced)", r.text[:200])
    _, late = one_off(api, "alex", -120)
    r = api.manual("sam", late)
    if enforcing:
        check(r.status_code == 409 and "closed" in r.json().get("detail", ""), "late check-in refused with reason",
              r.text[:200])
    else:
        check(r.status_code == 200, "late check-in recorded (not enforced)", r.text[:200])
    _, off = one_off(api, "alex", 5)
    r = api.gps("alex", off, *north_of(2000))
    src = run(db_instance(off)).to_parent_check_in_source
    want = "gps_unverified" if enforcing else "gps"
    check(r.status_code == 200 and src == want, f"off-site GPS check-in recorded as {want}", (r.status_code, src))


def j6_reminders(api: Api, ctx: dict) -> None:
    print("\n== J6 reminders")
    from app.services.exchange_reminders import send_due_reminders
    _, soon = one_off(api, "alex", 90)
    _, tomorrow = one_off(api, "alex", 60 * 22)

    async def tick():
        async with AsyncSessionLocal() as db:
            await send_due_reminders(db)
            rows = (await db.execute(select(Notification).where(
                Notification.family_file_id == ctx["fam"],
                Notification.notification_type == "exchange_reminder"))).scalars().all()
            return rows
    rows = run(tick())
    by_user = {}
    for n in rows:
        by_user.setdefault(n.user_id, []).append(n)
    check(set(by_user) == {ctx["alex"], ctx["sam"]}, "both parents get reminders", list(by_user))
    today_local = datetime.now(ZoneInfo(TZ)).date()
    for iid, label in ((soon, "90 min out"), (tomorrow, "22 h out")):
        local = run(db_instance(iid)).scheduled_time.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(TZ))
        stamp = local.strftime("%a %b %-d at %-I:%M %p")  # family-local time in the body
        if label == "90 min out":
            want = "Handoff in 2 hours"
        else:
            want = "Handoff today" if local.date() == today_local else "Handoff tomorrow"
        for who in ("alex", "sam"):
            got = [n.title for n in by_user.get(ctx[who], []) if stamp in n.body]
            check(got == [want], f"{who}: one '{want}' reminder ({label}) showing local {stamp}", got)
    rows2 = run(tick())
    check(len(rows2) == len(rows), "reminders not re-sent on the next tick")


def j7_authz(api: Api, ctx: dict) -> None:
    print("\n== J7 authorization")
    ex, iid = one_off(api, "alex", 5)
    r = api.manual(None, iid)
    check(r.status_code == 401, "unauthenticated check-in refused", r.status_code)
    r = api.manual("olivia", iid)
    check(r.status_code == 404, "other family cannot check in", r.status_code)
    r = api.gps("olivia", iid, *north_of(5))
    check(r.status_code == 404, "other family cannot GPS check in", r.status_code)
    r = api.req("olivia", "GET", f"/exchanges/{ex['id']}")
    check(r.status_code == 404, "other family cannot read the exchange", r.status_code)
    r = api.req("olivia", "GET", f"/exchanges/instances/{iid}/window-status")
    check(r.status_code == 404, "other family cannot read window status", r.status_code)
    r = api.req("olivia", "GET", f"/exchanges/case/{ctx['fam']}/swap-count")
    check(r.status_code in (403, 404), "other family cannot read swap count", r.status_code)
    r = api.req("alex", "GET", f"/exchanges/case/{ctx['fam']}/swap-count")
    check(r.status_code == 200, "parent can read swap count", r.status_code)
    r = api.req("olivia", "PUT", f"/exchanges/{ex['id']}", json={"location": "hijack"})
    check(r.status_code == 404, "other family cannot edit", r.status_code)
    r = api.req("olivia", "POST", f"/exchanges/instances/{iid}/cancel")
    check(r.status_code == 404, "other family cannot cancel", r.status_code)
    # Alex checks in once; that slot is his and he can't fill Sam's.
    api.manual("alex", iid)
    r = api.manual("alex", iid)
    inst = run(db_instance(iid))
    check(r.status_code == 409 and not inst.from_parent_checked_in, "a parent cannot check in for the other parent",
          (r.status_code, inst.from_parent_checked_in))
    # Writes that point outside the family.
    r = api.create("alex", scheduled_time=iso(datetime.utcnow() + timedelta(hours=1)),
                   child_ids=[ctx["other_kid"]])
    check(r.status_code in (400, 422), "can't attach another family's child", r.status_code)
    r = api.create("alex", scheduled_time=iso(datetime.utcnow() + timedelta(hours=1)),
                   from_parent_id=ctx["olivia"], to_parent_id=ctx["alex"])
    check(r.status_code in (400, 422), "can't name an outsider as a parent", r.status_code)
    r = api.req("alex", "PUT", f"/exchanges/{ex['id']}", json={"child_ids": [ctx["other_kid"]]})
    check(r.status_code in (400, 422), "can't update to another family's child", r.status_code)
    r = api.req("olivia", "POST", "/exchanges/", json={
        "case_id": ctx["fam"], "exchange_type": "pickup", "scheduled_time": iso(datetime.utcnow())})
    check(r.status_code in (400, 403, 404), "outsider can't create an exchange in the family", r.status_code)


def j8_edit_and_two_way(api: Api, ctx: dict) -> None:
    print("\n== J8 edit moves the instance; two-way exchange moves each child")
    ex, iid = one_off(api, "alex", 60)
    new_time = datetime.utcnow().replace(microsecond=0, second=0) + timedelta(hours=3)
    r = api.req("sam", "PUT", f"/exchanges/{ex['id']}", json={"scheduled_time": iso(new_time)})
    check(r.status_code == 200, "co-parent edits the time (Z timestamp)", r.text[:200])
    inst = api.instances("alex", ex["id"])
    check(len(inst) == 1 and parse(inst[0]["scheduled_time"]) == new_time
          and parse(inst[0]["window_end"]) == new_time + timedelta(minutes=40),
          "the open instance moved with the edit", [(i["scheduled_time"], i["window_end"]) for i in inst])

    maya, leo = ctx["kids"]
    ex, iid = one_off(api, "alex", 5, exchange_type="both", child_ids=[maya, leo],
                      pickup_child_ids=[maya], dropoff_child_ids=[leo])
    api.manual("alex", iid)
    r = api.manual("sam", iid)
    check(r.status_code == 200 and r.json()["status"] == "completed", "two-way exchange completes", r.text[:200])
    kids = run(db_children(ctx["kids"]))
    check(kids[maya].current_custody_parent_id == ctx["alex"] and kids[leo].current_custody_parent_id == ctx["sam"],
          "Alex picked up Maya, dropped off Leo",
          (kids[maya].current_custody_parent_id, kids[leo].current_custody_parent_id))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8403")
    args = ap.parse_args()
    if urlparse(args.base).hostname not in ("localhost", "127.0.0.1"):
        sys.exit("Refusing: --base must be localhost.")

    ctx = run(setup())
    api = Api(args.base, ctx)
    print(f"family={ctx['fam']}  (checkin_enforcement OFF)")
    j1_create(api, ctx)
    j2_gps(api, ctx, enforcing=False)
    j3_silent_qr(api, ctx)
    j5_enforcement(api, ctx, enforcing=False)
    j4_late_missed(api, ctx)
    j6_reminders(api, ctx)
    j7_authz(api, ctx)
    j8_edit_and_two_way(api, ctx)

    run(set_enforcement(ctx["fam"], True))
    print("\n######## checkin_enforcement ON")
    j2_gps(api, ctx, enforcing=True)
    j5_enforcement(api, ctx, enforcing=True)

    failed = [label for ok, label in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    for label in failed:
        print(f"  FAILED: {label}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
