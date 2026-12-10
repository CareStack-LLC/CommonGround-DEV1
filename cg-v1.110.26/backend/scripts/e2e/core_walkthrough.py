"""Core co-parent walkthrough: onboarding, agreements, ClearFund, exports,
notifications, plan gating, account export/deletion, cross-family authz.

LOCAL ONLY. Drives a running backend as two co-parents of a fresh family
plus an outsider parent from a different family. Users are created directly
in the DB (registration needs a real Supabase), everything else goes through
the HTTP API.

    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_core_agree \
    SECRET_KEY=<same as the server> \
        python -m scripts.e2e.core_walkthrough --api http://localhost:8405

Exits non-zero if any check fails. Back-to-back runs within a few minutes can
hit the per-IP export rate limit (429). Stripe/email/AI must be unconfigured on
the server (no keys) — the walkthrough checks the no-key behaviour.
"""

import argparse
import asyncio
import hashlib
import io
import os
import sys
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from urllib.parse import urlparse

import httpx

url = os.environ.get("DATABASE_URL", "")


def _post_waiting_429(client, path, **kw):
    """POST; on the per-IP export limit (5/min) wait it out and retry."""
    import time as _time

    for _ in range(3):
        r = client.post(path, **kw)
        if r.status_code != 429:
            return r
        _time.sleep(int(r.json().get("retry_after", 30)) + 1)
    return r


# Must be in the server's allowed origins (its FRONTEND_URL).
_FE = os.environ.get("FRONTEND_URL", "http://localhost:3405").rstrip("/")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models.user import User, UserProfile  # noqa: E402
from app.services import feature_flags  # noqa: E402

FAILS: list[str] = []
RUN = uuid.uuid4().hex[:6]


def check(cond, label, detail=""):
    mark = "PASS" if cond else "FAIL"
    print(f"  [{mark}] {label}" + (f" — {detail}" if (detail and not cond) else ""))
    if not cond:
        FAILS.append(label)
    return cond


async def make_user(first, tier="complete"):
    email = f"{first.lower()}.{RUN}@example.com"
    async with AsyncSessionLocal() as db:
        uid = str(uuid.uuid4())
        db.add(User(id=uid, supabase_id=str(uuid.uuid4()), email=email, first_name=first,
                    last_name="Walk", is_active=True, email_verified=True))
        await db.flush()
        db.add(UserProfile(id=str(uuid.uuid4()), user_id=uid, first_name=first, last_name="Walk",
                           timezone="America/Los_Angeles", locale="en-US", country="US",
                           subscription_tier=tier,
                           subscription_status="active" if tier != "starter" else "active"))
        await db.commit()
    return uid, email, create_access_token({"sub": uid})


async def set_flag(fid, flag, on, uid):
    async with AsyncSessionLocal() as db:
        await feature_flags.set_flag(db, fid, flag, on, uid)
        await db.commit()


class Client:
    def __init__(self, api, token, name):
        self.c = httpx.Client(base_url=api + "/api/v1", timeout=60,
                              headers={"Authorization": f"Bearer {token}"} if token else {})
        self.name = name

    def __getattr__(self, m):
        return getattr(self.c, m)


# --------------------------------------------------------------------------
def onboarding(api, A, B, C):
    print("\n== Onboarding")
    a, b, c = A["c"], B["c"], C["c"]
    r = a.post("/family-files/", json={"title": f"Walk {RUN}", "parent_a_role": "mother",
                                       "state": "CA", "county": "Los Angeles"})
    check(r.status_code == 201, "A creates family file", r.text[:300])
    fid = r.json()["id"]
    r = c.post(f"/family-files/{fid}/accept")
    check(r.status_code == 403, "outsider cannot join a family file with no invite", r.text[:200])
    r = a.post(f"/family-files/{fid}/accept")
    check(r.status_code in (400, 403), "parent A cannot take the parent-B seat", r.text[:200])
    r = a.post(f"/family-files/{fid}/invite", json={"email": B["email"], "role": "father"})
    check(r.status_code == 200, "A invites B", r.text[:300])
    r = c.post(f"/family-files/{fid}/accept")
    check(r.status_code in (403, 400, 404), "outsider C cannot accept B's invite", r.text[:200])
    r = b.get("/family-files/invitations")
    check(r.status_code == 200 and fid in r.text, "B sees pending invitation", r.text[:300])
    r = b.post(f"/family-files/{fid}/accept")
    check(r.status_code == 200, "B accepts invitation", r.text[:300])
    r = c.post(f"/family-files/{fid}/accept")
    check(r.status_code == 403, "outsider cannot replace B after join", r.text[:200])
    kids = []
    for first, dob in (("Ava", "2016-05-01"), ("Ben", "2019-11-20")):
        r = a.post(f"/family-files/{fid}/children", json={"first_name": first, "last_name": "Walk",
                                                         "date_of_birth": dob})
        check(r.status_code == 200, f"A adds child {first}", r.text[:300])
        kids.append(r.json()["id"])
    for k in kids:
        r = a.post(f"/family-files/{fid}/children/{k}/approve")
        st = r.json().get("status") if r.status_code == 200 else None
        check(st != "active", "A alone cannot activate own child", r.text[:200])
        r = b.post(f"/family-files/{fid}/children/{k}/approve")
        check(r.status_code == 200 and r.json().get("status") == "active", "B approves child", r.text[:300])
    r = c.get(f"/family-files/{fid}")
    check(r.status_code in (403, 404), "outsider cannot read family file", str(r.status_code))
    r = c.get(f"/family-files/{fid}/children")
    check(r.status_code in (403, 404), "outsider cannot list children", str(r.status_code))
    for who in (A, B):
        r = who["c"].get(f"/dashboard/summary/{fid}")
        check(r.status_code == 200, f"dashboard summary for {who['name']}", r.text[:300])
        r2 = who["c"].get(f"/family-files/{fid}")
        if r2.status_code == 200:
            d = r2.json()
            check(len(d.get("children", [])) == 2, f"{who['name']} sees 2 children", str(d.get("children"))[:200])
            check(d.get("parent_b_id") == B["id"] or (d.get("parent_b") or {}).get("id") == B["id"],
                  f"{who['name']} sees B as co-parent", str(d)[:300])
    r = c.get(f"/dashboard/summary/{fid}")
    check(r.status_code in (403, 404), "outsider cannot read dashboard", str(r.status_code))
    r = httpx.get(api + f"/api/v1/dashboard/summary/{fid}")
    check(r.status_code == 401, "unauthenticated dashboard → 401", str(r.status_code))
    return fid, kids


# --------------------------------------------------------------------------
SECTION_DATA = {
    "4": {"schedule_pattern": "week_on_week_off", "primary_residence": "equal",
          "transition_day": "Friday", "transition_time": "5:00 PM"},
    "8": {"exchange_location": "school", "exchange_location_address": "100 Main St, Los Angeles, CA"},
    "15": {"split_ratio": "60/40", "reimbursement_window": "30_days", "documentation_required": True},
}


def _pdf_text(blob):
    from pypdf import PdfReader
    return "\n".join((pg.extract_text() or "") for pg in PdfReader(io.BytesIO(blob)).pages)


async def _force_active_in_other_family(C):
    """Give the outsider family an ACTIVE agreement (it has no co-parent to
    approve one), so we can check activating ours leaves it alone."""
    from sqlalchemy import select
    from app.models.agreement import Agreement
    r = C["c"].post(f"/family-files/{C['fid']}/agreements", json={"agreement_version": "co-operative"})
    aid = r.json()["id"]
    async with AsyncSessionLocal() as db:
        ag = (await db.execute(select(Agreement).where(Agreement.id == aid))).scalar_one()
        ag.status = "active"
        await db.commit()
    return aid


async def _agreement_status(aid):
    from sqlalchemy import select
    from app.models.agreement import Agreement
    async with AsyncSessionLocal() as db:
        return (await db.execute(select(Agreement.status).where(Agreement.id == aid))).scalar_one()


async def section_agreements(ctx):
    print("\n== Agreements")
    A, B, C, fid = ctx["A"], ctx["B"], ctx["C"], ctx["fid"]
    a, b, c = A["c"], B["c"], C["c"]
    other_aid = await _force_active_in_other_family(C)

    r = a.post(f"/family-files/{fid}/agreements", json={"title": "Walk Agreement",
                                                       "agreement_version": "comprehensive"})
    check(r.status_code == 201, "A creates 18-section agreement", r.text[:300])
    aid = r.json()["id"]
    ctx["agreement_id"] = aid
    r = c.post(f"/family-files/{fid}/agreements", json={"agreement_version": "comprehensive"})
    check(r.status_code in (403, 404), "outsider cannot create agreement in family", str(r.status_code))
    r = a.get(f"/agreements/{aid}")
    secs = r.json()["sections"]
    check(len(secs) == 18, "agreement has 18 sections", str(len(secs)))
    r = c.get(f"/agreements/{aid}")
    check(r.status_code in (403, 404), "outsider cannot read agreement", str(r.status_code))
    sec0 = secs[0]["id"]
    r = c.put(f"/agreements/sections/{sec0}", json={"content": "hijack"})
    check(r.status_code in (403, 404), "outsider cannot edit section", str(r.status_code))
    for i, s in enumerate(secs):
        n = s["section_number"]
        data = {"marker": f"WALKSEC{n}X", **SECTION_DATA.get(n, {})}
        who = a if i % 2 == 0 else b  # both parents co-author
        r = who.put(f"/agreements/sections/{s['id']}", json={"content": f"Section {n} text WALKSEC{n}X",
                                                             "structured_data": data})
        if not check(r.status_code == 200 and r.json()["is_completed"], f"fill section {n}", r.text[:200]):
            break
    r = a.get(f"/agreements/{aid}")
    check(r.json()["completion_percentage"] == 100, "completion 100%", str(r.json().get("completion_percentage")))

    r = a.get(f"/agreements/{aid}/pdf")
    ok = check(r.status_code == 200 and r.content[:4] == b"%PDF", "draft PDF renders", r.text[:200])
    if ok:
        txt = _pdf_text(r.content)
        flat = txt.replace("\n", "").replace(" ", "")
        missing = [n for n in range(1, 19) if f"WALKSEC{n}X" not in flat]
        check(not missing, "PDF contains every section's content", f"missing {missing}")
        low = txt.lower()
        bad = [w for w in ("court-ready", "court ready", "admissible") if w in low]
        check(not bad, "PDF has no court-ready/admissible claims", str(bad))
    r = c.get(f"/agreements/{aid}/pdf")
    check(r.status_code in (403, 404), "outsider cannot download PDF", str(r.status_code))

    r = c.post(f"/agreements/{aid}/submit")
    check(r.status_code in (403, 404), "outsider cannot submit", str(r.status_code))
    r = a.post(f"/agreements/{aid}/submit")
    check(r.status_code == 200 and r.json()["status"] == "pending_approval", "A submits", r.text[:300])
    r = b.get("/notifications")
    check("Agreement ready for your review" in r.text, "B notified when A submits", r.text[:200])
    r = b.put(f"/agreements/sections/{sec0}", json={"content": "late edit"})
    check(r.status_code == 400, "no edits once submitted", str(r.status_code))
    r = a.post(f"/agreements/{aid}/approve", json={"disclaimer_accepted": False})
    check(r.status_code == 400, "approval requires disclaimer", str(r.status_code))
    r = c.post(f"/agreements/{aid}/approve", json={"disclaimer_accepted": True})
    check(r.status_code in (403, 404), "outsider cannot approve", str(r.status_code))
    r = a.post(f"/agreements/{aid}/approve", json={"disclaimer_accepted": True})
    check(r.status_code == 200 and r.json()["petitioner_approved"] and r.json()["status"] == "pending_approval",
          "A approves (still pending)", r.text[:300])
    r = a.post(f"/agreements/{aid}/approve", json={"disclaimer_accepted": True})
    check(r.status_code == 400, "A cannot approve twice", str(r.status_code))
    r = a.post(f"/agreements/{aid}/activate")
    check(r.status_code == 400, "cannot activate before both approve", str(r.status_code))
    r = b.get("/notifications")
    check(r.status_code == 200 and "Agreement needs your approval" in r.text, "B notified to approve", r.text[:300])
    r = b.post(f"/agreements/{aid}/approve", json={"disclaimer_accepted": True})
    j = r.json()
    check(r.status_code == 200 and j["status"] == "active" and j["auto_activated"], "B approves → auto-activated",
          r.text[:400])
    det = j.get("activation_details") or {}
    check(det.get("split_ratio_set"), "activation set split ratio", str(det))
    check((det.get("exchanges_created") or 0) > 0, "activation created exchanges", str(det))
    check(await _agreement_status(other_aid) == "active",
          "other family's active agreement untouched by our activation")
    r = a.get(f"/agreements/{aid}/versions")
    check(r.status_code == 200 and len(r.json()) >= 1, "version history has a snapshot", r.text[:300])
    r = c.get(f"/agreements/{aid}/versions")
    check(r.status_code in (403, 404), "outsider cannot read versions", str(r.status_code))
    r = a.get(f"/family-files/{fid}")
    ratio = r.json().get("expense_split_ratio") if r.status_code == 200 else None

    # Second agreement replaces the first within the family only.
    r = a.post(f"/family-files/{fid}/agreements", json={"agreement_version": "co-operative"})
    aid2 = r.json()["id"]
    for s in a.get(f"/agreements/{aid2}").json()["sections"]:
        a.put(f"/agreements/sections/{s['id']}", json={"content": "x", "structured_data": {"k": 1}})
    a.post(f"/agreements/{aid2}/submit")
    a.post(f"/agreements/{aid2}/approve", json={"disclaimer_accepted": True})
    r = b.post(f"/agreements/{aid2}/approve", json={"disclaimer_accepted": True})
    check(r.status_code == 200 and r.json()["status"] == "active", "second agreement activates", r.text[:300])
    check(await _agreement_status(aid) == "inactive", "first agreement deactivated (same family)")
    check(await _agreement_status(other_aid) == "active", "other family's agreement still active")
    r = c.post(f"/agreements/{aid2}/deactivate")
    check(r.status_code in (403, 404), "outsider cannot deactivate", str(r.status_code))
    r = c.post(f"/agreements/{aid2}/accept-default")
    check(r.status_code in (403, 404), "outsider cannot accept-default", str(r.status_code))
    r = c.delete(f"/agreements/{aid2}")
    check(r.status_code in (403, 404), "outsider cannot delete", str(r.status_code))

    # QuickAccords
    r = a.post(f"/quick-accords/family-file/{fid}", json={"title": "Weekend trip to SD",
                                                         "purpose_category": "travel",
                                                         "purpose_description": "Trip"})
    if check(r.status_code in (200, 201), "A creates QuickAccord", r.text[:300]):
        qid = r.json()["id"]
        r = c.get(f"/quick-accords/{qid}")
        check(r.status_code in (403, 404), "outsider cannot read QuickAccord", str(r.status_code))
        r = a.post(f"/quick-accords/{qid}/submit")
        check(r.status_code == 200, "A submits QuickAccord", r.text[:300])
        r = c.post(f"/quick-accords/{qid}/approve")
        check(r.status_code in (403, 404), "outsider cannot approve QuickAccord", str(r.status_code))
        r = b.post(f"/quick-accords/{qid}/approve")
        check(r.status_code == 200 and r.json().get("status") == "active", "B approves QuickAccord → active",
              r.text[:300])


# --------------------------------------------------------------------------
def _png():
    import struct
    import zlib

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    raw = b"\x00\xff\x00\x00"
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def _expense(who, fid, title, amount, **kw):
    body = {"case_id": fid, "purpose_category": "medical", "title": title, "total_amount": str(amount),
            "source_type": "request", **kw}
    return who.post("/clearfund/obligations/", json=body)


def D(x):
    return Decimal(str(x))


async def section_clearfund(ctx):
    print("\n== ClearFund (expense_approval OFF)")
    A, B, C, fid = ctx["A"], ctx["B"], ctx["C"], ctx["fid"]
    a, b, c = A["c"], B["c"], C["c"]
    await set_flag(fid, "expense_approval", False, A["id"])
    r = a.get(f"/clearfund/splits/{fid}")
    split_a = r.json().get("global_parent_a_percentage") if r.status_code == 200 else None
    check(r.status_code == 200, "split endpoint", r.text[:200])
    if split_a is None:
        split_a = 50
    print(f"     (family split: parent A {split_a}%)")
    r = c.get(f"/clearfund/splits/{fid}")
    check(r.status_code in (403, 404), "outsider cannot read split", str(r.status_code))

    r = _expense(a, fid, "Dentist visit", "250.00", child_ids=ctx["kids"][:1])
    check(r.status_code == 201, "A creates expense", r.text[:300])
    o1 = r.json()
    check(o1["status"] == "open", "flag OFF → expense opens immediately", o1.get("status"))
    exp_a = (D("250") * D(split_a) / 100)
    check(D(o1["petitioner_share"]) == exp_a and D(o1["respondent_share"]) == D("250") - exp_a,
          "split follows the agreement percentage", f"{o1['petitioner_share']}/{o1['respondent_share']}")
    r = _expense(c, fid, "Outsider expense", "10")
    check(r.status_code in (403, 404), "outsider cannot create expense in family", str(r.status_code))
    r = c.get(f"/clearfund/obligations/{o1['id']}")
    check(r.status_code in (403, 404), "outsider cannot read expense", str(r.status_code))
    r = c.get("/clearfund/obligations/", params={"case_id": fid})
    check(r.status_code in (403, 404), "outsider cannot list expenses", str(r.status_code))
    r = c.post(f"/clearfund/obligations/{o1['id']}/fund", json={"amount": "1"})
    check(r.status_code in (403, 404), "outsider cannot fund", str(r.status_code))
    r = b.post(f"/clearfund/obligations/{o1['id']}/respond", json={"approve": True})
    check(r.status_code == 409, "respond on open expense → 409", str(r.status_code))

    # Funding: A pays exactly; B overpays (capped at share). Both are the
    # parent's own word (no Stripe) → pending until the other parent confirms.
    r = a.post(f"/clearfund/obligations/{o1['id']}/fund", json={"amount": str(exp_a), "payment_method": "cash"})
    check(r.status_code == 200 and r.json().get("status") == "pending_confirmation",
          "A reports their share → pending confirmation", r.text[:300])
    led_a = r.json().get("ledger_id")
    r = a.get(f"/clearfund/obligations/{o1['id']}")
    check(D(r.json()["amount_funded"]) == D("0"), "reported payment doesn't count yet", r.json().get("amount_funded"))
    r = b.get("/notifications")
    check("reported a $" in r.text, "B notified of A's reported payment")
    r = a.post(f"/clearfund/ledger/{led_a}/confirm")
    check(r.status_code == 403, "reporter cannot confirm own payment", str(r.status_code))
    r = c.post(f"/clearfund/ledger/{led_a}/confirm")
    check(r.status_code in (403, 404), "outsider cannot confirm", str(r.status_code))
    r = b.post(f"/clearfund/ledger/{led_a}/confirm")
    check(r.status_code == 200 and r.json().get("confirmation_status") == "confirmed"
          and r.json().get("counts_as_paid") is True, "B confirms A's payment", r.text[:300])
    r = b.post(f"/clearfund/obligations/{o1['id']}/fund", json={"amount": "999", "payment_method": "cash"})
    check(r.status_code == 200, "B reports (over)payment", r.text[:300])
    led_b = r.json().get("ledger_id")
    check(D(r.json().get("amount_reported", "0")) == D("250") - exp_a, "B's report capped at share",
          r.json().get("amount_reported"))
    r = a.post(f"/clearfund/ledger/{led_b}/dispute", json={"note": "Haven't received it yet"})
    check(r.status_code == 200 and r.json().get("confirmation_status") == "disputed"
          and r.json().get("dispute_note") == "Haven't received it yet", "A disputes B's report with a note",
          r.text[:300])
    r = a.get("/clearfund/ledger/", params={"case_id": fid})
    row = next((i for i in r.json().get("items", []) if i["id"] == led_b), {})
    check(row.get("confirmation_status") == "disputed" and row.get("counts_as_paid") is False
          and row.get("reported_by_name"), "disputed payment stays visible, not counted", str(row)[:300])
    r = b.post(f"/clearfund/ledger/{led_b}/withdraw")
    check(r.status_code == 200 and r.json().get("confirmation_status") == "withdrawn", "B withdraws the report",
          r.text[:200])
    r = b.post(f"/clearfund/obligations/{o1['id']}/fund", json={"amount": "999", "payment_method": "cash"})
    led_b = r.json().get("ledger_id")
    r = a.post(f"/clearfund/ledger/{led_b}/confirm")
    check(r.status_code == 200, "A confirms B's new report", r.text[:200])
    r = a.get(f"/clearfund/obligations/{o1['id']}")
    check(r.json()["status"] == "funded" and D(r.json()["amount_funded"]) == D("250"),
          "expense fully funded at 250", str(r.json().get("amount_funded")))

    r = _expense(b, fid, "School supplies", "80", purpose_category="education", override_agreement_split=True,
                 petitioner_percentage=25)
    o2 = r.json()
    check(r.status_code == 201 and D(o2["petitioner_share"]) == D("20"), "override split 25/75", r.text[:200])
    r = a.post(f"/clearfund/obligations/{o2['id']}/fund", json={"amount": "5"})
    check(r.status_code == 200, "A partially funds", r.text[:200])
    r = b.post(f"/clearfund/ledger/{r.json().get('ledger_id')}/confirm")
    check(r.status_code == 200, "B confirms A's partial payment", r.text[:200])
    r = _expense(a, fid, "Cancelled thing", "40")
    o3 = r.json()
    r = a.post(f"/clearfund/obligations/{o3['id']}/cancel", json={"reason": "Bought by grandparents instead"})
    check(r.status_code == 200 and r.json()["status"] == "cancelled", "A cancels an expense", r.text[:200])

    # Receipts (upload_safety runs before storage).
    r = a.post(f"/clearfund/obligations/{o1['id']}/receipt/upload", params={"amount": "250"},
               files={"file": ("r.png", b"MZ\x90\x00not a png at all", "image/png")})
    check(r.status_code in (400, 415, 422), "disguised non-image receipt rejected", f"{r.status_code} {r.text[:150]}")
    r = c.post(f"/clearfund/obligations/{o1['id']}/receipt/upload", params={"amount": "250"},
               files={"file": ("r.png", _png(), "image/png")})
    check(r.status_code in (403, 404), "outsider cannot upload receipt", str(r.status_code))
    r = a.post(f"/clearfund/obligations/{o1['id']}/receipt/upload", params={"amount": "250"},
               files={"file": ("r.png", _png(), "image/png")})
    print(f"     (real receipt upload → {r.status_code}; needs Supabase Storage)")
    check(r.status_code != 500 or "upload" in r.text.lower(), "receipt upload fails cleanly without storage",
          r.text[:200])
    r = a.post(f"/clearfund/obligations/{o1['id']}/receipt", params={
        "receipt_url": "javascript:alert(1)", "receipt_file_name": "x.png", "amount": "1"})
    check(r.status_code in (400, 422), "receipt URL must be http(s)", f"{r.status_code}")

    # Balances & ledger — compute expectations independently.
    sh = {o1["id"]: (exp_a, D("250") - exp_a), o2["id"]: (D("20"), D("60"))}
    paid_a = exp_a + D("5")
    paid_b = D("250") - exp_a
    owed_a = exp_a + D("20")
    owed_b = (D("250") - exp_a) + D("60")
    for who in (A, B):
        r = who["c"].get("/clearfund/ledger/balance", params={"case_id": fid})
        if not check(r.status_code == 200, f"balance for {who['name']}", r.text[:200]):
            continue
        bal = r.json()
        check(D(bal["petitioner_balance"]) == owed_a - paid_a,
              f"{who['name']}: parent A balance = owed - paid", f"{bal['petitioner_balance']} vs {owed_a - paid_a}")
        check(D(bal["respondent_balance"]) == owed_b - paid_b,
              f"{who['name']}: parent B balance = owed - paid", f"{bal['respondent_balance']} vs {owed_b - paid_b}")
        check(D(bal["petitioner_owes_respondent"]) == D("15") and D(bal["respondent_owes_petitioner"]) == D("60"),
              f"{who['name']}: open amounts (A 15, B 60)",
              f"{bal['petitioner_owes_respondent']}/{bal['respondent_owes_petitioner']}")
    r = c.get("/clearfund/ledger/balance", params={"case_id": fid})
    check(r.status_code in (403, 404), "outsider cannot read balance", str(r.status_code))
    r = a.get("/clearfund/ledger/", params={"case_id": fid})
    if check(r.status_code == 200, "ledger lists", r.text[:200]):
        items = r.json()["items"]
        tot = sum(D(i["amount"]) for i in items if i.get("counts_as_paid", True))
        check(tot == paid_a + paid_b, "ledger total = money actually applied", f"{tot} vs {paid_a + paid_b}")
    r = c.get("/clearfund/ledger/", params={"case_id": fid})
    check(r.status_code in (403, 404), "outsider cannot read ledger", str(r.status_code))
    r = c.post("/clearfund/ledger/prepayment", params={"case_id": fid},
               json={"amount": "1000", "description": "fake credit"})
    check(r.status_code in (403, 404), "outsider cannot post prepayment", str(r.status_code))

    # Stripe paths without a key: must fail cleanly, never 500 / never mark paid.
    r = b.post("/wallets/pay-obligation", json={"obligation_id": o2["id"], "amount": "60",
                                                 "payment_source": "card", "payment_method_id": "pm_card_visa"})
    check(r.status_code in (400, 402, 403, 409, 503), "card payment without Stripe key fails cleanly",
          f"{r.status_code} {r.text[:200]}")
    r = b.post(f"/wallets/obligations/{o2['id']}/checkout-session", json={})
    check(r.status_code in (400, 402, 403, 409, 422, 503), "checkout-session without Stripe key fails cleanly",
          f"{r.status_code} {r.text[:200]}")
    r = a.get(f"/clearfund/obligations/{o2['id']}")
    check(D(r.json()["amount_funded"]) == D("5"), "failed card payment did not mark anything paid",
          r.json().get("amount_funded"))

    print("\n== ClearFund (expense_approval ON)")
    await set_flag(fid, "expense_approval", True, A["id"])
    r = _expense(a, fid, "Soccer cleats", "120", purpose_category="sports")
    o4 = r.json()
    check(r.status_code == 201 and o4["status"] == "pending_approval", "flag ON → expense waits for approval",
          r.text[:200])
    r = b.get("/notifications")
    check("Expense needs your approval" in r.text, "B notified of pending expense")
    r = a.post(f"/clearfund/obligations/{o4['id']}/respond", json={"approve": True})
    check(r.status_code == 403, "creator cannot approve own expense", str(r.status_code))
    r = c.post(f"/clearfund/obligations/{o4['id']}/respond", json={"approve": True})
    check(r.status_code in (403, 404), "outsider cannot approve", str(r.status_code))
    r = a.post(f"/clearfund/obligations/{o4['id']}/fund", json={"amount": "10"})
    check(r.status_code == 409, "cannot fund before approval", str(r.status_code))
    r = b.post(f"/clearfund/obligations/{o4['id']}/respond", json={"approve": False})
    check(r.status_code == 400, "decline requires a reason", str(r.status_code))
    r = b.post(f"/clearfund/obligations/{o4['id']}/respond", json={"approve": False, "reason": "Already has cleats"})
    check(r.status_code == 200 and r.json()["status"] == "declined", "B declines with reason", r.text[:200])
    r = a.get("/notifications")
    check("Expense declined" in r.text, "A notified of decline")
    r = _expense(a, fid, "Tutor", "200", purpose_category="education")
    o5 = r.json()
    r = b.post(f"/clearfund/obligations/{o5['id']}/respond", json={"approve": True, "reason": "ok"})
    check(r.status_code == 200 and r.json()["status"] == "open", "B approves → open", r.text[:200])
    r = _expense(a, fid, "Pending one", "300")
    # Declined and still-pending expenses must not count as owed.
    owed_a2 = owed_a + D("200") * D(split_a) / 100
    owed_b2 = owed_b + D("200") - D("200") * D(split_a) / 100
    r = a.get("/clearfund/ledger/balance", params={"case_id": fid})
    bal = r.json()
    check(D(bal["petitioner_balance"]) == owed_a2 - paid_a and D(bal["respondent_balance"]) == owed_b2 - paid_b,
          "declined/pending expenses excluded from balances",
          f"{bal['petitioner_balance']}/{bal['respondent_balance']} vs {owed_a2 - paid_a}/{owed_b2 - paid_b}")
    await set_flag(fid, "expense_approval", False, A["id"])


# --------------------------------------------------------------------------
async def _insert_other_family_message(C, marker):
    """Outsider family has no co-parent to message, so write one directly."""
    from app.models.message import Message
    async with AsyncSessionLocal() as db:
        db.add(Message(family_file_id=C["fid"], sender_id=C["id"], recipient_id=C["id"], content=marker,
                       content_hash=hashlib.sha256(marker.encode()).hexdigest(), message_type="text",
                       sent_at=datetime.utcnow()))
        await db.commit()


async def section_exports(ctx):
    print("\n== Case export package")
    A, B, C, fid = ctx["A"], ctx["B"], ctx["C"], ctx["fid"]
    a, b, c = A["c"], B["c"], C["c"]
    mine, theirs = f"OURFAMILYMSG{RUN}", f"OTHERFAMILYMSG{RUN}"
    r = a.post("/messages/", json={"family_file_id": fid, "recipient_id": B["id"],
                                   "content": f"Thanks for the update about school {mine}"})
    check(r.status_code in (200, 201), "A sends a message for the export", f"{r.status_code} {r.text[:200]}")
    try:
        await _insert_other_family_message(C, theirs)
    except Exception as e:  # noqa: BLE001
        print("     (could not seed other family message:", e, ")")
    # Legacy /exports engine is Case-based: a family file gets a 410 pointing at /parent-reports.
    body = {"case_id": fid, "package_type": "court", "date_start": str(date.today() - timedelta(days=30))}
    r = a.post("/exports/", json=body)
    check(r.status_code == 410 and "/settings/reports" in r.text,
          "legacy /exports with a family file → 410 pointing at Reports", f"{r.status_code} {r.text[:150]}")
    r = c.post("/exports/", json=body)
    check(r.status_code in (403, 404), "outsider cannot export our family", str(r.status_code))

    # Parent reports (what the Reports page uses for family files).
    q = {"family_file_id": fid, "date_start": str(date.today() - timedelta(days=30)), "date_end": str(date.today())}
    r = c.post("/parent-reports/generate/communication", params=q)
    check(r.status_code in (403, 404), "outsider cannot generate our report", str(r.status_code))
    r = httpx.post(ctx["api"] + "/api/v1/parent-reports/generate/communication", params=q)
    check(r.status_code == 401, "unauthenticated report → 401", str(r.status_code))
    for rtype in ("communication", "agreement_status", "expense", "custody_time", "schedule",
                  "kidspace_communication"):
        r = _post_waiting_429(b, f"/parent-reports/generate/{rtype}", params=q)
        if not check(r.status_code == 200 and r.content[:4] == b"%PDF", f"report {rtype} renders",
                     f"{r.status_code} {r.text[:200]}"):
            continue
        digest = hashlib.sha256(r.content).hexdigest()
        check(digest == r.headers.get("x-sha256-hash"), f"report {rtype}: SHA-256 header matches bytes")
        rid = r.headers.get("x-report-id", "")
        v = httpx.get(ctx["api"] + f"/api/v1/verify/{rid}")
        check(v.status_code == 200 and v.json().get("sha256_hash") == digest,
              f"report {rtype}: public verify returns the same hash", v.text[:200])
        v2 = httpx.get(ctx["api"] + f"/api/v1/verify/{digest}")
        check(v2.status_code == 200 and v2.json().get("is_valid"), f"report {rtype}: verify-by-hash", v2.text[:150])
        txt = _pdf_text(r.content)
        flat = txt.replace("\n", "").replace(" ", "")
        check(theirs not in flat and f"Other{RUN}" not in flat, f"report {rtype}: no other family's data")
        low = txt.lower()
        check(not any(w in low for w in ("court-ready", "admissible")), f"report {rtype}: no admissibility claims",
              [w for w in ("court-ready", "admissible") if w in low])
        if rtype == "agreement_status":
            check("Walk" in txt or "Agreement" in txt, "agreement report names the agreement")
    tampered = "0" * 64
    v = httpx.get(ctx["api"] + f"/api/v1/verify/{tampered}")
    check(v.status_code == 404 or not v.json().get("is_valid"), "unknown hash does not verify", v.text[:150])



# --------------------------------------------------------------------------
async def _notify(uid, ntype, title, fid=None):
    from app.services.notification_service import notification_service
    async with AsyncSessionLocal() as db:
        n = await notification_service.create(db=db, user_id=uid, notification_type=ntype, title=title,
                                              body=f"{title} body", action_url="/family-files",
                                              family_file_id=fid, send_email=False)
        return n.id


async def section_notifications(ctx):
    print("\n== Notifications")
    A, B, C, fid = ctx["A"], ctx["B"], ctx["C"], ctx["fid"]
    a, b, c = A["c"], B["c"], C["c"]
    nid = await _notify(A["id"], "agreement_change", f"Inbox test {RUN}", fid)
    sos = await _notify(A["id"], "child_sos", f"Ava needs help {RUN}", fid)
    r = a.get("/notifications")
    j = r.json()
    check(r.status_code == 200 and any(i["id"] == nid for i in j["items"]), "A's inbox lists the notification")
    check(not any(i["title"].startswith("Inbox test") and i["id"] != nid for i in j["items"]), "no stray rows")
    r = b.get("/notifications")
    check(not any(i["id"] in (nid, sos) for i in r.json()["items"]), "B does not see A's notifications")
    r = a.get("/notifications", params={"unread_only": "true", "limit": 20})
    check(any(i["id"] == sos and i["notification_type"] == "child_sos" for i in r.json()["items"]),
          "help alert banner query returns the child_sos alert")
    before = a.get("/notifications/unread-count").json()["unread_count"]
    r = b.post("/notifications/mark-read", json={"notification_ids": [nid]})
    check(r.status_code == 200 and r.json()["updated"] == 0, "B cannot mark A's notification read", r.text)
    r = a.post("/notifications/mark-read", json={"notification_ids": [sos]})
    check(r.json()["updated"] == 1, "A acknowledges the help alert", r.text)
    after = a.get("/notifications/unread-count").json()["unread_count"]
    check(after == before - 1, "unread count drops by one", f"{before}->{after}")
    r = a.get("/notifications", params={"unread_only": "true"})
    check(not any(i["id"] == sos for i in r.json()["items"]), "acknowledged alert no longer shown")
    r = httpx.get(ctx["api"] + "/api/v1/notifications")
    check(r.status_code == 401, "unauthenticated inbox → 401", str(r.status_code))

    # Preferences page round-trip.
    r = a.get("/users/me/notifications")
    check(r.status_code == 200, "get notification preferences", r.text[:200])
    allf = {k: False for k in r.json()}
    r = a.put("/users/me/notifications", json=allf)
    check(r.status_code == 200 and not any(r.json().values()), "turn all notifications off", r.text[:200])
    r = a.get("/users/me/notifications")
    check(not any(r.json().values()), "all-off persists", r.text[:200])
    allt = {k: True for k in allf}
    a.put("/users/me/notifications", json=allt)
    check(all(a.get("/users/me/notifications").json().values()), "all-on persists")


async def section_gating(ctx):
    print("\n== Plan gating (free family, no Stripe key)")
    D = dict(zip(("id", "email", "tok"), await make_user("Dana", tier="web_starter")))
    E = dict(zip(("id", "email", "tok"), await make_user("Eli", tier="web_starter")))
    d, e = Client(ctx["api"], D["tok"], "D"), Client(ctx["api"], E["tok"], "E")
    r = d.post("/family-files/", json={"title": f"Free {RUN}"})
    check(r.status_code == 201, "free parent creates a family file", r.text[:200])
    ffid = r.json()["id"]
    r = d.post("/family-files/", json={"title": f"Free2 {RUN}"})
    check(r.status_code == 402, "free plan: second family file → 402", f"{r.status_code}")
    d.post(f"/family-files/{ffid}/invite", json={"email": E["email"]})
    e.post(f"/family-files/{ffid}/accept")
    kid = d.post(f"/family-files/{ffid}/children", json={"first_name": "Kai", "last_name": "Free",
                                                         "date_of_birth": "2018-01-01"}).json()["id"]
    e.post(f"/family-files/{ffid}/children/{kid}/approve")
    r = d.get("/subscriptions/current")
    check(r.status_code == 200, "subscription status loads without Stripe", r.text[:200])
    r = d.get("/subscriptions/features/kidspace")
    check(r.status_code == 200 and r.json().get("has_access") is False, "features API: kidspace off on free",
          r.text[:200])

    def is402(resp):
        try:
            return resp.status_code == 402 and resp.json().get("code") == "plan_upgrade_required"
        except Exception:  # noqa: BLE001
            return False
    r = d.post(f"/family-messaging/threads/{kid}/messages", json={"content": "hi"})
    check(is402(r), "free: KidSpace parent→child chat → 402", f"{r.status_code} {r.text[:150]}")
    r = d.post("/circle/", json={"family_file_id": ffid, "contact_name": "Grandma",
                                 "contact_email": f"gma.{RUN}@example.com", "relationship_type": "grandparent"})
    check(is402(r), "free: add Circle contact → 402", f"{r.status_code} {r.text[:150]}")
    r = d.post(f"/quick-accords/family-file/{ffid}", json={"title": "Trip", "purpose_category": "travel"})
    check(is402(r), "free: QuickAccord → 402", f"{r.status_code} {r.text[:150]}")
    q = {"family_file_id": ffid, "date_start": str(date.today()), "date_end": str(date.today())}
    r = _post_waiting_429(d, "/parent-reports/generate/communication", params=q)
    check(is402(r), "free: PDF report → 402", f"{r.status_code} {r.text[:150]}")
    r = d.post(f"/family-files/{ffid}/agreements", json={"agreement_version": "good_faith"})
    gf = r.json().get("id")
    if gf:
        r = d.get(f"/agreements/{gf}/pdf")
        check(is402(r), "free: agreement PDF → 402", f"{r.status_code} {r.text[:150]}")
    await set_flag(ffid, "expense_approval", True, D["id"])
    r = _expense(d, ffid, "Free expense", "30")
    check(r.status_code == 201 and r.json()["status"] == "open", "free: expense_approval flag can't grant (opens)",
          r.text[:150])
    oid = r.json().get("id")
    r = e.post("/wallets/pay-obligation", json={"obligation_id": oid, "amount": "15", "payment_source": "card",
                                                "payment_method_id": "pm_x"})
    check(is402(r), "free: card payment → 402", f"{r.status_code} {r.text[:150]}")
    r = d.post("/subscriptions/checkout", json={"plan_code": "plus", "success_url": f"{_FE}/ok", "cancel_url": f"{_FE}/no"})
    check(r.status_code in (400, 402, 500, 503) and r.status_code != 200, "checkout without Stripe key does not succeed",
          f"{r.status_code} {r.text[:150]}")
    check(r.status_code != 500, "checkout without Stripe key fails cleanly (not 500)", f"{r.status_code} {r.text[:150]}")
    r = d.get("/family-files/" + ffid)
    # Paid co-parent upgrades the whole family.
    async with AsyncSessionLocal() as db:
        from sqlalchemy import update
        from app.models.user import UserProfile
        await db.execute(update(UserProfile).where(UserProfile.user_id == E["id"]).values(subscription_tier="plus"))
        await db.commit()
    r = d.post(f"/quick-accords/family-file/{ffid}", json={"title": "Trip", "purpose_category": "travel"})
    check(r.status_code in (200, 201), "co-parent on Plus unlocks QuickAccords for the family", r.text[:150])
    r = d.post("/circle/", json={"family_file_id": ffid, "contact_name": "Grandma",
                                 "contact_email": f"gma.{RUN}@example.com", "relationship_type": "grandparent"})
    check(is402(r), "Plus still can't add Circle (Complete)", f"{r.status_code} {r.text[:150]}")


# --------------------------------------------------------------------------
async def section_account(ctx):
    print("\n== Account export / deletion")
    C = ctx["C"]
    c = C["c"]
    F = dict(zip(("id", "email", "tok"), await make_user("Finn")))
    G = dict(zip(("id", "email", "tok"), await make_user("Gia")))
    f, g = Client(ctx["api"], F["tok"], "F"), Client(ctx["api"], G["tok"], "G")
    ffid = f.post("/family-files/", json={"title": f"Del {RUN}"}).json()["id"]
    f.post(f"/family-files/{ffid}/invite", json={"email": G["email"]})
    g.post(f"/family-files/{ffid}/accept")
    kids = []
    for name in ("Hana", "Ivo"):
        k = f.post(f"/family-files/{ffid}/children", json={"first_name": name, "last_name": "Del",
                                                           "date_of_birth": "2015-03-03"}).json()["id"]
        g.post(f"/family-files/{ffid}/children/{k}/approve")
        kids.append(k)
    r = f.get("/users/me/export")
    j = r.json() if r.status_code == 200 else {}
    check(r.status_code == 200 and j.get("user_profile", {}).get("email") == F["email"]
          and len(j.get("children", [])) == 2, "parent data export (/users/me/export)", r.text[:200])
    r = f.get("/users/export-data")
    check(r.status_code == 200, "parent data export (/users/export-data)", r.text[:200])
    r = f.get(f"/child-data/{kids[0]}/export")
    ok = check(r.status_code == 200 and r.content[:2] == b"PK", "child data export ZIP", f"{r.status_code} {r.text[:200]}")
    if ok:
        import zipfile
        z = zipfile.ZipFile(io.BytesIO(r.content))
        blob = b"".join(z.read(n) for n in z.namelist())
        check(b"Hana" in blob and b"Ivo" not in blob, "child export holds only that child")
    for path in (f"/child-data/{kids[0]}/export", f"/child-data/{kids[0]}/summary"):
        r = c.get(path)
        check(r.status_code in (403, 404), f"outsider blocked: GET {path.split('/')[-1]}", str(r.status_code))
    r = c.post(f"/child-data/{kids[0]}/deletion-token", json={"scope": "all"})
    check(r.status_code in (403, 404), "outsider cannot get a child deletion token", str(r.status_code))
    tok = f.post(f"/child-data/{kids[0]}/deletion-token", json={"scope": "all"}).json()["token"]
    r = g.request("DELETE", f"/child-data/{kids[0]}", json={"confirmation_token": tok, "confirm_name": "Hana"})
    check(r.status_code == 400, "deletion token is bound to the parent who asked", str(r.status_code))
    r = f.request("DELETE", f"/child-data/{kids[0]}", json={"confirmation_token": tok, "confirm_name": "Wrong"})
    check(r.status_code == 400, "child deletion needs the child's name", str(r.status_code))
    r = f.request("DELETE", f"/child-data/{kids[0]}", json={"confirmation_token": tok, "confirm_name": "hana"})
    check(r.status_code == 200, "child data deleted", f"{r.status_code} {r.text[:200]}")
    r = g.get(f"/family-files/{ffid}/children")
    names = [k["first_name"] for k in r.json().get("items", [])]
    check("Hana" not in names and "Ivo" in names, "co-parent sees deleted child gone, sibling kept", str(names))

    r = f.request("DELETE", "/users/me")
    check(r.status_code == 204, "parent deletes account", f"{r.status_code} {r.text[:200]}")
    r = f.get("/auth/me")
    check(r.status_code in (401, 403), "deleted parent's token is rejected", str(r.status_code))
    r = g.get(f"/family-files/{ffid}")
    check(r.status_code == 200, "co-parent keeps the family file", f"{r.status_code}")
    r = g.get(f"/family-files/{ffid}/children")
    check(r.status_code == 200 and any(k["first_name"] == "Ivo" for k in r.json().get("items", [])),
          "children stay with the remaining parent", r.text[:200])

    # Settings > Account uses the 30-day scheduled deletion.
    r = g.post("/users/request-deletion")
    check(r.status_code == 200 and r.json().get("deletion_scheduled"), "co-parent schedules deletion", r.text[:200])
    # The server schedules in UTC; this machine's local date can be a day behind.
    exp = (datetime.utcnow().date() + timedelta(days=30)).isoformat()
    check(r.json().get("deletion_date") == exp, "deletion date is 30 days out", r.text[:200])
    check(g.get("/auth/me").status_code == 200, "account still usable during grace period")
    from app.services import retention
    async with AsyncSessionLocal() as db:
        res = await retention.account_deletions(db, datetime.utcnow() + timedelta(days=31), dry_run=False)
        await db.commit()
    check(not res.errors, "retention job finalises the scheduled deletion", str(res.errors))
    check(g.get("/auth/me").status_code in (401, 403), "token rejected after scheduled deletion runs")


def section_authz(ctx):
    print("\n== Unauthenticated access")
    fid, api = ctx["fid"], ctx["api"]
    aid = ctx.get("agreement_id", str(uuid.uuid4()))
    paths = [("GET", f"/family-files/{fid}"), ("GET", f"/agreements/{aid}"), ("GET", f"/agreements/{aid}/pdf"),
             ("POST", f"/agreements/{aid}/approve"), ("POST", f"/agreements/{aid}/accept-default"),
             ("GET", f"/clearfund/obligations/?case_id={fid}"), ("GET", f"/clearfund/ledger/?case_id={fid}"),
             ("GET", f"/clearfund/ledger/balance?case_id={fid}"), ("POST", f"/clearfund/ledger/prepayment?case_id={fid}"),
             ("GET", f"/exports/case/{fid}"), ("GET", f"/dashboard/summary/{fid}"),
             ("GET", "/notifications"), ("GET", "/users/me/export"), ("DELETE", "/users/me"),
             ("GET", f"/child-data/{ctx['kids'][0]}/export"), ("GET", f"/quick-accords/family-file/{fid}"),
             ("GET", "/subscriptions/current")]
    for m, pth in paths:
        r = httpx.request(m, api + "/api/v1" + pth, json={} if m != "GET" else None)
        # 429 = the per-IP export limiter answered first; still nothing served.
        check(r.status_code in (401, 429), f"unauthenticated {m} {pth.split('?')[0]} → 401", str(r.status_code))


async def amain(api, sections):
    A = dict(zip(("id", "email", "tok"), await make_user("Anna"))); A["name"] = "A"
    B = dict(zip(("id", "email", "tok"), await make_user("Ben"))); B["name"] = "B"
    C = dict(zip(("id", "email", "tok"), await make_user("Cara"))); C["name"] = "C"
    for P in (A, B, C):
        P["c"] = Client(api, P["tok"], P["name"])
    # outsider family
    rc = C["c"].post("/family-files/", json={"title": f"Other {RUN}"})
    C["fid"] = rc.json().get("id")
    fid, kids = onboarding(api, A, B, C)
    ctx = dict(api=api, A=A, B=B, C=C, fid=fid, kids=kids)
    for name in sections:
        fn = globals().get(f"section_{name}")
        if fn:
            r = fn(ctx)
            if asyncio.iscoroutine(r):
                await r
    print(f"\n{len(FAILS)} failure(s)")
    for f in FAILS:
        print("  -", f)
    return 1 if FAILS else 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", default="http://localhost:8405")
    ap.add_argument("sections", nargs="*", default=["agreements", "clearfund", "exports",
                                                    "notifications", "gating", "account", "authz"])
    args = ap.parse_args()
    sys.exit(asyncio.run(amain(args.api, args.sections)))
