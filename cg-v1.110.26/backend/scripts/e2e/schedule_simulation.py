"""Schedule + custody tracker reliability simulation (LOCAL ONLY).

Runs the real FastAPI app in-process (httpx ASGI transport) on a local
Postgres, with a simulated clock (scripts/e2e/sim_clock.py), and lives through
13+ months for ~20 families: agreements are approved by both parents through
the API, the nightly roller and the handoff auto-close job run as they would
in production, parents check in (on time / late / only one / nobody), ask for
and answer swaps, override days, replace their agreement mid-stream. Every
answer the app gives is compared with an independent oracle
(scripts/e2e/schedule_oracle.py):

  * calendar API (/calendar/cases) handoffs per month, and /exchanges upcoming
  * every handoff instance in the DB (time, direction, status), no duplicates
  * the plan: /schedule-v2 intervals and the 400-day preview
  * the tracker: /schedule-v2 custody-days (planned, actual, counts), per child
    with manual overrides, the CustodyDayRecord rows, /custody-time stats
  * rebuilds (roller run three times) change nothing

Deterministic: fixed families, fixed simulated dates (2027-01-01 .. 2028-02-15),
seeded outcomes. Re-runnable: it recreates its own database.

    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_gap_sched_sim \
    SECRET_KEY=local-only-0123456789abcdef0123456789 \
        python -m scripts.e2e.schedule_simulation [--reuse-db] [--quick] [--only TAG]

The database name must contain "sim"; it is dropped and recreated (alembic
upgrade head) unless --reuse-db. Exit code 1 if any check fails.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import random
import subprocess
import sys
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Callable, Dict, List, Optional, Tuple
from urllib.parse import urlparse

DB_URL = os.environ.get("DATABASE_URL", "")
_u = urlparse(DB_URL.replace("+asyncpg", ""))
if _u.hostname not in ("localhost", "127.0.0.1") or "sim" not in (_u.path or ""):
    sys.exit("Refusing to run: DATABASE_URL must be a localhost database whose name contains 'sim'.")
for k, v in {
    "ENVIRONMENT": "development", "DEBUG": "false", "SUPABASE_URL": "http://127.0.0.1:54321",
    "SUPABASE_ANON_KEY": "x", "SUPABASE_SERVICE_KEY": "x", "SUPABASE_SERVICE_ROLE_KEY": "x",
    "REDIS_URL": "redis://127.0.0.1:1/0", "EMAIL_ENABLED": "false", "ARIA3_TEST_STUB": "true",
    "RATE_LIMIT_REQUESTS": "100000000", "SECRET_KEY": "local-only-0123456789abcdef0123456789",
}.items():
    os.environ.setdefault(k, v)
os.environ["RATE_LIMIT_REQUESTS"] = "100000000"

from scripts.e2e import schedule_oracle as O  # noqa: E402
from scripts.e2e import sim_clock  # noqa: E402

RESULTS: List[Tuple[str, bool, str]] = []
COUNTS = {"families": 0, "family_days": 0, "child_days": 0, "handoffs": 0, "checkins": 0,
          "preview_days": 0, "plan_changes": 0}


def check(name: str, ok: bool, detail: str = "") -> bool:
    RESULTS.append((name, bool(ok), detail))
    if not ok:
        print(f"  [FAIL] {name} — {detail}")
    return bool(ok)


def _id() -> str:
    return str(uuid.uuid4())


# ---------------------------------------------------------------------------
# Family specs
# ---------------------------------------------------------------------------

BUILDER_HOLIDAYS = [
    {"holiday_name": "Thanksgiving", "arrangement": "alternate_yearly"},
    {"holiday_name": "Easter", "arrangement": "parent_b_even_years", "start_time": "10:00 AM", "end_time": "7:00 PM"},
    {"holiday_name": "Mother's Day", "arrangement": "always_parent_a"},
    {"holiday_name": "Father's Day", "arrangement": "always_parent_b"},
    {"holiday_name": "Christmas Eve", "arrangement": "parent_a_even_years", "start_time": "12:00 PM",
     "end_time": "10:00 PM"},
    {"holiday_name": "Christmas", "arrangement": "parent_b_even_years", "start_time": "Christmas Eve 10:00 PM",
     "end_time": "6:00 PM"},
    {"holiday_name": "Winter Break", "arrangement": "alternate_yearly"},  # no dates: needs a hand
]


def builder_holidays_oracle() -> Tuple[O.Holiday, ...]:
    """What the builder rows above mean (product rules, written by hand)."""
    return (
        O.Holiday("Thanksgiving", "nth", month=11, weekday=3, n=4, who="even_A"),
        O.Holiday("Easter", "easter", who="odd_A", start=time(10), end=time(19)),
        O.Holiday("Mother's Day", "nth", month=5, weekday=6, n=2, who="A"),
        O.Holiday("Father's Day", "nth", month=6, weekday=6, n=3, who="B"),
        O.Holiday("Christmas Eve", "fixed", month=12, day=24, start=time(12), end=time(22), who="even_A"),
        O.Holiday("Christmas", "fixed", month=12, day=25, offset_days=-1, days=2, start=time(22),
                  end=time(18), who="odd_A"),
    )


RULE_HOLIDAYS = [  # stored-rules families (court-order style), incl. a winter-break split
    (dict(name="Thanksgiving", date_kind="nth_weekday", month=11, weekday=3, n=4, assignment="A_odd_years",
          start_offset_days=-1, duration_days=3, start_time="18:00", end_time="18:00"),
     O.Holiday("Thanksgiving", "nth", month=11, weekday=3, n=4, who="odd_A", offset_days=-1, days=3,
               start=time(18), end=time(18))),
    (dict(name="Easter", date_kind="easter", assignment="B", start_time="09:00", end_time="17:00"),
     O.Holiday("Easter", "easter", who="B", start=time(9), end=time(17))),
    (dict(name="Winter break (first half)", date_kind="fixed", month=12, day=19, duration_days=8,
          start_time="18:00", end_time="12:00", assignment="A_even_years"),
     O.Holiday("Winter break (first half)", "fixed", month=12, day=19, days=8, start=time(18), end=time(12),
               who="even_A")),
    (dict(name="Winter break (second half)", date_kind="fixed", month=12, day=26, duration_days=8,
          start_time="12:00", end_time="18:00", assignment="A_odd_years"),
     O.Holiday("Winter break (second half)", "fixed", month=12, day=26, days=8, start=time(12), end=time(18),
               who="odd_A")),
]

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


@dataclass
class Swap:
    request_local: datetime  # when B asks (local)
    start_local: datetime
    end_local: datetime
    answer_local: datetime
    approve: bool = True
    by: str = "B"  # who asks
    with_parent: str = "me"  # me | other


@dataclass
class Edit:
    at_local: datetime  # when both parents approve the new agreement (local)
    pattern: str
    day: str
    at: str


@dataclass
class Spec:
    tag: str
    tz: str
    kids: int
    activate_local: datetime
    # builder: schedule_pattern/transition_day/transition_time(/primary)
    pattern: str = ""
    day: str = "Sunday"
    at: str = "6:00 PM"
    primary: str = "equal"
    builder_holidays: bool = False
    # stored rules (court-order style) instead of the builder
    rules: Optional[dict] = None
    rule_holidays: bool = False
    swaps: List[Swap] = field(default_factory=list)
    edit: Optional[Edit] = None
    withhold: Optional[Tuple[date, date]] = None  # every handoff in [from, to) missed
    manual_override: Optional[Tuple[date, str]] = None  # child 0, day, "A"/"B"
    seed: int = 0


def L(y, m, d, hh=0, mm=0) -> datetime:
    return datetime(y, m, d, hh, mm)


def specs() -> List[Spec]:
    LA, NY, CH, PX, HN = ("America/Los_Angeles", "America/New_York", "America/Chicago",
                          "America/Phoenix", "Pacific/Honolulu")
    return [
        Spec("la-wowo", LA, 2, L(2027, 1, 1, 10), "week_on_week_off", "Sunday", "6:00 PM", builder_holidays=True,
             swaps=[Swap(L(2027, 2, 1, 9), L(2027, 2, 12, 18), L(2027, 2, 14, 18), L(2027, 2, 2, 20)),
                    Swap(L(2027, 3, 1, 9), L(2027, 3, 5, 18), L(2027, 3, 6, 18), L(2027, 3, 2, 8), approve=False)]),
        Spec("ny-223", NY, 3, L(2027, 1, 4, 20), "2-2-3", "Monday", "9:00 AM", builder_holidays=True),
        Spec("ch-2255", CH, 2, L(2027, 1, 31, 12), "2-2-5-5", "Wednesday", "after school"),
        Spec("px-3443-dst", PX, 1, L(2027, 3, 14, 9), "3-4-4-3", "Sunday", "5:00 PM", builder_holidays=True),
        Spec("la-3443-dst", LA, 2, L(2027, 3, 14, 1, 30), "3-4-4-3", "Sunday", "6:00 PM"),
        Spec("ny-wowo-fall", NY, 2, L(2027, 11, 6, 15),
             rules=dict(pattern="week_on_week_off", anchor_date="2027-11-07", exchange_time="18:00",
                        first_parent="B"), rule_holidays=True),
        Spec("hn-223-ye", HN, 1, L(2027, 12, 30, 12),
             rules=dict(pattern="2-2-3", anchor_date="2027-12-31", exchange_time="08:00")),
        Spec("ch-eow", CH, 2, L(2027, 1, 1, 12), "every_other_weekend", "Friday", "6:00 PM", primary="parent_b",
             builder_holidays=True),
        Spec("la-eow-dinner", LA, 3, L(2027, 1, 5, 12),
             rules=dict(pattern="primary_with_visits", anchor_date="2027-01-08", visits=[
                 dict(kind="weekly", every_other=True, start_weekday=4, start_time="18:00", end_weekday=6,
                      end_time="18:00"),
                 dict(kind="weekly", start_weekday=2, start_time="17:00", end_weekday=2, end_time="19:30")]),
             rule_holidays=True),
        Spec("ny-custom-feb", NY, 2, L(2027, 2, 27, 12),
             rules=dict(pattern="custom", anchor_date="2027-02-28", exchange_time="17:30",
                        custom_cycle=list("AABAABBBAB"))),
        Spec("px-wowo-edit", PX, 2, L(2027, 1, 1, 9), "week_on_week_off", "Friday", "6:00 PM",
             edit=Edit(L(2027, 6, 15, 12), "2-2-3", "Monday", "6:00 PM")),
        Spec("hn-2255-withhold", HN, 1, L(2027, 1, 2, 9), "2-2-5-5", "Monday", "6:00 PM",
             withhold=(date(2027, 4, 5), date(2027, 5, 20))),
        Spec("la-223-tonight", LA, 2, L(2027, 1, 1, 9), "2-2-3", "Monday", "6:00 PM",
             swaps=[
                 # "Can I have them tonight?" at 5:15 PM LA (01:15 UTC the next day), answered 5:40 PM.
                 Swap(L(2027, 4, 13, 17, 15), L(2027, 4, 13, 18), L(2027, 4, 14, 18), L(2027, 4, 13, 17, 40)),
                 # Answered after the 6 PM start (7:30 PM): tonight still moves, no phantom missed handoff.
                 Swap(L(2027, 6, 8, 17, 0), L(2027, 6, 8, 18), L(2027, 6, 9, 18), L(2027, 6, 8, 19, 30)),
                 # One-off: A gives B a Saturday afternoon (with_parent=other).
                 Swap(L(2027, 8, 2, 9), L(2027, 8, 7, 12), L(2027, 8, 7, 16), L(2027, 8, 2, 12), by="A",
                      with_parent="other"),
             ],
             manual_override=(date(2027, 2, 10), "B")),
        Spec("ny-eow-fall", NY, 2, L(2027, 11, 3, 12), "every_other_weekend", "Friday", "6:00 PM"),
        Spec("ch-custom-ye", CH, 1, L(2027, 12, 31, 21),
             rules=dict(pattern="custom", anchor_date="2027-12-31", exchange_time="19:00", custom_cycle=list("ABB"))),
        Spec("hn-wowo", HN, 2, L(2027, 1, 1, 8), "week_on_week_off", "Wednesday", "3:00 PM", builder_holidays=True),
        Spec("px-223", PX, 3, L(2027, 1, 1, 8), "2-2-3", "Monday", "8:00 AM"),
        Spec("ny-3443", NY, 2, L(2027, 1, 1, 8), "3-4-4-3", "Thursday", "7:00 PM"),
        Spec("la-2255", LA, 1, L(2027, 1, 1, 8), "2-2-5-5", "Friday", "5:30 PM", builder_holidays=True),
        Spec("ch-223-edit", CH, 2, L(2027, 1, 1, 8), "2-2-3", "Monday", "6:00 PM",
             edit=Edit(L(2027, 11, 7, 20), "week_on_week_off", "Sunday", "6:00 PM")),
    ]


SIM_START = datetime(2027, 1, 1, 8, 0)  # UTC
SIM_END = datetime(2028, 2, 15, 12, 0)  # UTC


# ---------------------------------------------------------------------------
# Oracle plans for a spec
# ---------------------------------------------------------------------------

def _parse_hhmm(s: str) -> time:
    s = s.strip().lower()
    if s == "after school":
        return time(15, 0)
    hh, rest = s.split(":")
    mm, ampm = rest.split()
    h = int(hh) % 12 + (12 if ampm == "pm" else 0)
    return time(h, int(mm))


def builder_plan(tz: str, pattern: str, day: str, at: str, primary: str, holidays: bool, today: date) -> O.Plan:
    """The product rule: the schedule starts on the first transition day on or after today."""
    hol = builder_holidays_oracle() if holidays else ()
    if pattern == "every_other_weekend":
        anchor = today + timedelta(days=(4 - today.weekday()) % 7)
        ex = _parse_hhmm(at)
        return O.Plan(tz=tz, kind="eow", anchor=anchor, primary="B" if primary == "parent_b" else "A",
                      weekend=(4, ex, 6, ex), holidays=hol)
    wd = WEEKDAYS.index(day)
    anchor = today + timedelta(days=(wd - today.weekday()) % 7)
    return O.Plan(tz=tz, kind="cycle", anchor=anchor, cycle=O.CYCLES[pattern], exchange_time=_parse_hhmm(at),
                  holidays=hol)


def rules_plan(spec: Spec) -> O.Plan:
    r = spec.rules
    hol = tuple(o for _, o in RULE_HOLIDAYS) if spec.rule_holidays else ()
    anchor = date.fromisoformat(r["anchor_date"])
    if r["pattern"] == "primary_with_visits":
        vs = tuple(O.Visit(v["start_weekday"], time.fromisoformat(v["start_time"]), v["end_weekday"],
                           time.fromisoformat(v["end_time"]), v.get("every_other", False)) for v in r["visits"])
        return O.Plan(tz=spec.tz, kind="visits", anchor=anchor, visits=vs, holidays=hol)
    cyc = "".join(r["custom_cycle"]) if r["pattern"] == "custom" else O.CYCLES[r["pattern"]]
    if r.get("first_parent") == "B":
        cyc = O.flip(cyc)
    return O.Plan(tz=spec.tz, kind="cycle", anchor=anchor, cycle=cyc,
                  exchange_time=time.fromisoformat(r.get("exchange_time", "18:00")), holidays=hol)


# ---------------------------------------------------------------------------
# Runtime
# ---------------------------------------------------------------------------

app = None  # set in main()


class Parent:
    def __init__(self, uid: str, label: str):
        self.id, self.label = uid, label
        self.c = None

    def _headers(self):
        from app.core.security import create_access_token  # real clock (not patched)

        return {"Authorization": f"Bearer {create_access_token({'sub': self.id})}"}

    async def req(self, method: str, path: str, **kw):
        import httpx

        if self.c is None:
            self.c = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://sim/api/v1",
                                       timeout=120)
        return await self.c.request(method, path, headers=self._headers(), **kw)


@dataclass
class Fam:
    spec: Spec
    id: str = ""
    a: Parent = None
    b: Parent = None
    kids: List[str] = field(default_factory=list)
    plans: List[Tuple[datetime, O.Plan]] = field(default_factory=list)  # (effective utc, plan)
    ledger: O.Ledger = field(default_factory=O.Ledger)
    activated_at: Optional[datetime] = None
    agreement_id: str = ""
    rng: random.Random = None
    done_handoffs: set = field(default_factory=set)
    manual: Dict[Tuple[str, date], str] = field(default_factory=dict)

    @property
    def plan(self) -> O.Plan:
        return self.plans[-1][1]

    def pid(self, label: Optional[str]) -> Optional[str]:
        return {"A": self.a.id, "B": self.b.id}.get(label)

    def planned_at(self, t: datetime) -> Optional[str]:
        cur = None
        for eff, p in self.plans:
            if eff <= t:
                cur = p
        return cur.who_utc(t) if cur else None

    def utc(self, local: datetime) -> datetime:
        return O.to_utc(local, self.spec.tz)

    def local_today(self) -> date:
        return O.to_local(sim_clock.now(), self.spec.tz).date()


HORIZON = 84
ROLLER_EVERY = 1  # days between nightly roller runs (--roller-every)


def _set_plan(f: Fam, plan: O.Plan, at: datetime, first: bool = False) -> None:
    eff = O.to_utc(datetime.combine(O.to_local(at, f.spec.tz).date(), time(0)), f.spec.tz) if first else at
    f.plans.append((eff, plan))
    today = O.to_local(at, f.spec.tz).date()
    f.ledger.apply_plan(plan, at, today, O.to_local(SIM_END, f.spec.tz).date() + timedelta(days=HORIZON + 30))
    COUNTS["plan_changes"] += 1


async def make_family(spec: Spec) -> Fam:
    from app.core.database import AsyncSessionLocal
    from app.models.child import Child
    from app.models.family_file import FamilyFile
    from app.models.user import User, UserProfile

    suffix = uuid.uuid4().hex[:6]
    async with AsyncSessionLocal() as db:
        users = []
        for first in ("Alex", "Sam"):
            u = User(id=_id(), supabase_id=_id(), email=f"{first.lower()}.{spec.tag}.{suffix}@example.test",
                     first_name=first, last_name=spec.tag, is_active=True)
            db.add(u)
            await db.flush()
            db.add(UserProfile(id=_id(), user_id=u.id, first_name=first, last_name=spec.tag, timezone=spec.tz,
                               locale="en-US", country="US", subscription_tier="complete",
                               subscription_status="active"))
            users.append(u)
        fam = FamilyFile(id=_id(), family_file_number=f"FF-SIM-{suffix}", title=f"Sim {spec.tag}",
                         created_by=users[0].id, parent_a_id=users[0].id, parent_b_id=users[1].id,
                         status="active", timezone=spec.tz)
        db.add(fam)
        await db.flush()
        kids = []
        for i, first in enumerate(("Maya", "Leo", "Ava")[: spec.kids]):
            c = Child(id=_id(), family_file_id=fam.id, first_name=first, last_name=spec.tag,
                      date_of_birth=date(2015 + i * 2, 4, 12), status="active")
            db.add(c)
            kids.append(c.id)
        await db.commit()
    f = Fam(spec, fam.id, Parent(users[0].id, "A"), Parent(users[1].id, "B"), kids,
            rng=random.Random(f"{spec.tag}:{spec.seed}"))
    COUNTS["families"] += 1
    return f


async def seed_agreement(f: Fam, pattern: str, day: str, at: str, primary: str, holidays: bool,
                         rules: Optional[dict]) -> str:
    from app.core.database import AsyncSessionLocal
    from app.models.agreement import Agreement, AgreementSection

    async with AsyncSessionLocal() as db:
        ag = Agreement(id=_id(), family_file_id=f.id, title=f"SCA {f.spec.tag}", status="pending_approval",
                       agreement_version="v2_standard")
        if rules:
            from app.services.schedule_engine import ScheduleRules
            from app.services.schedule_engine import sync as schedule_sync

            data = dict(rules)
            data["timezone"] = f.spec.tz
            if f.spec.rule_holidays:
                data["holidays"] = [h for h, _ in RULE_HOLIDAYS]
            schedule_sync.store_rules(ag, ScheduleRules.model_validate(data))
        db.add(ag)
        sd = {"schedule_pattern": pattern or "custom", "transition_day": day, "transition_time": at,
              "primary_residence": primary}
        if holidays:
            sd["holiday_schedule"] = BUILDER_HOLIDAYS
        db.add(AgreementSection(id=_id(), agreement_id=ag.id, section_number="3", section_title="Parenting Time",
                                section_type="parenting_time", content="", display_order=3, structured_data=sd))
        await db.commit()
        return ag.id


async def approve_both(f: Fam, ag_id: str) -> dict:
    r1 = await f.a.req("POST", f"/agreements/{ag_id}/approve", json={"disclaimer_accepted": True})
    r2 = await f.b.req("POST", f"/agreements/{ag_id}/approve", json={"disclaimer_accepted": True})
    ok = r1.status_code == 200 and r2.status_code == 200 and r2.json().get("auto_activated") is True
    check(f"{f.spec.tag}: both approve -> agreement active", ok, f"{r1.text[:200]} | {r2.text[:300]}")
    return (r2.json() if r2.status_code == 200 else {}).get("activation_details") or {}


async def activate(f: Fam) -> None:
    s = f.spec
    f.agreement_id = await seed_agreement(f, s.pattern, s.day, s.at, s.primary, s.builder_holidays, s.rules)
    det = await approve_both(f, f.agreement_id)
    check(f"{s.tag}: activation made handoffs, no errors",
          (det.get("exchanges_created") or 0) > 0 and not det.get("errors"), str(det)[:300])
    if s.builder_holidays:
        check(f"{s.tag}: undated 'Winter Break' is flagged for the parents",
              any("Winter Break" in w for w in det.get("warnings") or []), str(det.get("warnings"))[:300])
    now = sim_clock.now()
    f.activated_at = now
    plan = rules_plan(s) if s.rules else builder_plan(s.tz, s.pattern, s.day, s.at, s.primary,
                                                      s.builder_holidays, f.local_today())
    _set_plan(f, plan, now, first=True)
    await verify_near_term(f, "after activation")


async def apply_edit(f: Fam) -> None:
    e = f.spec.edit
    ag = await seed_agreement(f, e.pattern, e.day, e.at, "equal", False, None)
    det = await approve_both(f, ag)
    check(f"{f.spec.tag}: replacement agreement generated handoffs", (det.get("exchanges_created") or 0) > 0,
          str(det)[:300])
    f.agreement_id = ag
    now = sim_clock.now()
    _set_plan(f, builder_plan(f.spec.tz, e.pattern, e.day, e.at, "equal", False, f.local_today()), now)
    await verify_near_term(f, "after agreement edit")


async def do_swap(f: Fam, sw: Swap, phase: str, state: dict) -> None:
    asker = f.a if sw.by == "A" else f.b
    other = f.b if sw.by == "A" else f.a
    if phase == "request":
        r = await asker.req("POST", f"/schedule-v2/family-files/{f.id}/change-requests", json={
            "start_local": sw.start_local.isoformat(), "end_local": sw.end_local.isoformat(),
            "with_parent": sw.with_parent, "reason": "Sim swap", "expires_in_hours": 72})
        check(f"{f.spec.tag}: change request created ({sw.start_local:%m-%d %H:%M})",
              r.status_code == 200 and r.json().get("status") == "pending", r.text[:300])
        state["req"] = r.json().get("id") if r.status_code == 200 else None
        return
    if not state.get("req"):
        return
    r = await other.req("POST", f"/schedule-v2/change-requests/{state['req']}/respond",
                        json={"approve": sw.approve})
    want = "approved" if sw.approve else "declined"
    check(f"{f.spec.tag}: change request {want}", r.status_code == 200 and r.json().get("status") == want,
          r.text[:300])
    if sw.approve:
        who = sw.by if sw.with_parent == "me" else ("A" if sw.by == "B" else "B")
        p = f.plan.copy()
        p.overrides.append((f.utc(sw.start_local), f.utc(sw.end_local), who))
        _set_plan(f, p, sim_clock.now())
    await verify_near_term(f, f"after swap {want}")


def outcome_for(f: Fam, at: datetime) -> str:
    s = f.spec
    if s.withhold and s.withhold[0] <= O.to_local(at, s.tz).date() < s.withhold[1]:
        return "missed"
    x = random.Random(f"{s.tag}:{at.isoformat()}").random()
    if x < 0.80:
        return "on_time"
    if x < 0.88:
        return "late"
    if x < 0.94:
        return "one_party"
    return "missed"


OFFSETS = {"on_time": timedelta(minutes=-5), "late": timedelta(minutes=25), "one_party": timedelta(minutes=2)}


async def do_handoff(f: Fam, entry: O.LedgerEntry, kind: str) -> None:
    """Check-ins for one handoff, through the API, as the parents would."""
    lo, hi = entry.at - timedelta(minutes=1), entry.at + timedelta(minutes=1)
    r = await f.a.req("GET", f"/exchanges/case/{f.id}/upcoming", params={
        "start_date": lo.isoformat() + "Z", "end_date": hi.isoformat() + "Z", "limit": 10})
    rows = [i for i in (r.json() if r.status_code == 200 else []) if i.get("status") == "scheduled"]
    if not check(f"{f.spec.tag}: handoff {O.to_local(entry.at, f.spec.tz):%Y-%m-%d %H:%M} exists to check in",
                 len(rows) == 1, f"{r.status_code} {len(rows)} rows"):
        return
    inst = rows[0]
    ex = inst.get("exchange") or {}
    check(f"{f.spec.tag}: handoff direction {entry.frm}->{entry.to}",
          (ex.get("from_parent_id"), ex.get("to_parent_id")) == (f.pid(entry.frm), f.pid(entry.to)),
          f"{ex.get('from_parent_id')}->{ex.get('to_parent_id')}")
    who = [f.pid(entry.frm), f.pid(entry.to)] if kind in ("on_time", "late") else [f.pid(entry.to)]
    for uid in who:
        p = f.a if uid == f.a.id else f.b
        r = await p.req("POST", f"/exchanges/instances/{inst['id']}/check-in", json={"notes": "sim"})
        check(f"{f.spec.tag}: check-in 200", r.status_code == 200, r.text[:200])
        COUNTS["checkins"] += 1
    entry.status = "completed" if kind in ("on_time", "late") else "missed"


# ---------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------

def _local_iso(s: str, tz: str) -> datetime:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if dt.tzinfo is not None:
        dt = dt.astimezone(tz=None).replace(tzinfo=None)
    return O.to_local(dt, tz)


def _utc_naive(s: str) -> datetime:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if dt.tzinfo is not None:
        from datetime import timezone as _tz

        dt = dt.astimezone(_tz.utc).replace(tzinfo=None)
    return dt


def oracle_nights(f: Fam, start: date, end: date) -> List[O.Night]:
    """Like O.nights but with the plan in force at each instant (plan history)."""
    plan_proxy = O.Plan(tz=f.spec.tz, kind="cycle", anchor=date(2000, 1, 1), cycle="A")
    plan_proxy.who_utc = lambda t: f.planned_at(t)  # type: ignore[method-assign]
    return O.nights(plan_proxy, f.ledger.live(), start, end, sim_clock.now())


async def verify_near_term(f: Fam, when: str) -> None:
    """Right after a plan change: the next 3 weeks of custody and handoffs."""
    today = f.local_today()
    end = today + timedelta(days=21)
    r = await f.b.req("GET", f"/schedule-v2/family-files/{f.id}/custody-days",
                      params={"start": today.isoformat(), "end": end.isoformat()})
    days = r.json().get("days", []) if r.status_code == 200 else []
    want = {n.day: n for n in oracle_nights(f, today, end)}
    bad = [(d["day"], d["planned_parent_id"] == f.a.id) for d in days
           if f.pid(want[date.fromisoformat(d["day"])].planned) != d["planned_parent_id"]]
    check(f"{f.spec.tag}: {when}: next 3 weeks planned nights match", r.status_code == 200 and len(days) == 21
          and not bad, f"{r.status_code} {bad[:4]}")
    now = sim_clock.now()
    r = await f.a.req("GET", f"/exchanges/case/{f.id}/upcoming", params={
        "start_date": now.isoformat() + "Z", "end_date": f.utc(datetime.combine(end, time(0))).isoformat() + "Z",
        "limit": 100})
    got = sorted((_utc_naive(i["scheduled_time"]), i["exchange"]["from_parent_id"], i["exchange"]["to_parent_id"])
                 for i in (r.json() if r.status_code == 200 else []))
    exp = sorted((e.at, f.pid(e.frm), f.pid(e.to)) for e in f.ledger.live()
                 if now <= e.at < f.utc(datetime.combine(end, time(0))) and e.status == "scheduled")
    check(f"{f.spec.tag}: {when}: upcoming handoffs match", got == exp,
          f"extra={[(O.to_local(g[0], f.spec.tz).isoformat()) for g in got if g not in exp][:4]} "
          f"missing={[(O.to_local(e[0], f.spec.tz).isoformat()) for e in exp if e not in got][:4]}")


async def final_checks(f: Fam) -> None:
    from sqlalchemy import select

    from app.core.database import AsyncSessionLocal
    from app.models.custody_day_record import CustodyDayRecord, DeterminationMethod
    from app.models.custody_exchange import CustodyExchange, CustodyExchangeInstance

    s, tz = f.spec, f.spec.tz
    now = sim_clock.now()
    today = f.local_today()
    first_day = O.to_local(f.activated_at, tz).date()
    horizon_end = today + timedelta(days=HORIZON - 1)

    # 1. Plan: preview (400 days from the first plan's anchor) vs oracle (no swaps).
    r = await f.a.req("POST", f"/schedule-v2/agreements/{f.agreement_id}/preview",
                      params={"start": today.isoformat(), "days": 400})
    if check(f"{s.tag}: preview 400 days", r.status_code == 200, r.text[:200]):
        body = r.json()
        base = f.plan.copy()
        base.overrides = []
        got = [(datetime.fromisoformat(h["at_local"]), h["from_parent_id"], h["to_parent_id"]) for h in body["handoffs"]]
        want = [(O.to_local(at, tz), f.pid(a), f.pid(b)) for at, a, b in base.handoffs(today, today + timedelta(days=400))]
        check(f"{s.tag}: preview handoffs == oracle (400 days)", got == want,
              f"extra={[g[0].isoformat() for g in got if g not in want][:3]} "
              f"missing={[w[0].isoformat() for w in want if w not in got][:3]}")
        blocks = [(datetime.fromisoformat(b["start_local"]), datetime.fromisoformat(b["end_local"]), b["parent"])
                  for b in body["blocks"]]
        wrong = []
        for k in range(400):
            d = today + timedelta(days=k)
            lt = datetime.combine(d, O.OVERNIGHT)
            who = next((p for a, b, p in blocks if a <= lt < b), None)
            if who != base.overnight(d):
                wrong.append(d.isoformat())
        check(f"{s.tag}: preview overnights == oracle (400 days)", not wrong, str(wrong[:5]))
        COUNTS["preview_days"] += 400

    # 2. Tracker: custody-days over the whole simulated life, in <=400-day chunks and by month.
    want_all = {n.day: n for n in oracle_nights(f, first_day, horizon_end + timedelta(days=1))}
    chunks, d = [], first_day
    while d <= horizon_end:
        e = min(d + timedelta(days=399), horizon_end + timedelta(days=1))
        chunks.append((d, e))
        d = e
    months, d = [], first_day
    while d <= horizon_end:
        nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
        months.append((d, min(nxt, horizon_end + timedelta(days=1))))
        d = nxt
    for label, ranges in (("year", chunks), ("month", months)):
        bad = []
        for a, b in ranges:
            r = await f.a.req("GET", f"/schedule-v2/family-files/{f.id}/custody-days",
                              params={"start": a.isoformat(), "end": b.isoformat()})
            if r.status_code != 200:
                bad.append((a.isoformat(), r.status_code))
                continue
            body = r.json()
            exp_planned = {f.a.id: 0, f.b.id: 0}
            exp_actual = {f.a.id: 0, f.b.id: 0}
            exp_missed = 0
            for day in body["days"]:
                n = want_all[date.fromisoformat(day["day"])]
                if (day["planned_parent_id"], day["actual_parent_id"]) != (f.pid(n.planned), f.pid(n.actual)):
                    bad.append((day["day"], "planned" if day["planned_parent_id"] != f.pid(n.planned) else "actual"))
                exp_planned[f.pid(n.planned)] += 1
                if n.day <= today:
                    exp_actual[f.pid(n.actual)] += 1
                    exp_missed += n.deviating
            if label == "year":
                if body["planned_overnights"] != exp_planned or body["actual_overnights_to_date"] != exp_actual \
                        or body["missed_days"] != exp_missed:
                    bad.append((a.isoformat(), "counts", body["planned_overnights"], exp_planned,
                                body["missed_days"], exp_missed))
        check(f"{s.tag}: custody-days planned/actual/counts == oracle by {label}", not bad, str(bad[:4]))
    days_checked = (horizon_end - first_day).days + 1
    COUNTS["family_days"] += days_checked

    # 3. Day records (per child) and /custody-time stats.
    async with AsyncSessionLocal() as db:
        recs = (await db.execute(select(CustodyDayRecord).where(CustodyDayRecord.family_file_id == f.id))).scalars().all()
    by = {(r.child_id, r.record_date): r for r in recs}
    bad = []
    for kid in f.kids:
        for k in range(days_checked):
            d = first_day + timedelta(days=k)
            if abs((d - today).days) <= 1:
                continue
            n = want_all[d]
            exp = f.manual.get((kid, d)) or f.pid(n.actual if d < today else n.planned)
            rec = by.get((kid, d))
            if rec is None or rec.custodial_parent_id != exp:
                bad.append((d.isoformat(), "none" if rec is None else rec.determination_method))
            COUNTS["child_days"] += 1
    check(f"{s.tag}: CustodyDayRecord per child per day == oracle", not bad, f"{len(bad)} wrong: {bad[:5]}")
    end_stats = today - timedelta(days=2)
    r = await f.a.req("GET", f"/custody-time/family/{f.id}/stats",
                      params={"start_date": first_day.isoformat(), "end_date": end_stats.isoformat()})
    if check(f"{s.tag}: custody-time family stats 200", r.status_code == 200, r.text[:200]) and first_day < end_stats:
        st = r.json()
        total = (end_stats - first_day).days + 1
        for ch in st.get("children", []):
            kid = ch.get("child_id")
            exp_a = sum(1 for k in range(total) if (f.manual.get((kid, first_day + timedelta(days=k)))
                        or f.pid(want_all[first_day + timedelta(days=k)].actual)) == f.a.id)
            pa = ch.get("parent_a", {}) if isinstance(ch.get("parent_a"), dict) else {}
            check(f"{s.tag}: stats days/percentage for parent A == oracle ({kid[:6]})",
                  pa.get("days") == exp_a and abs((pa.get("percentage") or 0) - round(exp_a / total * 100, 1)) < 0.11,
                  f"{pa} expected days={exp_a} pct={round(exp_a / total * 100, 1)}")

    # 4. Handoff instances in the DB: exactly the ledger (time, direction, outcome), no duplicates.
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(
            select(CustodyExchangeInstance, CustodyExchange)
            .join(CustodyExchange, CustodyExchange.id == CustodyExchangeInstance.exchange_id)
            .where(CustodyExchange.family_file_id == f.id, CustodyExchangeInstance.status != "cancelled")
        )).all()
    hz = f.utc(datetime.combine(horizon_end, time(0)))
    got = sorted((i.scheduled_time, x.from_parent_id, x.to_parent_id,
                  "missed" if i.status in ("missed", "one_party_present") else i.status)
                 for i, x in rows if i.scheduled_time < hz)
    exp = sorted((e.at, f.pid(e.frm), f.pid(e.to), e.status) for e in f.ledger.live() if e.at < hz)
    check(f"{s.tag}: every handoff instance == oracle ledger (time, direction, outcome)", got == exp,
          f"got {len(got)} want {len(exp)}; extra={[(O.to_local(g[0], tz).isoformat(), g[3]) for g in got if g not in exp][:4]} "
          f"missing={[(O.to_local(e[0], tz).isoformat(), e[3]) for e in exp if e not in got][:4]}")
    keys = [(i.exchange_id, i.scheduled_time) for i, _ in rows]
    check(f"{s.tag}: no duplicate handoffs", len(keys) == len(set(keys))
          and len({k[1] for k in keys}) == len(keys), f"{len(keys)} rows, {len(set(k[1] for k in keys))} times")
    COUNTS["handoffs"] += len(exp)

    # 5. Calendar API per month (future): scheduled handoffs shown == ledger.
    bad = []
    for a, b in months:
        if b <= today:
            continue
        lo, hi = f.utc(datetime.combine(a, time(0))), f.utc(datetime.combine(b, time(0)))
        r = await f.b.req("GET", f"/calendar/cases/{f.id}", params={
            "start_date": lo.isoformat() + "Z", "end_date": (hi - timedelta(seconds=1)).isoformat() + "Z"})
        got = sorted(_utc_naive(x["scheduled_time"]) for x in (r.json().get("exchanges", []) if r.status_code == 200 else [])
                     if x.get("status") in ("scheduled", "rescheduled") and _utc_naive(x["scheduled_time"]) < hz)
        exp = sorted(e.at for e in f.ledger.live() if lo <= e.at < hi and e.status == "scheduled" and e.at < hz)
        if got != exp:
            bad.append((a.isoformat(), len(got), len(exp)))
    check(f"{s.tag}: calendar API handoffs per month == oracle", not bad, str(bad[:4]))

    # 6. Manual override shows for that child only.
    if s.manual_override:
        d, who = s.manual_override
        r = await f.a.req("GET", f"/schedule-v2/family-files/{f.id}/custody-days",
                          params={"start": d.isoformat(), "end": (d + timedelta(days=1)).isoformat(),
                                  "child_id": f.kids[0]})
        day = (r.json().get("days") or [{}])[0] if r.status_code == 200 else {}
        check(f"{s.tag}: manual override honoured for that child", day.get("actual_parent_id") == f.pid(who)
              and day.get("method") == DeterminationMethod.MANUAL_OVERRIDE.value, str(day))


async def idempotency(fams: List[Fam]) -> None:
    from sqlalchemy import func, select

    from app.core.database import AsyncSessionLocal
    from app.models.custody_day_record import CustodyDayRecord
    from app.models.custody_exchange import CustodyExchangeInstance
    from app.models.custody_interval import CustodyInterval

    async def snapshot():
        async with AsyncSessionLocal() as db:
            ivs = (await db.execute(select(CustodyInterval.family_file_id, CustodyInterval.start_at,
                                           CustodyInterval.end_at, CustodyInterval.custodial_parent_id)
                                    .where(CustodyInterval.status == "active"))).all()
            inst = (await db.execute(select(CustodyExchangeInstance.exchange_id, CustodyExchangeInstance.scheduled_time,
                                            CustodyExchangeInstance.status))).all()
            recs = (await db.execute(select(func.count()).select_from(CustodyDayRecord))).scalar()
            total_iv = (await db.execute(select(func.count()).select_from(CustodyInterval))).scalar()
        return sorted(ivs), sorted(inst), recs, total_iv

    before = await snapshot()
    for _ in range(3):
        await nightly()
    after = await snapshot()
    check("rebuilds x3: active intervals unchanged", before[0] == after[0],
          f"{len(before[0])} -> {len(after[0])}")
    check("rebuilds x3: handoff instances unchanged", before[1] == after[1], f"{len(before[1])} -> {len(after[1])}")
    check("rebuilds x3: day records unchanged", before[2] == after[2], f"{before[2]} -> {after[2]}")
    check("rebuilds x3: no interval churn (no superseded rows written)", before[3] == after[3],
          f"{before[3]} -> {after[3]} interval rows")


async def nightly() -> None:
    from app.core.database import AsyncSessionLocal
    from app.services.schedule_roller import roll_custody_exchanges, roll_schedule_v2

    async with AsyncSessionLocal() as db:
        await roll_custody_exchanges(db)
        await db.commit()
    async with AsyncSessionLocal() as db:
        summ = await roll_schedule_v2(db)
        check("nightly roller: no errors", not summ.errors, str(summ.errors[:3]))


async def auto_close() -> None:
    from app.core.database import AsyncSessionLocal
    from app.services.custody_exchange import CustodyExchangeService

    async with AsyncSessionLocal() as db:
        await CustodyExchangeService.auto_close_expired_windows(db)


async def manual_override(f: Fam) -> None:
    d, who = f.spec.manual_override
    r = await f.b.req("POST", f"/custody-time/family/{f.id}/override", json={
        "child_id": f.kids[0], "parent_id": f.pid(who), "record_date": d.isoformat(), "reason": "Kept her home sick"})
    check(f"{f.spec.tag}: manual override saved", r.status_code == 200, r.text[:200])
    f.manual[(f.kids[0], d)] = f.pid(who)


# ---------------------------------------------------------------------------
# Main loop
# ---------------------------------------------------------------------------

async def run(only: Optional[str], quick: bool, shard: Optional[str] = None) -> None:
    global app
    sim_clock.set_now(SIM_START - timedelta(days=1))
    import app.models  # noqa: F401
    from app.main import app as fastapi_app

    app = fastapi_app
    sim_clock.set_now(SIM_START - timedelta(days=1))

    all_specs = [s for s in specs() if not only or only in s.tag]
    if quick:
        all_specs = all_specs[:6]
    if shard:  # "i/n": every n-th family, for parallel runs on separate databases
        i, n = map(int, shard.split("/"))
        all_specs = all_specs[i::n]
    fams = [await make_family(s) for s in all_specs]

    # Static timeline: (utc, order, label, coroutine factory)
    events: List[Tuple[datetime, int, str, Callable]] = []
    for f in fams:
        s = f.spec
        events.append((f.utc(s.activate_local), 1, f"{s.tag} activate", lambda f=f: activate(f)))
        if s.edit:
            events.append((f.utc(s.edit.at_local), 1, f"{s.tag} edit", lambda f=f: apply_edit(f)))
        for sw in s.swaps:
            st: dict = {}
            events.append((f.utc(sw.request_local), 2, f"{s.tag} swap req",
                           lambda f=f, sw=sw, st=st: do_swap(f, sw, "request", st)))
            events.append((f.utc(sw.answer_local), 2, f"{s.tag} swap answer",
                           lambda f=f, sw=sw, st=st: do_swap(f, sw, "answer", st)))
        if s.manual_override:
            d = s.manual_override[0] + timedelta(days=2)
            events.append((f.utc(datetime.combine(d, time(10))), 3, f"{s.tag} override",
                           lambda f=f: manual_override(f)))
    d = SIM_START.date()
    while datetime.combine(d, time(11)) < SIM_END:
        events.append((datetime.combine(d, time(11)), 0, "nightly", nightly))  # 3 AM Pacific
        d += timedelta(days=ROLLER_EVERY)
    events.sort(key=lambda e: (e[0], e[1]))

    def next_handoff(after: datetime):
        best = None
        for f in fams:
            if not f.plans:
                continue
            for e in f.ledger.live():
                if e.status != "scheduled" or (f.id, e.at) in f.done_handoffs:
                    continue
                kind = outcome_for(f, e.at)
                at = e.at + OFFSETS.get(kind, timedelta(minutes=45))
                if best is None or at < best[0]:
                    best = (at, f, e, kind)
                break  # ledger is sorted; first scheduled one is the next for this family
        return best

    i = 0
    clock = SIM_START
    last_close = clock
    while i < len(events):
        t, _, label, fn = events[i]
        nh = next_handoff(clock)
        if nh and nh[0] < t:
            at, f, e, kind = nh
            sim_clock.set_now(at)
            f.done_handoffs.add((f.id, e.at))
            if kind != "missed":
                await do_handoff(f, e, kind)
            else:
                e.status = "missed"
            clock = at
        else:
            sim_clock.set_now(t)
            await fn()
            clock = t
            i += 1
        if clock - last_close >= timedelta(hours=1):
            await auto_close()
            last_close = clock
        if label == "nightly" and clock.day <= ROLLER_EVERY and clock == t:
            print(f"  .. {clock:%Y-%m-%d}  checks so far {len(RESULTS)}, failures "
                  f"{sum(1 for r in RESULTS if not r[1])}", flush=True)

    sim_clock.set_now(SIM_END)
    await auto_close()
    await nightly()
    for f in fams:
        await final_checks(f)
    await idempotency(fams)


def recreate_db() -> None:
    import asyncpg

    name = _u.path.lstrip("/")

    async def _go():
        conn = await asyncpg.connect(user=_u.username or "postgres", password=_u.password or "postgres",
                                     host=_u.hostname, port=_u.port or 5432, database="postgres")
        await conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        await conn.execute(f'CREATE DATABASE "{name}"')
        await conn.close()

    asyncio.run(_go())
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--reuse-db", action="store_true")
    ap.add_argument("--quick", action="store_true", help="first 6 families only")
    ap.add_argument("--only", help="only families whose tag contains this")
    ap.add_argument("--shard", help="i/n: run every n-th family starting at i (use one database per shard)")
    ap.add_argument("--months", type=int, default=0, help="shorter run (default: until 2028-02-15)")
    ap.add_argument("--roller-every", type=int, default=1,
                    help="run the nightly roller every N simulated days (faster; horizon is 12 weeks)")
    args = ap.parse_args()
    global ROLLER_EVERY
    ROLLER_EVERY = max(1, args.roller_every)
    global SIM_END
    if args.months:
        SIM_END = SIM_START + timedelta(days=30 * args.months)
    if not args.reuse_db:
        print("Recreating database + migrations ...", flush=True)
        recreate_db()
    asyncio.run(run(args.only, args.quick, args.shard))
    failed = [r for r in RESULTS if not r[1]]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    print(f"families={COUNTS['families']} family-days checked={COUNTS['family_days']} "
          f"child-days (day records)={COUNTS['child_days']} preview days={COUNTS['preview_days']} "
          f"handoffs={COUNTS['handoffs']} check-ins={COUNTS['checkins']} plan changes={COUNTS['plan_changes']}")
    seen = set()
    for name, _, detail in failed:
        key = name.split(": ", 1)[-1][:60]
        if key in seen:
            continue
        seen.add(key)
        print(f"  FAIL {name}: {detail[:400]}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
