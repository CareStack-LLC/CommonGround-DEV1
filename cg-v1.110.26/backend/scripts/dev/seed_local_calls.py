"""Seed what the KidSpace call proof needs, on top of seed_local_family.

LOCAL DEVELOPMENT ONLY (refuses unless DATABASE_URL is localhost, like
seed_local_family). Runs seed_local_family first, then adds, idempotently:

  * COPPA consent for each child (the current notice version)
  * a KidSpace login for Maya (username "maya-local", PIN from env)
  * an approved circle contact "Grandma Rosa" with a login (email + password
    from env), terms accepted and call-recording consent given, allowed to
    video call Maya at any time
  * KidComs settings that let the child start calls

and prints one JSON line the Playwright proof reads:
  {"family_file_id", "child_id", "child_username", "contact_email",
   "parent_a_refresh", "parent_b_refresh", "parent_a_id"}

The child PIN and contact password are fixed test values for this local
database only (override with KIDSPACE_TEST_CHILD_PIN / KIDSPACE_TEST_CONTACT_PASSWORD);
the Playwright proof uses the same defaults.

    DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/cg_local_app \\
        python -m scripts.dev.seed_local_calls
"""

import asyncio
import contextlib
import io
import json
import os
import sys
import uuid
from datetime import datetime
from urllib.parse import urlparse

url = os.environ.get("DATABASE_URL", "")
if urlparse(url.replace("+asyncpg", "")).hostname not in ("localhost", "127.0.0.1"):
    sys.exit("Refusing to run: DATABASE_URL must point at localhost.")

from sqlalchemy import select  # noqa: E402

import app.models  # noqa: E402,F401
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_refresh_token  # noqa: E402
from app.models.child import Child  # noqa: E402
from app.models.circle import CircleContact  # noqa: E402
from app.models.circle_call_consent import CircleCallConsent  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.kidcoms import ChildUser, CirclePermission, CircleUser, KidComsSettings  # noqa: E402
from app.models.parental_consent import ParentalConsent  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services import circle_call_consent  # noqa: E402
from app.services.my_circle import hash_password, hash_pin  # noqa: E402
from app.services.parental_consent import CONSENT_NOTICE_VERSION  # noqa: E402
from scripts.dev import seed_local_family  # noqa: E402

CHILD_USERNAME = "maya-local"
CONTACT_EMAIL = "rosa.local@example.test"


def _id() -> str:
    return str(uuid.uuid4())


async def main() -> None:
    pin = os.environ.get("KIDSPACE_TEST_CHILD_PIN", "2468")
    password = os.environ.get("KIDSPACE_TEST_CONTACT_PASSWORD", "local-test-only-Rosa-2026")

    with contextlib.redirect_stdout(io.StringIO()):
        await seed_local_family.main()

    now = datetime.utcnow()
    async with AsyncSessionLocal() as db:
        a = (await db.execute(select(User).where(User.email == seed_local_family.PARENTS[0][0]))).scalar_one()
        b = (await db.execute(select(User).where(User.email == seed_local_family.PARENTS[1][0]))).scalar_one()
        fam = (await db.execute(
            select(FamilyFile).where(FamilyFile.parent_a_id == a.id, FamilyFile.parent_b_id == b.id)
        )).scalar_one()
        children = (await db.execute(select(Child).where(Child.family_file_id == fam.id))).scalars().all()
        maya = next(c for c in children if c.first_name == "Maya")

        for child in children:
            has = (await db.execute(select(ParentalConsent).where(
                ParentalConsent.child_id == child.id, ParentalConsent.status == "active",
            ))).scalars().first()
            if not has:
                db.add(ParentalConsent(
                    id=_id(), child_id=child.id, family_file_id=fam.id, status="active",
                    method="paid_subscription", notice_version=CONSENT_NOTICE_VERSION,
                    notice_text="Local test consent", granted_by=a.id, granted_at=now,
                ))

        settings = (await db.execute(
            select(KidComsSettings).where(KidComsSettings.family_file_id == fam.id)
        )).scalar_one_or_none()
        if not settings:
            settings = KidComsSettings(id=_id(), family_file_id=fam.id)
            db.add(settings)
        settings.allow_child_to_initiate = True
        settings.require_parent_in_call = False
        settings.enforce_availability = False
        settings.max_daily_sessions = 100

        child_user = (await db.execute(
            select(ChildUser).where(ChildUser.child_id == maya.id)
        )).scalar_one_or_none()
        if not child_user:
            child_user = ChildUser(id=_id(), child_id=maya.id, family_file_id=fam.id,
                                   username=CHILD_USERNAME, pin_hash=hash_pin(pin), is_active=True)
            db.add(child_user)
        child_user.username, child_user.pin_hash, child_user.is_active = CHILD_USERNAME, hash_pin(pin), True

        contact = (await db.execute(select(CircleContact).where(
            CircleContact.family_file_id == fam.id, CircleContact.contact_name == "Grandma Rosa",
        ))).scalar_one_or_none()
        if not contact:
            contact = CircleContact(id=_id(), family_file_id=fam.id, contact_name="Grandma Rosa",
                                    contact_email=CONTACT_EMAIL, relationship_type="grandparent",
                                    added_by=a.id)
            db.add(contact)
        contact.is_active, contact.is_verified = True, True
        contact.approved_by_parent_a_at = contact.approved_by_parent_a_at or now
        contact.approved_by_parent_b_at = contact.approved_by_parent_b_at or now
        await db.flush()

        perm = (await db.execute(select(CirclePermission).where(
            CirclePermission.circle_contact_id == contact.id, CirclePermission.child_id == maya.id,
        ))).scalar_one_or_none()
        if not perm:
            perm = CirclePermission(id=_id(), circle_contact_id=contact.id, child_id=maya.id,
                                    family_file_id=fam.id)
            db.add(perm)
        perm.can_video_call = perm.can_voice_call = perm.can_chat = True
        perm.allowed_days = None
        perm.allowed_start_time = perm.allowed_end_time = None

        cu = (await db.execute(select(CircleUser).where(CircleUser.email == CONTACT_EMAIL))).scalar_one_or_none()
        if not cu:
            cu = CircleUser(id=_id(), circle_contact_id=contact.id, email=CONTACT_EMAIL)
            db.add(cu)
        cu.circle_contact_id, cu.password_hash, cu.is_active = contact.id, hash_password(password), True
        cu.terms_accepted_at = cu.terms_accepted_at or now
        await db.flush()

        if not await circle_call_consent.has_consent(db, contact.id):
            db.add(CircleCallConsent(id=_id(), circle_contact_id=contact.id, circle_user_id=cu.id,
                                     text_version=circle_call_consent.CURRENT_CONSENT_VERSION,
                                     consented_at=now))
        await db.commit()

        print(json.dumps({
            "family_file_id": fam.id,
            "child_id": maya.id,
            "child_username": CHILD_USERNAME,
            "contact_email": CONTACT_EMAIL,
            "parent_a_id": a.id,
            "parent_a_refresh": create_refresh_token({"sub": str(a.id)}),
            "parent_b_refresh": create_refresh_token({"sub": str(b.id)}),
        }))


if __name__ == "__main__":
    asyncio.run(main())
