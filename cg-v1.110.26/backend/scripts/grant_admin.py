#!/usr/bin/env python3
"""Grant (or revoke) SuperAdmin Portal access for one existing user.

Replaces the old startup hook that made four hardcoded emails super_admin on
every boot. Run it by hand, against the database you mean, with that
database's DATABASE_URL in the environment:

    cd backend
    DATABASE_URL=postgresql+asyncpg://... python scripts/grant_admin.py person@example.com
    DATABASE_URL=... python scripts/grant_admin.py person@example.com --role ops_lead
    DATABASE_URL=... python scripts/grant_admin.py person@example.com --revoke

The user must already have an account (registered and email-verified).
"""

import argparse
import asyncio
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

ROLES = ("super_admin", "ops_lead", "csm", "support_agent")


def _async_url(url: str) -> str:
    url = url.strip()
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+asyncpg://", 1)
    if url.startswith("postgresql://") and "+asyncpg" not in url:
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)
    return url


async def run(email: str, role: str, revoke: bool) -> int:
    from sqlalchemy import func, select
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
    from sqlalchemy.orm import sessionmaker

    from app.models.user import User

    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2

    engine = create_async_engine(_async_url(database_url), echo=False)
    factory = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with factory() as db:
            user = (
                await db.execute(select(User).where(func.lower(User.email) == email.lower()))
            ).scalar_one_or_none()
            if user is None:
                print(f"No user with email {email}", file=sys.stderr)
                return 1
            if revoke:
                user.is_admin = False
                user.admin_role = None
            else:
                if not user.email_verified:
                    print(f"{email} has not verified their email; refusing", file=sys.stderr)
                    return 1
                user.is_admin = True
                user.admin_role = role
            await db.commit()
            state = "revoked" if revoke else f"granted ({role})"
            print(f"Admin access {state} for {user.email} (id {user.id})")
            return 0
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("email")
    parser.add_argument("--role", choices=ROLES, default="super_admin")
    parser.add_argument("--revoke", action="store_true")
    args = parser.parse_args()
    sys.exit(asyncio.run(run(args.email, args.role, args.revoke)))


if __name__ == "__main__":
    main()
