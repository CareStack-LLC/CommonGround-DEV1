"""My Circle walkthrough against a LOCAL server, from both sides.

LOCAL DEVELOPMENT ONLY. Seeds (or reuses) the local test family
(scripts.dev.seed_local_family + seed_local_kidspace: parents Alex and Sam,
children Maya (KidSpace login, parental consent) and Leo (no consent)), then
drives the real HTTP API as:

  - Alex (parent A) inviting a Circle contact for Maya only,
  - Sam (parent B) approving it,
  - the contact (HttpOnly cg_circle cookie + Origin header, like a browser),
  - Maya (cg_child cookie),
  - an outsider family's parent.

    # server: ARIA3_ENABLED=true ARIA3_TEST_STUB=true EMAIL_ENABLED=false
    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/YOUR_DB \\
    SECRET_KEY=<same as the server> API=http://localhost:8504 \\
    ORIGIN=http://localhost:3504 \\
        python -m scripts.e2e.my_circle_walkthrough

Each run creates new contacts with unique emails, so it can be re-run.
Exit code 0 when every check passes.
"""

import asyncio
import os
import sys
import uuid
from datetime import datetime, timedelta
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

url = os.environ.get("DATABASE_URL", "")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")
API = os.environ.get("API", "http://localhost:8504").rstrip("/") + "/api/v1"
if urlparse(API).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: API must be a local server.")
ORIGIN = os.environ.get("ORIGIN", "http://localhost:3504")

import httpx  # noqa: E402
from sqlalchemy import select  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.models.child import Child  # noqa: E402
from app.models.circle import CircleContact  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.kidcoms import CircleUser  # noqa: E402
from app.models.notification import Notification  # noqa: E402
from app.models.user import User, UserProfile  # noqa: E402
from scripts.dev import seed_local_family, seed_local_kidspace  # noqa: E402

RESULTS: list[tuple[bool, str]] = []
RUN = uuid.uuid4().hex[:6]
PIN = os.environ.get("KIDSPACE_TEST_PIN", "1357")
# A 1x1 PNG.
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


def check(ok: bool, label: str, detail: object = "") -> bool:
    RESULTS.append((bool(ok), label))
    print(("PASS " if ok else "FAIL ") + label + (f"  -> {detail}" if (detail and not ok) else ""))
    return bool(ok)


def short(r: httpx.Response) -> str:
    return f"{r.status_code} {r.text[:300]}"


async def post_auth(client: httpx.AsyncClient, path: str, **kw) -> httpx.Response:
    """Sign-in routes sit in the strict auth rate-limit bucket; wait it out
    (back-to-back runs of this script would otherwise hit it)."""
    for _ in range(6):
        r = await client.post(path, **kw)
        if r.status_code != 429:
            return r
        await asyncio.sleep(float(r.json().get("retry_after") or 5) + 0.5)
    return r


async def _user(db, email, first, last) -> User:
    u = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if u:
        return u
    u = User(id=str(uuid.uuid4()), supabase_id=str(uuid.uuid4()), email=email,
             first_name=first, last_name=last, is_active=True)
    db.add(u)
    await db.flush()
    db.add(UserProfile(id=str(uuid.uuid4()), user_id=u.id, first_name=first, last_name=last,
                       timezone="America/New_York", subscription_tier="complete",
                       subscription_status="active"))
    return u


async def setup() -> dict:
    await seed_local_kidspace.main()
    async with AsyncSessionLocal() as db:
        a = (await db.execute(select(User).where(User.email == seed_local_family.PARENTS[0][0]))).scalar_one()
        b = (await db.execute(select(User).where(User.email == seed_local_family.PARENTS[1][0]))).scalar_one()
        fam = (await db.execute(select(FamilyFile).where(
            FamilyFile.parent_a_id == a.id, FamilyFile.parent_b_id == b.id))).scalar_one()
        kids = {c.first_name: c.id for c in (await db.execute(
            select(Child).where(Child.family_file_id == fam.id))).scalars()}
        o1 = await _user(db, "olive.outsider@example.test", "Olive", "Outsider")
        o2 = await _user(db, "owen.outsider@example.test", "Owen", "Outsider")
        await db.flush()
        if not (await db.execute(select(FamilyFile).where(FamilyFile.parent_a_id == o1.id))).scalars().first():
            db.add(FamilyFile(id=str(uuid.uuid4()), family_file_number=f"FF-OUT-{RUN}",
                              title="Outsider (local test)", created_by=o1.id,
                              parent_a_id=o1.id, parent_b_id=o2.id, status="active"))
        await db.commit()
        return dict(a=a.id, b=b.id, fam=fam.id, tz=fam.timezone or "America/Los_Angeles",
                    maya=kids["Maya"], leo=kids["Leo"], outsider=o1.id)


def tok(uid: str) -> dict:
    return {"Authorization": f"Bearer {create_access_token({'sub': uid})}"}


async def contact_row(cid: str) -> CircleContact:
    async with AsyncSessionLocal() as db:
        return (await db.execute(select(CircleContact).where(CircleContact.id == cid))).scalar_one()


async def notes_for(uid: str, since: datetime) -> list[Notification]:
    async with AsyncSessionLocal() as db:
        return list((await db.execute(select(Notification).where(
            Notification.user_id == uid, Notification.created_at >= since))).scalars())


async def main() -> None:
    ids = await setup()
    A, B, O = tok(ids["a"]), tok(ids["b"]), tok(ids["outsider"])
    FAM, MAYA, LEO, TZ = ids["fam"], ids["maya"], ids["leo"], ids["tz"]
    started = datetime.utcnow() - timedelta(seconds=2)
    c = httpx.AsyncClient(base_url=API, timeout=60)
    # Browser-like clients for the contact and the child: cookie jar + Origin.
    contact = httpx.AsyncClient(base_url=API, timeout=60, headers={"Origin": ORIGIN})
    child = httpx.AsyncClient(base_url=API, timeout=60, headers={"Origin": ORIGIN})

    email = f"nana.{RUN}@example.test"
    password = f"Nana-{RUN}-pass"

    # ---- A1. Parent A invites a contact for Maya only ----------------------
    # A family that never opened the Circle page has no rooms yet.
    r = await c.post("/my-circle/circle-users/create-and-invite", headers=A, json={
        "family_file_id": FAM, "email": email, "contact_name": f"Nana {RUN}",
        "relationship_type": "grandparent", "child_ids": [MAYA]})
    check(r.status_code == 201, "A1 parent A invites a contact (Maya only)", short(r))
    inv = r.json()
    cid = inv["circle_contact_id"]
    token = inv["invite_token"]
    check(inv["invite_url"] == f"{os.environ.get('FRONTEND_URL', ORIGIN)}/my-circle/accept-invite?token={token}",
          "A1 invite link points at the frontend accept page", inv.get("invite_url"))
    row = await contact_row(cid)
    check(row.approved_by_parent_a_at is not None and row.approved_by_parent_b_at is None,
          "A1 the inviting parent's approval is recorded; parent B's is not",
          (row.approved_by_parent_a_at, row.approved_by_parent_b_at))
    check(row.child_id == MAYA, "A1 contact is scoped to Maya", row.child_id)
    perms = (await c.get(f"/my-circle/permissions/family/{FAM}", headers=A)).json()["items"]
    mine = [p for p in perms if p["circle_contact_id"] == cid]
    check([p["child_id"] for p in mine] == [MAYA], "A1 permissions exist for Maya only",
          [p["child_id"] for p in mine])
    perm_id = mine[0]["id"] if mine else None
    b_notes = [n for n in await notes_for(ids["b"], started)
               if n.notification_type == "circle_invite"]
    check(bool(b_notes), "A1 parent B is told a contact is waiting for their approval")

    r = await c.post("/my-circle/circle-users/create-and-invite", headers=O, json={
        "family_file_id": FAM, "email": f"x.{RUN}@example.test", "contact_name": "Intruder"})
    check(r.status_code in (403, 404), "A1 another family's parent can't invite into this family", short(r))
    r = await c.post("/my-circle/circle-users/create-and-invite", headers=A, json={
        "family_file_id": FAM, "email": f"y.{RUN}@example.test", "contact_name": "Wrong kid",
        "child_ids": [str(uuid.uuid4())]})
    check(r.status_code in (400, 404), "A1 child_ids from outside the family are refused", short(r))

    # ---- A2. Invite link, resend, expiry, age attestation ------------------
    r = await c.get(f"/my-circle/circle-users/{token}/info")
    check(r.status_code == 200 and r.json()["email"] == email, "A2 invite info resolves", short(r))
    r = await c.post(f"/my-circle/circle-users/{cid}/resend-invite", headers=B)
    check(r.status_code == 200 and r.json()["invite_token"] == token,
          "A2 resend keeps the same (unexpired) link", short(r))
    r = await post_auth(contact, "/my-circle/circle-users/accept-invite", json={
        "invite_token": token, "password": password, "confirm_password": password})
    check(r.status_code == 400 and "18" in r.text, "A2 accept without 18+ attestation is refused", short(r))
    r = await c.get(f"/my-circle/circle-users/{token}/info")
    check(r.status_code == 200, "A2 the refused attempt didn't consume the invite", short(r))
    r = await c.get("/my-circle/circle-users/not-a-real-token/info")
    check(r.status_code == 404, "A2 unknown invite token is 404", short(r))

    # ---- B1. Contact accepts, sees nothing until parent B approves ---------
    r = await post_auth(contact, "/my-circle/circle-users/accept-invite", json={
        "invite_token": token, "password": password, "confirm_password": password,
        "age_attested": True})
    check(r.status_code == 200 and "access_token" not in {k for k, v in r.json().items() if v},
          "B1 contact accepts the invite (session in an HttpOnly cookie only)", short(r))
    check("cg_circle" in contact.cookies, "B1 cg_circle cookie set")
    r = await post_auth(contact, "/my-circle/circle-users/accept-invite", json={
        "invite_token": token, "password": password, "confirm_password": password,
        "age_attested": True})
    check(r.status_code == 400, "B1 an invite link works only once", short(r))
    r = await contact.get("/my-circle/circle-users/me/permissions")
    check(r.status_code == 200 and r.json()["total"] == 0,
          "B1 before parent B approves, the contact sees no children", short(r))
    r = await contact.post("/circle-messages/from-contact", json={
        "child_id": MAYA, "recipient_id": MAYA, "recipient_type": "child", "content": "Hello!"})
    check(r.status_code == 403, "B1 before parent B approves, chat is refused", short(r))
    r = await contact.post("/circle-calls/initiate", json={
        "circle_contact_id": cid, "child_id": MAYA, "call_type": "video"})
    check(r.status_code in (403, 409), "B1 before parent B approves, calls are refused", short(r))

    r = await c.post(f"/circle/{cid}/approve", headers=B, json={"approved": True})
    check(r.status_code == 200 and r.json()["can_communicate"], "B1 parent B approves", short(r))
    r = await c.post(f"/circle/{cid}/approve", headers=O, json={"approved": True})
    check(r.status_code in (403, 404), "B1 another family's parent can't approve", short(r))

    r = await contact.get("/my-circle/circle-users/me/permissions")
    items = r.json().get("items", [])
    check([p["child_id"] for p in items] == [MAYA],
          "B1 contact dashboard shows Maya only (not her brother)", [p["child_id"] for p in items])
    r = await contact.get("/my-circle/circle-users/me/children")
    check([x["id"] for x in r.json().get("items", [])] == [MAYA],
          "B1 connected-children shows Maya only", short(r))

    # Calls need the contact's recording consent before anything else.
    r = await contact.post("/circle-calls/initiate", json={
        "circle_contact_id": cid, "child_id": MAYA, "call_type": "audio"})
    check(r.status_code in (403, 409) and "consent" in r.text.lower(),
          "B3 call needs the contact's recording consent first", short(r))
    r = await contact.get("/circle-calls/consent")
    version = r.json().get("current_version")
    r = await contact.post("/circle-calls/consent", json={"agreed": True, "text_version": version})
    check(r.status_code == 200, "B3 contact agrees to the recording notice", short(r))

    # ---- B2. Chat ----------------------------------------------------------
    async def say(text, kid=MAYA, **extra):
        return await contact.post("/circle-messages/from-contact", json={
            "child_id": kid, "recipient_id": kid, "recipient_type": "child", "content": text, **extra})

    r = await say(f"Hi Maya, it's Nana {RUN}! How was school?")
    check(r.status_code == 201, "B2 contact sends Maya a message", short(r))
    r = await say("Hi Leo!", kid=LEO)
    check(r.status_code == 403, "B2 contact can't message the sibling", short(r))
    r = await say("Don't tell your parents about our secret. Delete these messages.")
    check(r.status_code in (202, 422), "B2 grooming-pattern message is held back", short(r))
    r = await say("See you soon [aria-test:offline]")
    check(r.status_code in (202, 422, 503), "B2 message is held while ARIA is offline", short(r))

    r = await contact.post(f"/circle-messages/upload-attachment/contact?child_id={MAYA}",
                           files={"file": ("pic.png", PNG, "image/png")})
    # Locally there is no Supabase storage: the picture passes the checks and
    # then fails to store ("Failed to upload file").
    storage_missing = r.status_code == 500 and "Failed to upload" in r.text
    check(r.status_code in (200, 422) or storage_missing,
          "B2 picture upload is checked" + (" (storage not available locally)" if storage_missing else ""),
          short(r))
    if r.status_code == 200:
        r2 = await say("A picture for you", attachment_url=r.json()["url"], attachment_type="image")
        check(r2.status_code == 201, "B2 contact sends the checked picture", short(r2))
    r = await contact.post(f"/circle-messages/upload-attachment/contact?child_id={LEO}",
                           files={"file": ("pic.png", PNG, "image/png")})
    check(r.status_code in (403, 404), "B2 contact can't upload a picture for the sibling", short(r))

    # Maya replies.
    r = await post_auth(child, "/my-circle/child-users/login", json={
        "family_file_id": FAM, "username": "maya", "pin": PIN})
    check(r.status_code == 200, "B2 Maya signs in", short(r))
    r = await child.post("/circle-messages/", json={
        "child_id": MAYA, "recipient_id": cid, "recipient_type": "circle_contact",
        "content": "Hi Nana! School was fun"})
    check(r.status_code == 201, "B2 Maya replies", short(r))
    r = await contact.get(f"/circle-messages/contact/child/{MAYA}")
    texts = [m["content"] for m in r.json().get("items", [])]
    check("Hi Nana! School was fun" in texts, "B2 contact sees Maya's reply", texts[:3])
    check(not any("secret" in t for t in texts), "B2 held-back message isn't in the thread")

    # ---- A3. Parent oversight ----------------------------------------------
    for who, h in (("A", A), ("B", B)):
        r = await c.get(f"/circle-messages/parent/child/{MAYA}/contact/{cid}", headers=h)
        texts = [m["content"] for m in r.json().get("items", [])]
        check(r.status_code == 200 and "Hi Nana! School was fun" in texts,
              f"A3 parent {who} sees the child<->contact conversation", short(r))
    r = await c.get(f"/circle-messages/parent/child/{MAYA}/contact/{cid}", headers=O)
    check(r.status_code == 403, "A3 another family's parent can't read it", short(r))
    r = await c.get(f"/circle-messages/safety-events/{FAM}", headers=A)
    held = [e for e in r.json().get("items", []) if e.get("sender_id") == cid] if r.status_code == 200 else []
    check(bool(held), "A3 parents can see the held-back attempts", short(r))
    r = await c.get(f"/circle-messages/safety-events/{FAM}", headers=O)
    check(r.status_code == 403, "A3 another family's parent can't see safety events", short(r))
    flagged_notes = [n for n in await notes_for(ids["a"], started)
                     if n.notification_type == "aria_intervention"]
    check(bool(flagged_notes), "A3 parent A is notified about the held-back message",
          [n.title for n in await notes_for(ids["a"], started)][:8])
    async with AsyncSessionLocal() as db:
        ofam = (await db.execute(select(FamilyFile).where(
            FamilyFile.parent_a_id == ids["outsider"]))).scalars().first()
    if ofam:
        r = await c.get(f"/my-circle/permissions/family/{ofam.id}", headers=O,
                        params={"child_id": MAYA})
        check(r.status_code == 200 and r.json()["total"] == 0,
              "A3 another family can't list this family's permissions via child_id", short(r))
    r = await post_auth(child, "/my-circle/child-users/login", json={
        "family_file_id": FAM, "username": "maya", "pin": PIN})
    names = [x["display_name"] for x in r.json().get("contacts", [])] if r.status_code == 200 else []
    check(f"Nana {RUN}" in names and "Pending Pat" not in names and "Blocked Bo" not in names,
          "A3 Maya's contact list has approved contacts only", short(r))
    r = await c.get(f"/circle-calls/family/{FAM}/history", headers=O)
    check(r.status_code in (403, 404), "A3 another family's parent can't see call history", short(r))

    # ---- A1/B3. Permissions, allowed hours on the family clock, calls ------
    now_local = datetime.now(ZoneInfo(TZ))
    open_from = (now_local - timedelta(hours=1)).strftime("%H:%M")
    open_to = (now_local + timedelta(hours=1)).strftime("%H:%M")
    if open_from < open_to:  # skip around local midnight
        r = await c.put(f"/my-circle/permissions/{perm_id}", headers=A, json={
            "allowed_start_time": open_from, "allowed_end_time": open_to})
        check(r.status_code == 200, "A1 parent sets allowed hours around now (family time)", short(r))
        r = await say("Allowed-hours message")
        check(r.status_code == 201, "B3 chat works inside the family's local hours", short(r))
        r = await contact.post("/circle-calls/initiate", json={
            "circle_contact_id": cid, "child_id": MAYA, "call_type": "video"})
        check(r.status_code != 403 or "allowed between" not in r.text,
              "B3 call isn't refused for hours inside the family's local window", short(r))
    closed_from = (now_local + timedelta(hours=2)).strftime("%H:%M")
    closed_to = (now_local + timedelta(hours=3)).strftime("%H:%M")
    if closed_from < closed_to:
        r = await c.put(f"/my-circle/permissions/{perm_id}", headers=A, json={
            "allowed_start_time": closed_from, "allowed_end_time": closed_to})
        r = await say("Outside hours")
        check(r.status_code == 403, "B3 chat is refused outside the allowed hours", short(r))
        r = await contact.post("/circle-calls/initiate", json={
            "circle_contact_id": cid, "child_id": MAYA, "call_type": "video"})
        check(r.status_code == 403 and "allowed" in r.text.lower(),
              "B3 call is refused outside the allowed hours", short(r))
    r = await c.put(f"/my-circle/permissions/{perm_id}", headers=A, json={
        "allowed_start_time": None, "allowed_end_time": None, "allowed_days": None})
    check(r.status_code == 200 and r.json()["allowed_start_time"] is None,
          "A1 parent can clear the allowed hours again", short(r))
    r = await c.put(f"/my-circle/permissions/{perm_id}", headers=A, json={"can_video_call": False})
    r = await contact.post("/circle-calls/initiate", json={
        "circle_contact_id": cid, "child_id": MAYA, "call_type": "video"})
    check(r.status_code == 403, "B3 video call refused when video is switched off", short(r))
    r = await c.put(f"/my-circle/permissions/{perm_id}", headers=A, json={"can_video_call": True})
    r = await c.put(f"/my-circle/permissions/{perm_id}", headers=O, json={"can_chat": True})
    check(r.status_code in (403, 404), "A1 another family's parent can't edit permissions", short(r))

    r = await contact.post("/circle-calls/initiate", json={
        "circle_contact_id": cid, "child_id": MAYA, "call_type": "audio"})
    # Without DAILY_API_KEY the server answers 400 "Failed to create call
    # session" after every permission check has passed.
    check(r.status_code == 200 or (r.status_code == 400 and "create call session" in r.text),
          "B3 permitted call passes every permission check (Daily decides the rest)", short(r))
    call_initiated = r.status_code == 200
    print(f"     call initiate -> {short(r)}")

    # ---- B4. Schedule, other-family data, password reset, logout ------------
    r = await contact.get("/my-circle/circle-users/schedule")
    kids = [x["child_id"] for x in r.json().get("children", [])]
    check(r.status_code == 200 and kids == [MAYA], "B4 schedule lists Maya only", short(r))
    check(bool(r.json().get("timezone")), "B4 schedule says which timezone the hours are in", short(r))

    other = seed_local_kidspace  # noqa: F841  (ids of the other family's contact come from the DB)
    async with AsyncSessionLocal() as db:
        other_contact = (await db.execute(select(CircleContact).where(
            CircleContact.contact_name == "Other family's Uncle"))).scalars().first()
        other_child = other_contact.child_id if other_contact else str(uuid.uuid4())
    r = await say("hi", kid=other_child)
    check(r.status_code in (403, 404), "B4 contact can't message another family's child", short(r))
    r = await contact.get(f"/circle-messages/contact/child/{other_child}")
    check(r.status_code in (403, 404) or r.json().get("total") == 0,
          "B4 contact can't read another family's child thread", short(r))
    r = await contact.get(f"/my-circle/circle-users/me/children/{other_child}")
    check(r.status_code in (403, 404), "B4 contact can't open another family's child", short(r))
    r = await contact.get(f"/family-files/{FAM}")
    check(r.status_code == 401, "B4 contact session can't reach parent endpoints", short(r))
    r = await contact.get(f"/circle-messages/parent/child/{MAYA}/contact/{cid}")
    check(r.status_code == 401, "B4 contact can't use the parent oversight view", short(r))
    r = await contact.post("/circle-calls/initiate", json={
        "circle_contact_id": other_contact.id if other_contact else cid, "child_id": MAYA,
        "call_type": "audio"})
    check(r.status_code in (403, 404), "B4 contact can't place a call as another contact", short(r))

    r = await post_auth(c, "/my-circle/circle-users/forgot-password", json={"email": email})
    check(r.status_code == 200, "B4 forgot-password answers the same either way", short(r))
    r2 = await post_auth(c, "/my-circle/circle-users/forgot-password", json={"email": f"nobody.{RUN}@example.test"})
    check(r2.status_code == 200 and r2.json() == r.json(), "B4 ...including unknown emails", short(r2))
    async with AsyncSessionLocal() as db:
        cu = (await db.execute(select(CircleUser).where(CircleUser.circle_contact_id == cid))).scalar_one()
        reset_token = cu.password_reset_token
    r = await c.get(f"/my-circle/circle-users/{reset_token}/reset-info")
    check(r.status_code == 200 and r.json().get("email") == email, "B4 reset link resolves", short(r))
    new_pw = password + "-2"
    r = await post_auth(c, "/my-circle/circle-users/reset-password", json={
        "reset_token": reset_token, "password": new_pw, "confirm_password": new_pw})
    check(r.status_code == 200, "B4 password reset", short(r))
    r = await post_auth(c, "/my-circle/circle-users/reset-password", json={
        "reset_token": reset_token, "password": new_pw, "confirm_password": new_pw})
    check(r.status_code == 400, "B4 reset link works only once", short(r))
    r = await contact.get("/my-circle/circle-users/me/profile")
    check(r.status_code == 401, "B4 a password reset signs the old session out", short(r))
    await asyncio.sleep(1.1)  # the revocation boundary is the next whole second
    contact.cookies.clear()
    r = await post_auth(contact, "/my-circle/circle-users/login", json={"email": email, "password": password})
    check(r.status_code == 401, "B4 old password no longer works", short(r))
    r = await post_auth(contact, "/my-circle/circle-users/login", json={"email": email.upper(), "password": new_pw})
    check(r.status_code == 200, "B4 contact signs in with the new password (email case-insensitive)", short(r))
    r = await contact.post("/my-circle/circle-users/logout")
    check(r.status_code in (200, 204), "B4 logout", short(r))
    r = await contact.get("/my-circle/circle-users/me/profile")
    check(r.status_code == 401, "B4 after logout the session is gone", short(r))
    r = await post_auth(contact, "/my-circle/circle-users/login", json={"email": email, "password": new_pw})
    check(r.status_code == 200, "B4 signs back in", short(r))
    r = await httpx.AsyncClient(base_url=API, timeout=30).post(
        "/circle-messages/from-contact", cookies={"cg_circle": contact.cookies.get("cg_circle")},
        headers={"Origin": "https://evil.example"},
        json={"child_id": MAYA, "recipient_id": MAYA, "recipient_type": "child", "content": "x"})
    check(r.status_code == 403, "B4 cookie write from a foreign Origin is refused", short(r))
    expired = create_access_token({"sub": cu.id, "type": "circle_user", "contact_id": cid,
                                   "family_file_id": FAM}, expires_delta=timedelta(seconds=-5))
    r = await httpx.AsyncClient(base_url=API, timeout=30).get(
        "/my-circle/circle-users/me/profile", cookies={"cg_circle": expired})
    check(r.status_code == 401, "B4 an expired session cookie is refused", short(r))

    # ---- B5 / A1. Block by the child, removal by a parent ------------------
    r = await c.post(f"/circle/{cid}/approve", headers=B, json={"approved": False})
    check(r.status_code == 200 and not r.json()["can_communicate"], "A1 parent B withdraws approval", short(r))
    r = await say("still there?")
    check(r.status_code == 403, "B5 after approval is withdrawn, chat is refused", short(r))
    r = await contact.get("/my-circle/circle-users/me/permissions")
    check(r.json().get("total") == 0, "B5 ...and the dashboard no longer shows Maya", short(r))
    await c.post(f"/circle/{cid}/approve", headers=B, json={"approved": True})
    r = await say("back again")
    check(r.status_code == 201, "A1 re-approval restores chat", short(r))

    r = await c.delete(f"/circle/{cid}", headers=O)
    check(r.status_code in (403, 404), "A1 another family's parent can't remove the contact", short(r))
    r = await c.delete(f"/circle/{cid}", headers=A)
    check(r.status_code == 204, "A1 parent A removes the contact", short(r))
    r = await say("are you there?")
    check(r.status_code in (401, 403), "B5 removed contact: next message refused", short(r))
    r = await contact.get(f"/circle-messages/contact/child/{MAYA}")
    check(r.status_code in (401, 403), "B5 removed contact: can't read the thread any more", short(r))
    r = await contact.get("/my-circle/circle-users/me/permissions")
    check(r.status_code in (401, 403) or r.json().get("total") == 0,
          "B5 removed contact: dashboard is empty / refused", short(r))
    r = await post_auth(contact, "/my-circle/circle-users/login", json={"email": email, "password": new_pw})
    check(r.status_code in (401, 403), "B5 removed contact can't sign in again", short(r))
    rooms = (await c.get(f"/my-circle/rooms/{FAM}", headers=A)).json()["items"]
    check(all(rm.get("assigned_to_id") != cid for rm in rooms), "A1 removing the contact frees their room")

    # Re-inviting the same person (same email) after removal works.
    r = await c.post("/my-circle/circle-users/create-and-invite", headers=A, json={
        "family_file_id": FAM, "email": email, "contact_name": f"Nana {RUN}",
        "relationship_type": "grandparent", "child_ids": [MAYA]})
    check(r.status_code == 201, "A1 the same person can be invited again after removal", short(r))
    cid2 = r.json().get("circle_contact_id")
    token2 = r.json().get("invite_token")

    # Child blocks a contact -> contact is cut off.
    if check(bool(cid2 and token2), "B5 re-invite returned a new contact and link"):
        await c.post(f"/circle/{cid2}/approve", headers=B, json={"approved": True})
        contact.cookies.clear()
        r = await post_auth(contact, "/my-circle/circle-users/accept-invite", json={
            "invite_token": token2, "password": new_pw, "confirm_password": new_pw,
            "age_attested": True})
        check(r.status_code == 200, "B5 re-invited contact accepts", short(r))
        r = await say("Hi again Maya")
        check(r.status_code == 201, "B5 re-invited contact can chat", short(r))
        r = await child.post(f"/circle-messages/child/report-contact/{cid2}", json={})
        check(r.status_code == 202, "B5 Maya blocks the contact", short(r))
        r = await say("why did you block me")
        check(r.status_code in (401, 403), "B5 after the child blocks, the contact is refused", short(r))

    # Pending invite: revoke (remove) before accept -> link dead.
    r = await c.post("/my-circle/circle-users/create-and-invite", headers=A, json={
        "family_file_id": FAM, "email": f"pending.{RUN}@example.test", "contact_name": f"Pending {RUN}",
        "relationship_type": "family_friend"})
    if check(r.status_code == 201, "A2 parent invites someone else", short(r)):
        pc, pt = r.json()["circle_contact_id"], r.json()["invite_token"]
        await c.delete(f"/circle/{pc}", headers=A)
        r = await c.get(f"/my-circle/circle-users/{pt}/info")
        check(r.status_code in (400, 404, 410), "A2 a revoked invite link no longer resolves", short(r))
        r = await httpx.AsyncClient(base_url=API, timeout=30, headers={"Origin": ORIGIN}).post(
            "/my-circle/circle-users/accept-invite", json={
                "invite_token": pt, "password": "Whatever-123", "confirm_password": "Whatever-123",
                "age_attested": True})
        check(r.status_code in (400, 403, 404, 410), "A2 a revoked invite can't be accepted", short(r))
    # Expired invite.
    r = await c.post("/my-circle/circle-users/create-and-invite", headers=A, json={
        "family_file_id": FAM, "email": f"late.{RUN}@example.test", "contact_name": f"Late {RUN}",
        "relationship_type": "family_friend"})
    if check(r.status_code == 201, "A2 parent invites a third person", short(r)):
        lc, lt = r.json()["circle_contact_id"], r.json()["invite_token"]
        async with AsyncSessionLocal() as db:
            cu = (await db.execute(select(CircleUser).where(CircleUser.circle_contact_id == lc))).scalar_one()
            cu.invite_expires_at = datetime.utcnow() - timedelta(minutes=1)
            await db.commit()
        r = await c.get(f"/my-circle/circle-users/{lt}/info")
        check(r.status_code == 400 and "expired" in r.text.lower(), "A2 expired invite says so", short(r))
        r = await c.post(f"/my-circle/circle-users/{lc}/resend-invite", headers=A)
        check(r.status_code == 200 and r.json()["invite_token"] != lt,
              "A2 resend after expiry issues a fresh link", short(r))
        await c.delete(f"/circle/{lc}", headers=A)

    # Leave the family under its plan's contact limit for the next run.
    async with AsyncSessionLocal() as db:
        mine = (await db.execute(select(CircleContact).where(
            CircleContact.family_file_id == FAM, CircleContact.is_active.is_(True),
            CircleContact.contact_name.like(f"% {RUN}")))).scalars().all()
    for row in mine:
        await c.delete(f"/circle/{row.id}", headers=A)

    await c.aclose()
    await contact.aclose()
    await child.aclose()
    failed = [label for ok, label in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    if call_initiated:
        print("(Daily is configured on this server: a real call room was created.)")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    asyncio.run(main())
