"""Co-parent messaging walkthrough against a LOCAL server.

LOCAL DEVELOPMENT ONLY. Seeds (or reuses) the local test family from
scripts.dev.seed_local_family, an outsider family and an unassigned
professional directly in the local DB, mints access tokens with the local
SECRET_KEY, then drives the real HTTP API as both parents.

    # server started with ARIA3_ENABLED=true ARIA3_TEST_STUB=true
    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/YOUR_DB \
    SECRET_KEY=<same as the server> API=http://localhost:8401 \
        python -m scripts.e2e.messaging_walkthrough

Exit code 0 when every check passes.
"""

import asyncio
import os
import sys
import uuid
from urllib.parse import urlparse

url = os.environ.get("DATABASE_URL", "")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")
API = os.environ.get("API", "http://localhost:8401").rstrip("/") + "/api/v1"
if urlparse(API).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: API must be a local server.")

import httpx  # noqa: E402
from sqlalchemy import select  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.message import Message, MessageFlag  # noqa: E402
from app.models.notification import Notification  # noqa: E402
from app.models.professional import ProfessionalProfile  # noqa: E402
from app.models.user import User, UserProfile  # noqa: E402
from scripts.dev import seed_local_family  # noqa: E402

RESULTS: list[tuple[bool, str]] = []
RUN = uuid.uuid4().hex[:6]


def check(ok: bool, label: str, detail: object = "") -> bool:
    RESULTS.append((bool(ok), label))
    print(("PASS " if ok else "FAIL ") + label + (f"  -> {detail}" if (detail and not ok) else ""))
    return bool(ok)


async def _user(db, email, first, last, tier="complete") -> User:
    u = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if u:
        return u
    u = User(id=str(uuid.uuid4()), supabase_id=str(uuid.uuid4()), email=email,
             first_name=first, last_name=last, is_active=True)
    db.add(u)
    await db.flush()
    db.add(UserProfile(id=str(uuid.uuid4()), user_id=u.id, first_name=first, last_name=last,
                       timezone="America/New_York", subscription_tier=tier,
                       subscription_status="active"))
    return u


async def setup() -> dict:
    await seed_local_family.main()
    async with AsyncSessionLocal() as db:
        a = (await db.execute(select(User).where(User.email == seed_local_family.PARENTS[0][0]))).scalar_one()
        b = (await db.execute(select(User).where(User.email == seed_local_family.PARENTS[1][0]))).scalar_one()
        fam = (await db.execute(select(FamilyFile).where(
            FamilyFile.parent_a_id == a.id, FamilyFile.parent_b_id == b.id))).scalar_one()
        o1 = await _user(db, "olive.outsider@example.test", "Olive", "Outsider")
        o2 = await _user(db, "owen.outsider@example.test", "Owen", "Outsider")
        ofam = (await db.execute(select(FamilyFile).where(FamilyFile.parent_a_id == o1.id))).scalar_one_or_none()
        if not ofam:
            ofam = FamilyFile(id=str(uuid.uuid4()), family_file_number=f"FF-OUT-{RUN}",
                              title="Outsider (local test)", created_by=o1.id,
                              parent_a_id=o1.id, parent_b_id=o2.id, status="active")
            db.add(ofam)
        pro = await _user(db, "pat.pro@example.test", "Pat", "Pro")
        await db.flush()
        if not (await db.execute(select(ProfessionalProfile).where(
                ProfessionalProfile.user_id == pro.id))).scalar_one_or_none():
            db.add(ProfessionalProfile(user_id=pro.id, professional_type="attorney"))
        # Make sure ARIA is on in standard mode for the test family.
        fam.aria_enabled = True
        fam.aria_mode = "standard"
        await db.commit()
        return dict(a=a.id, b=b.id, fam=fam.id, o1=o1.id, ofam=ofam.id, pro=pro.id)


def tok(uid: str) -> dict:
    return {"Authorization": f"Bearer {create_access_token({'sub': uid})}"}


async def flag_for(message_id: str):
    async with AsyncSessionLocal() as db:
        return (await db.execute(select(MessageFlag).where(MessageFlag.message_id == message_id))).scalars().all()


async def main() -> None:
    ids = await setup()
    A, B, FAM = tok(ids["a"]), tok(ids["b"]), ids["fam"]
    c = httpx.AsyncClient(base_url=API, timeout=60)

    async def send(h, to, content, **extra):
        body = {"family_file_id": FAM, "recipient_id": to, "content": content, **extra}
        return await c.post("/messages/", json=body, headers=h)

    async def thread(h, **q):
        r = await c.get(f"/messages/family-file/{FAM}", params=q, headers=h)
        r.raise_for_status()
        return r.json()

    # Start from a clean read state for Sam.
    await c.post(f"/messages/family-file/{FAM}/mark-read", headers=B)
    await c.post(f"/messages/family-file/{FAM}/mark-read", headers=A)

    # ---- 1. normal message, both directions --------------------------------
    for (h_from, h_to, to_id, name) in ((A, B, ids["b"], "Alex->Sam"), (B, A, ids["a"], "Sam->Alex")):
        text = f"Can you pick Maya up at 5 on Friday? ({name} {RUN})"
        r = await send(h_from, to_id, text)
        check(r.status_code == 201, f"[1] {name}: normal send is 201", r.text[:200])
        if r.status_code != 201:
            continue
        mid = r.json()["id"]
        msgs = await thread(h_to)
        got = next((m for m in msgs if m["id"] == mid), None)
        check(got and got["content"] == text, f"[1] {name}: recipient sees the message in the thread")
        check(got and got["delivered_at"], f"[1] {name}: delivered_at set once the recipient fetched")
        dash = await c.get(f"/dashboard/summary/{FAM}", headers=h_to)
        check(dash.status_code == 200 and dash.json().get("unread_messages_count", 0) >= 1,
              f"[1] {name}: dashboard unread count includes it", dash.text[:200])
        async with AsyncSessionLocal() as db:
            n = (await db.execute(select(Notification).where(
                Notification.user_id == got["recipient_id"],
                Notification.family_file_id == FAM,
                Notification.notification_type == "coparent_message",
                Notification.is_read.is_(False)))).scalars().all()
        check(len(n) == 1, f"[1] {name}: one unread in-app notification for the recipient", len(n))
        r = await c.post(f"/messages/family-file/{FAM}/mark-read", headers=h_to)
        check(r.status_code == 200 and r.json()["marked_read"] >= 1, f"[1] {name}: mark-read", r.text)
        mine = next(m for m in await thread(h_from) if m["id"] == mid)
        check(mine["read_at"], f"[1] {name}: sender sees the read receipt")
        r = await c.post(f"/messages/{mid}/acknowledge", headers=h_from)
        check(r.status_code == 403, f"[1] {name}: sender can't acknowledge own message", r.status_code)
        r = await c.post(f"/messages/{mid}/acknowledge", headers=h_to)
        check(r.status_code == 200 and r.json()["acknowledged_at"], f"[1] {name}: recipient acknowledges")
        async with AsyncSessionLocal() as db:
            n = (await db.execute(select(Notification).where(
                Notification.user_id == got["recipient_id"], Notification.family_file_id == FAM,
                Notification.notification_type == "coparent_message",
                Notification.is_read.is_(False)))).scalars().all()
        check(len(n) == 0, f"[1] {name}: reading the thread clears the message notification", len(n))

    # wrong recipient / bad family
    r = await send(A, ids["o1"], "hello")
    check(r.status_code == 400, "[1] recipient must be the other parent", r.status_code)

    # ---- 2. hostile message: 202, accept / modify / send anyway / block ------
    r = await c.post("/messages/analyze", json={"content": "Pick up at 5 & bring Maya's coat",
                                                "family_file_id": FAM}, headers=A)
    check(r.status_code == 200 and r.json().get("is_flagged") is False, "[2] draft preview (/analyze) works", r.text[:200])
    r = await c.post("/messages/analyze", json={"content": "x", "family_file_id": FAM}, headers=tok(ids["o1"]))
    check(r.status_code == 403, "[2] other family can't use this family's draft preview", r.status_code)
    amp = f"Pick up at 5 & bring Maya's coat <3 ({RUN})"
    r = await send(A, ids["b"], amp)
    check(r.status_code == 201 and r.json()["content"] == amp, "[1] '&' and '<' are stored as typed", r.text[:200])
    hostile = f"I will kill you if you take the kids again ({RUN})"
    r = await send(A, ids["b"], hostile)
    check(r.status_code == 202 and r.json().get("aria_flagged"), "[2] hostile message intercepted with 202", r.text[:300])
    p = r.json() if r.status_code == 202 else {}
    check(p.get("intervention_token"), "[2] 202 carries an intervention token")
    check(p.get("severity") == "severe", "[2] threat is severe", p.get("severity"))
    check(p.get("can_send_anyway") is False, "[2] severe 202 says it can't be sent as written", p.get("can_send_anyway"))
    before = {m["id"] for m in await thread(B)}
    check(all(hostile not in m["content"] for m in await thread(B)), "[2] intercepted text not stored/visible")

    # send anyway (severe) -> refused
    r = await send(A, ids["b"], hostile, aria_accepted_rewrite=True,
                   intervention_action={"action": "sent_anyway", "final_message": hostile},
                   aria_intervention_token=p.get("intervention_token"))
    check(r.status_code == 400, "[2] severe threat can't be sent anyway", f"{r.status_code} {r.text[:200]}")
    # skipping the 202 by claiming the rewrite was accepted -> refused
    r = await send(A, ids["b"], hostile, aria_accepted_rewrite=True)
    check(r.status_code == 400, "[2] severe threat can't skip the intercept", f"{r.status_code} {r.text[:200]}")
    check(all(hostile not in m["content"] for m in await thread(B)), "[2] recipient never sees the threat")

    # accept ARIA's rewrite (if one was issued)
    if p.get("suggested_rewrite") and p.get("rewrite_token"):
        rw = p["suggested_rewrite"]
        r = await send(A, ids["b"], rw, aria_accepted_rewrite=True, aria_rewrite_token=p["rewrite_token"],
                       intervention_action={"action": "accepted"}, aria_intervention_token=p["intervention_token"])
        check(r.status_code == 201, "[2] accepted rewrite sends", r.text[:200])
        if r.status_code == 201:
            fl = await flag_for(r.json()["id"])
            check(fl and fl[0].user_action == "accepted", "[2] MessageFlag records 'accepted'",
                  [f.user_action for f in fl])
    else:
        print("INFO [2] no AI rewrite issued (stub has no rewriter) - accept path covered with a mild message below")

    # modify: parent writes their own calmer version
    calm = f"Please don't take the kids outside our schedule again; let's talk about it. ({RUN})"
    r = await send(A, ids["b"], calm, aria_accepted_rewrite=True,
                   intervention_action={"action": "modified", "final_message": calm},
                   aria_intervention_token=p.get("intervention_token"))
    check(r.status_code == 201, "[2] modified message sends", r.text[:200])
    if r.status_code == 201:
        mid = r.json()["id"]
        fl = await flag_for(mid)
        check(fl and fl[0].user_action == "modified", "[2] MessageFlag records 'modified'", [f.user_action for f in fl])
        got = next(m for m in await thread(B) if m["id"] == mid)
        check(got["content"] == calm and not got.get("original_content"),
              "[2] recipient sees only the modified text, never the original", got.get("original_content"))

    # A flaggable-but-not-severe message (AI offline so the patterns decide): send anyway is allowed.
    mild = f"You are a stupid idiot and you never listen [aria-test:offline] ({RUN})"
    r = await send(A, ids["b"], mild)
    check(r.status_code == 202, "[2] insult intercepted (patterns, AI offline)", f"{r.status_code} {r.text[:200]}")
    if r.status_code == 202:
        p2 = r.json()
        check(p2.get("analysis_degraded") is True, "[2] 202 says the review was degraded (AI offline)")
        check(p2.get("can_send_anyway") is True, "[2] non-severe 202 allows send anyway", p2.get("can_send_anyway"))
        if p2.get("suggested_rewrite") and p2.get("rewrite_token"):
            r2 = await send(A, ids["b"], p2["suggested_rewrite"], aria_accepted_rewrite=True,
                            aria_rewrite_token=p2["rewrite_token"], intervention_action={"action": "accepted"},
                            aria_intervention_token=p2["intervention_token"])
            check(r2.status_code == 201, "[2] accepting ARIA's rewrite sends", r2.text[:200])
            if r2.status_code == 201:
                fl = await flag_for(r2.json()["id"])
                check(fl and fl[0].user_action == "accepted", "[2] MessageFlag records 'accepted'",
                      [f.user_action for f in fl])
        r = await send(A, ids["b"], mild, aria_accepted_rewrite=True,
                       intervention_action={"action": "sent_anyway", "final_message": mild},
                       aria_intervention_token=p2["intervention_token"])
        check(r.status_code == 201, "[2] send anyway (non-severe) is stored", r.text[:200])
        if r.status_code == 201:
            mid = r.json()["id"]
            fl = await flag_for(mid)
            check(fl and fl[0].user_action == "sent_anyway", "[2] MessageFlag records 'sent_anyway'",
                  [f.user_action for f in fl])
            got = next(m for m in await thread(B) if m["id"] == mid)
            check(got["was_flagged"] and got["content"] == mild, "[2] recipient sees it, marked flagged")

    # hard block: pattern block with the AI offline
    threat = f"I will kill you [aria-test:offline] ({RUN})"
    r = await send(A, ids["b"], threat)
    check(r.status_code == 400 and "blocked" in r.text.lower(), "[2] threat hard-blocked (400)", f"{r.status_code} {r.text[:200]}")
    r = await send(A, ids["b"], threat, aria_accepted_rewrite=True,
                   intervention_action={"action": "sent_anyway", "final_message": threat})
    check(r.status_code == 400, "[2] hard block can't be sent anyway", r.status_code)
    # threat smuggled in as final_message of a clean message
    r = await send(A, ids["b"], f"Pickup is at 5 ({RUN})", aria_accepted_rewrite=True,
                   intervention_action={"action": "modified", "final_message": threat})
    check(r.status_code in (201, 400), "[2] final_message smuggling handled", r.status_code)
    check(all(threat not in m["content"] for m in await thread(B)), "[2] blocked threat never reaches the recipient")

    # ---- 3. ARIA offline, clean message --------------------------------------
    off = f"Running 10 minutes late to the exchange [aria-test:offline] ({RUN})"
    r = await send(B, ids["a"], off)
    check(r.status_code == 201, "[3] AI offline: clean message still delivered (patterns decide)", r.text[:200])
    if r.status_code == 201:
        check(any(m["id"] == r.json()["id"] for m in await thread(A)), "[3] offline message in recipient thread")

    # ---- 4. listing, pagination, immutability -------------------------------
    allm = await thread(A, limit=500)
    page1 = await thread(A, limit=3, offset=0)
    page2 = await thread(A, limit=3, offset=3)
    check(len(page1) == 3 and page1 == allm[-3:], "[4] page 1 is the newest 3, oldest-first")
    check(len(page2) == 3 and page2 == allm[-6:-3], "[4] page 2 is the 3 before that")
    check(not ({m["id"] for m in page1} & {m["id"] for m in page2}), "[4] pages don't overlap")
    sent_ts = [m["sent_at"] for m in allm]
    check(sent_ts == sorted(sent_ts), "[4] thread is chronological")
    target = allm[-1]["id"]
    owner = A if allm[-1]["sender_id"] == ids["a"] else B
    r = await c.delete(f"/messages/{target}", headers=owner)
    check(r.status_code == 409, "[4] sender can't delete a sent message", r.status_code)
    r = await c.put(f"/messages/{target}", json={"content": "edited"}, headers=owner)
    check(r.status_code in (404, 405), "[4] no edit endpoint", r.status_code)
    r = await c.patch(f"/messages/{target}", json={"content": "edited"}, headers=owner)
    check(r.status_code in (404, 405), "[4] no patch endpoint", r.status_code)
    # attachments: only the sender, soon after sending; not on the other parent's message
    other = A if owner is B else B
    files = {"file": ("note.txt", b"hello", "text/plain")}
    r = await c.post(f"/messages/{target}/attachments", files=files, headers=other)
    check(r.status_code == 403, "[4] recipient can't attach files to the sender's message", r.status_code)
    async with AsyncSessionLocal() as db:
        old = (await db.execute(select(Message).where(Message.family_file_id == FAM).order_by(Message.sent_at))).scalars().first()
    async with AsyncSessionLocal() as db:
        m = await db.get(Message, old.id)
        from datetime import datetime, timedelta
        m.sent_at = datetime.utcnow() - timedelta(days=2)
        await db.commit()
    old_owner = A if old.sender_id == ids["a"] else B
    r = await c.post(f"/messages/{old.id}/attachments", files=files, headers=old_owner)
    check(r.status_code == 409, "[4] can't add an attachment to an old message", r.status_code)
    r = await c.post(f"/messages/{target}/attachments",
                     files={"file": ("x.exe", b"MZ\x90\x00" + b"\x00" * 64, "application/x-msdownload")}, headers=owner)
    check(r.status_code == 400, "[4] executable attachment refused", r.status_code)
    r = await c.post(f"/messages/{target}/attachments",
                     files={"file": ("fake.pdf", b"MZ\x90\x00" + b"\x00" * 64, "application/pdf")}, headers=owner)
    check(r.status_code == 400, "[4] mislabelled attachment refused", r.status_code)

    # ---- 5. authorization ---------------------------------------------------
    O, P = tok(ids["o1"]), tok(ids["pro"])
    for h, who in ((O, "other-family parent"), (P, "unassigned professional")):
        r = await c.get(f"/messages/family-file/{FAM}", headers=h)
        check(r.status_code == 403, f"[5] {who} can't list the thread", r.status_code)
        r = await send(h, ids["a"], "hi")
        check(r.status_code == 403, f"[5] {who} can't post", r.status_code)
        r = await c.post(f"/messages/family-file/{FAM}/mark-read", headers=h)
        check(r.status_code == 403, f"[5] {who} can't mark read", r.status_code)
        r = await c.get(f"/messages/{target}/attachments", headers=h)
        check(r.status_code == 403, f"[5] {who} can't list attachments", r.status_code)
        r = await c.post(f"/messages/{target}/acknowledge", headers=h)
        check(r.status_code == 403, f"[5] {who} can't acknowledge", r.status_code)
        r = await c.patch(f"/messages/family-file/{FAM}/aria-mode", params={"aria_mode": "off"}, headers=h)
        check(r.status_code == 403, f"[5] {who} can't turn ARIA off", r.status_code)
    r = await c.get(f"/professional/cases/{FAM}/communications", headers=P)
    check(r.status_code == 403, "[5] unassigned professional can't read communications", r.status_code)
    for method, path in (("get", f"/messages/family-file/{FAM}"), ("post", "/messages/"),
                         ("post", f"/messages/family-file/{FAM}/mark-read")):
        r = await getattr(c, method)(path)
        check(r.status_code == 401, f"[5] unauthenticated {method.upper()} {path} is 401", r.status_code)
    # cross-family thread/agreement smuggling
    r = await send(A, ids["b"], f"hi ({RUN})", agreement_id=str(uuid.uuid4()))
    check(r.status_code in (400, 404), "[5] unknown/foreign agreement_id refused", r.status_code)

    # ---- 6. export / record -------------------------------------------------
    r = await c.post("/parent-reports/generate/communication", headers=A,
                     params={"family_file_id": FAM, "date_start": "2026-01-01", "date_end": "2026-12-31"})
    check(r.status_code == 200 and r.content[:4] == b"%PDF", "[6] communication report PDF generates",
          f"{r.status_code} {r.text[:200] if r.status_code != 200 else ''}")
    r = await c.post("/parent-reports/generate/communication", headers=O,
                     params={"family_file_id": FAM, "date_start": "2026-01-01", "date_end": "2026-12-31"})
    check(r.status_code == 403, "[6] other family can't export this family's messages", r.status_code)

    await c.aclose()
    failed = [lbl for ok, lbl in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    asyncio.run(main())
