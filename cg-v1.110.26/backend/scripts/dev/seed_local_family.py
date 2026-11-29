"""Seed a local-only test family and print a dev sign-in for each parent.

LOCAL DEVELOPMENT ONLY. Refuses to run unless DATABASE_URL points at
localhost / 127.0.0.1. Parents get no Supabase account: they can't use the
normal login form, only the dev sign-in this script prints (a refresh token
signed with the local SECRET_KEY, exchanged at /auth/refresh).

    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_local_app \
        python -m scripts.dev.seed_local_family

Re-running reuses the family (matched by email) and prints fresh sign-ins.
"""

import asyncio
import json
import os
import sys
import uuid
from datetime import date
from urllib.parse import urlparse

url = os.environ.get("DATABASE_URL", "")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")

from sqlalchemy import select  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_refresh_token  # noqa: E402
from app.models.child import Child  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.user import User, UserProfile  # noqa: E402
from app.services import feature_flags  # noqa: E402

PARENTS = [
    ("alex.local@example.test", "Alex", "Rivera"),
    ("sam.local@example.test", "Sam", "Okafor"),
]
CHILDREN = [("Maya", date(2017, 4, 12)), ("Leo", date(2020, 9, 3))]


def _id() -> str:
    return str(uuid.uuid4())


async def _parent(db, email, first, last) -> User:
    user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if user:
        return user
    user = User(id=_id(), supabase_id=_id(), email=email, first_name=first,
                last_name=last, is_active=True)
    db.add(user)
    await db.flush()
    db.add(UserProfile(id=_id(), user_id=user.id, first_name=first, last_name=last,
                       timezone="America/Los_Angeles", locale="en-US", country="US",
                       subscription_tier="complete", subscription_status="active"))
    return user


async def main() -> None:
    async with AsyncSessionLocal() as db:
        a = await _parent(db, *PARENTS[0])
        b = await _parent(db, *PARENTS[1])
        fam = (await db.execute(
            select(FamilyFile).where(FamilyFile.parent_a_id == a.id, FamilyFile.parent_b_id == b.id)
        )).scalar_one_or_none()
        if not fam:
            fam = FamilyFile(id=_id(), family_file_number=f"FF-LOCAL-{uuid.uuid4().hex[:6]}",
                             title="Rivera–Okafor (local test)", created_by=a.id,
                             parent_a_id=a.id, parent_b_id=b.id, status="active",
                             timezone="America/Los_Angeles")
            db.add(fam)
            await db.flush()
            for first, dob in CHILDREN:
                db.add(Child(id=_id(), family_file_id=fam.id, first_name=first,
                             last_name="Rivera-Okafor", date_of_birth=dob, status="active"))
        await db.commit()
        for flag in feature_flags.DEFAULTS:
            await feature_flags.set_flag(db, fam.id, flag, True, a.id)
        await db.commit()

        print(f"family_file_id={fam.id}")
        for user in (a, b):
            token = create_refresh_token({"sub": str(user.id)})
            snippet = (
                "await fetch('http://localhost:8000/api/v1/auth/refresh',{method:'POST',"
                "credentials:'include',headers:{'Content-Type':'application/json'},"
                f"body:JSON.stringify({{refresh_token:{json.dumps(token)}}})}}).then(r=>r.json())"
                ".then(d=>{localStorage.setItem('user',JSON.stringify(d.user));location.href='/dashboard'})"
            )
            print(f"\n# {user.first_name} — run in the browser console on http://localhost:3000\n{snippet}")


if __name__ == "__main__":
    asyncio.run(main())
