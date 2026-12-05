"""Seed a local KidSpace for the proof suite (frontend/e2e/kidspace).

LOCAL DEVELOPMENT AND CI ONLY. Refuses to run unless DATABASE_URL points at
localhost / 127.0.0.1. Builds on scripts/dev/seed_local_family.py (two
parents on the Complete plan, children Maya and Leo) and adds:

  - a KidSpace login for Maya (test values only: username "maya", PIN from
    KIDSPACE_TEST_PIN, default 1357) with active parental consent;
  - an approved, verified Circle contact (Grandma Rosa) with chat and call
    permission for Maya;
  - three chores and three rewards;
  - library titles: Big Buck Bunny (full film, 1080p) and a 10-second 1080p
    clip of it, both CC BY 3.0 Blender Foundation, streamed through the API's
    own playback endpoint; and a short test book.

Writes ids and test sign-ins to frontend/e2e/kidspace/.seed.json (gitignored)
for the Playwright proof suite.

    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_local_app \\
        python -m scripts.dev.seed_local_kidspace

Re-running is safe: everything is matched and reused.
"""

import asyncio
import json
import os
import sys
import uuid
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlparse

url = os.environ.get("DATABASE_URL", "")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")

from sqlalchemy import select  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_refresh_token  # noqa: E402
from app.models.child import Child  # noqa: E402
from app.models.chore import Chore  # noqa: E402
from app.models.circle import CircleContact  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.kidcoms import ChildUser, CirclePermission  # noqa: E402
from app.models.kidspace_media import KidSpaceAuthor, KidSpaceBook, KidSpaceGenre, KidSpaceMovie  # noqa: E402
from app.models.parental_consent import ParentalConsent  # noqa: E402
from app.models.reward import Reward  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.my_circle import hash_pin  # noqa: E402
from app.services.parental_consent import CONSENT_NOTICE_VERSION  # noqa: E402
from scripts.dev import seed_local_family  # noqa: E402

TEST_PIN = os.environ.get("KIDSPACE_TEST_PIN", "1357")
FRONTEND = os.environ.get("SEED_FRONTEND_URL", "http://localhost:3000").rstrip("/")
SEED_OUT = Path(__file__).resolve().parents[3] / "frontend" / "e2e" / "kidspace" / ".seed.json"

BBB_CREDIT = "Big Buck Bunny (c) copyright 2008, Blender Foundation, www.bigbuckbunny.org. CC BY 3.0."
BBB_POSTER = "https://archive.org/services/img/BigBuckBunny_124"
MOVIES = [
    {
        "title": "Big Buck Bunny",
        "description": "A big, gentle rabbit and three cheeky critters in the forest. " + BBB_CREDIT,
        "duration_minutes": 10,
        # Blender's 2013 1080p re-render, mirrored on the Internet Archive.
        "video_url": "https://archive.org/download/bbb_sunflower_1080p_30fps_normal/bbb_sunflower_1080p_30fps_normal.mp4",
        "genre": "Animals",
        "is_featured": True,
    },
    {
        "title": "Big Buck Bunny (1080p clip)",
        "description": "The first ten seconds, in full HD. " + BBB_CREDIT,
        "duration_minutes": 1,
        "video_url": "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/1080/Big_Buck_Bunny_1080_10s_30MB.mp4",
        "genre": "Short Films",
        "is_featured": False,
    },
]
BOOK = {
    "title": "The Test Book",
    "description": "Six numbered pages for checking the reader.",
    "page_count": 6,
    "pdf_url": f"{FRONTEND}/dev/read-together-test.pdf",
    "genre": "Picture Books",
    "author": "CommonGround Test Shelf",
}
CHORES = [("Feed the cat", Decimal("1.00"), None), ("Tidy your room", Decimal("2.00"), "Toys back in the box"),
          ("Read for 20 minutes", Decimal("1.50"), None)]
REWARDS = [("Pick the movie night film", Decimal("3.00"), "🎬"), ("Extra 15 minutes of games", Decimal("2.00"), "🎮"),
           ("Pancake breakfast", Decimal("5.00"), "🥞")]


def _id() -> str:
    return str(uuid.uuid4())


async def _one(db, model, *where):
    return (await db.execute(select(model).where(*where))).scalars().first()


async def _genre(db, name: str) -> KidSpaceGenre:
    g = await _one(db, KidSpaceGenre, KidSpaceGenre.name == name)
    if not g:
        g = KidSpaceGenre(id=_id(), name=name)
        db.add(g)
        await db.flush()
    return g


async def main() -> None:
    # The family, parents and children (idempotent; prints parent sign-ins).
    await seed_local_family.main()

    async with AsyncSessionLocal() as db:
        alex = await _one(db, User, User.email == seed_local_family.PARENTS[0][0])
        sam = await _one(db, User, User.email == seed_local_family.PARENTS[1][0])
        fam = await _one(db, FamilyFile, FamilyFile.parent_a_id == alex.id, FamilyFile.parent_b_id == sam.id)
        maya = await _one(db, Child, Child.family_file_id == fam.id, Child.first_name == "Maya")
        now = datetime.utcnow()

        # Maya's KidSpace login and consent.
        cu = await _one(db, ChildUser, ChildUser.child_id == maya.id)
        if not cu:
            cu = ChildUser(id=_id(), child_id=maya.id, family_file_id=fam.id, username="maya",
                           pin_hash=hash_pin(TEST_PIN), avatar_id="fox", is_active=True)
            db.add(cu)
        else:
            cu.pin_hash, cu.is_active, cu.failed_pin_attempts, cu.pin_locked_until = hash_pin(TEST_PIN), True, 0, None
        if not await _one(db, ParentalConsent, ParentalConsent.child_id == maya.id, ParentalConsent.status == "active"):
            db.add(ParentalConsent(id=_id(), child_id=maya.id, family_file_id=fam.id, status="active",
                                   method="paid_subscription", notice_version=CONSENT_NOTICE_VERSION,
                                   notice_text="Local test consent (seed_local_kidspace).",
                                   granted_by=alex.id, granted_at=now))

        # Grandma Rosa: approved by both parents, verified, allowed to chat and call Maya.
        rosa = await _one(db, CircleContact, CircleContact.family_file_id == fam.id,
                          CircleContact.contact_name == "Grandma Rosa")
        if not rosa:
            rosa = CircleContact(id=_id(), family_file_id=fam.id, child_id=maya.id, contact_name="Grandma Rosa",
                                 contact_email="grandma.local@example.test", relationship_type="grandparent",
                                 added_by=alex.id, approved_by_parent_a_at=now, approved_by_parent_b_at=now,
                                 is_active=True, is_verified=True, verified_at=now, room_number=3)
            db.add(rosa)
            await db.flush()
        if not await _one(db, CirclePermission, CirclePermission.circle_contact_id == rosa.id,
                          CirclePermission.child_id == maya.id):
            db.add(CirclePermission(id=_id(), circle_contact_id=rosa.id, child_id=maya.id, family_file_id=fam.id,
                                    can_video_call=True, can_voice_call=True, can_chat=True, can_theater=True,
                                    set_by_parent_id=alex.id))

        # Chores and rewards.
        for title, amount, desc in CHORES:
            chore = await _one(db, Chore, Chore.child_id == maya.id, Chore.title == title)
            if not chore:
                db.add(Chore(id=_id(), family_file_id=fam.id, child_id=maya.id, assigned_by=alex.id,
                             title=title, description=desc, reward_amount=amount, status="pending"))
            else:  # back to "to do", so the proof suite can run again
                chore.status, chore.completed_at, chore.approved_at, chore.approved_by = "pending", None, None, None
                chore.reward_credited, chore.completion_note = False, None
        for title, cost, emoji in REWARDS:
            if not await _one(db, Reward, Reward.family_file_id == fam.id, Reward.title == title):
                db.add(Reward(id=_id(), family_file_id=fam.id, created_by=alex.id, title=title,
                              cost_amount=cost, image_emoji=emoji, is_active=True))

        # Library.
        movie_ids = {}
        for m in MOVIES:
            g = await _genre(db, m["genre"])
            row = await _one(db, KidSpaceMovie, KidSpaceMovie.title == m["title"])
            if not row:
                row = KidSpaceMovie(id=_id(), title=m["title"])
                db.add(row)
            row.description, row.duration_minutes, row.genre_id = m["description"], m["duration_minutes"], g.id
            row.poster_url, row.video_url, row.playback_provider = BBB_POSTER, m["video_url"], "direct"
            row.age_min, row.age_max, row.is_featured, row.is_visible, row.is_approved = 3, 12, m["is_featured"], True, True
            await db.flush()
            movie_ids[m["title"]] = row.id
        g = await _genre(db, BOOK["genre"])
        author = await _one(db, KidSpaceAuthor, KidSpaceAuthor.name == BOOK["author"])
        if not author:
            author = KidSpaceAuthor(id=_id(), name=BOOK["author"], bio="Books for checking the reader.")
            db.add(author)
            await db.flush()
        book = await _one(db, KidSpaceBook, KidSpaceBook.title == BOOK["title"])
        if not book:
            book = KidSpaceBook(id=_id(), title=BOOK["title"])
            db.add(book)
        book.author_id, book.description, book.page_count, book.genre_id = author.id, BOOK["description"], BOOK["page_count"], g.id
        book.pdf_url, book.age_min, book.age_max, book.is_visible, book.is_approved = BOOK["pdf_url"], 3, 12, True, True
        await db.commit()

        out = {
            "family_file_id": fam.id,
            "child": {"id": maya.id, "child_user_id": cu.id, "name": "Maya", "username": "maya", "pin": TEST_PIN},
            "contact": {"id": rosa.id, "name": "Grandma Rosa"},
            "parents": [
                {"id": alex.id, "name": "Alex", "refresh_token": create_refresh_token({"sub": str(alex.id)})},
                {"id": sam.id, "name": "Sam", "refresh_token": create_refresh_token({"sub": str(sam.id)})},
            ],
            "movies": movie_ids,
            "book_id": book.id,
        }
        SEED_OUT.parent.mkdir(parents=True, exist_ok=True)
        SEED_OUT.write_text(json.dumps(out, indent=2))
        print(f"\nKidSpace seeded. Proof-suite file: {SEED_OUT}")


if __name__ == "__main__":
    asyncio.run(main())
