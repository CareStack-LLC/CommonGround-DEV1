"""Shared in-memory SQLite fixtures for the Phase 0 security regression tests.

Mirrors the pattern in tests/unit/test_professional_scope_enforcement.py so the
tests run in CI without a Postgres instance.
"""

import os
import uuid

os.environ.setdefault("SECRET_KEY", "test_secret")
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://user:pass@localhost/db")
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test_anon")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "test_service")
os.environ.setdefault("ANTHROPIC_API_KEY", "test_anthropic")
os.environ.setdefault("OPENAI_API_KEY", "test_openai")
os.environ.setdefault("STRIPE_SECRET_KEY", "test_stripe")
os.environ.setdefault("STRIPE_PUBLISHABLE_KEY", "test_stripe_pub")
os.environ.setdefault("STRIPE_WEBHOOK_SECRET", "test_webhook")

from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.types import JSON


@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(type_, compiler, **kw):
    return compiler.visit_JSON(JSON(), **kw)


import app.models  # noqa: E402,F401 — register all tables on Base.metadata
from app.models.base import Base  # noqa: E402
from app.models.family_file import FamilyFile  # noqa: E402
from app.models.user import User  # noqa: E402


async def make_session():
    """Return (engine, session) on a fresh in-memory schema."""
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    return engine, factory()


def new_id() -> str:
    return str(uuid.uuid4())


def make_user(label: str) -> User:
    return User(
        id=new_id(),
        supabase_id=new_id(),
        email=f"{label}-{uuid.uuid4().hex[:6]}@test.com",
        first_name=label,
        last_name="Test",
        is_active=True,
    )


def consent_for(child_id: str, family_file_id: str, granted_by: str):
    """An active verified parental consent (COPPA) for a test child."""
    from datetime import datetime

    from app.models.parental_consent import ParentalConsent

    return ParentalConsent(
        id=new_id(), child_id=child_id, family_file_id=family_file_id, status="active",
        method="card_transaction", notice_version="test", notice_text="test",
        granted_by=granted_by, granted_at=datetime.utcnow(),
    )


def make_family(parent_a: User, parent_b: User | None) -> FamilyFile:
    return FamilyFile(
        id=new_id(),
        family_file_number=f"FF-{uuid.uuid4().hex[:8]}",
        title="Test Family",
        created_by=parent_a.id,
        parent_a_id=parent_a.id,
        parent_b_id=parent_b.id if parent_b else None,
        status="active",
    )
