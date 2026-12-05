"""Shared test fixtures.

Integration tests need a reachable Postgres with the app schema. The URL
resolves from TEST_DATABASE_URL, then DATABASE_URL, then the docker-compose
default. Tests using `db_engine` are skipped automatically when no database
is reachable.
"""

import os

# Never report test-run errors to the real Sentry project: a developer's .env
# carries the production DSN, and deliberate failures in tests (circuit
# breakers, 503s, fake keys) were landing in the production issue list.
# Set before app modules import settings.
os.environ["SENTRY_DSN"] = ""
import uuid

import pytest
import pytest_asyncio

DEFAULT_TEST_DB = "postgresql+asyncpg://postgres:postgres@localhost:5432/commonground"


def _test_db_url() -> str:
    url = (
        os.environ.get("TEST_DATABASE_URL")
        or os.environ.get("DATABASE_URL")
        or DEFAULT_TEST_DB
    )
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
    return url


@pytest_asyncio.fixture
async def db_engine():
    """Async engine against the integration database; skips if unreachable."""
    from sqlalchemy.ext.asyncio import create_async_engine

    engine = create_async_engine(_test_db_url(), poolclass=None)
    try:
        async with engine.connect() as conn:
            pass
    except Exception as exc:  # pragma: no cover — environment-dependent
        await engine.dispose()
        pytest.skip(f"integration database unreachable: {exc}")
    yield engine
    await engine.dispose()


@pytest_asyncio.fixture
async def session_factory(db_engine):
    from sqlalchemy.ext.asyncio import async_sessionmaker

    return async_sessionmaker(db_engine, expire_on_commit=False)


@pytest.fixture
def unique_id():
    """Factory for unique string ids so tests never collide with dev data."""
    return lambda: str(uuid.uuid4())


_TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
_E2E_DIR = os.path.join(_TESTS_DIR, "e2e")
_SYSTEM_VERIFICATION_DIR = os.path.join(_TESTS_DIR, "system_verification")
_SYSTEM_VERIFICATION_REASON = (
    "placeholder scaffolding: SQLite fixtures cannot render JSONB, auth "
    "fixtures return a fake 'Bearer test-token', websocket modules need a "
    "live server"
)


def pytest_collection_modifyitems(config, items):
    """Everything under tests/e2e/ drives a live API + seeded Supabase users.

    Marked `e2e` so CI can exclude it explicitly with `-m "not e2e"` rather
    than by silently ignoring the directory. Other live-server modules carry
    a module-level `pytestmark = pytest.mark.e2e` instead.
    """
    for item in items:
        path = str(item.fspath)
        if path.startswith(_E2E_DIR + os.sep):
            item.add_marker(pytest.mark.e2e)
        elif path.startswith(_SYSTEM_VERIFICATION_DIR + os.sep):
            item.add_marker(
                pytest.mark.quarantine(reason=_SYSTEM_VERIFICATION_REASON)
            )


@pytest.fixture(autouse=True)
def _families_on_complete_plan(request, monkeypatch):
    """Treat every family as on Complete unless a test opts into real plans.

    Plan gates (services/feature_gate) refuse KidSpace, Circle, payments, ...
    for families below the plan. Tests written for other behaviour (consent,
    moderation, payments) build families without subscriptions; they keep
    testing that behaviour. Tests of the gates themselves use
    ``@pytest.mark.real_plans`` (see tests/security/test_plan_gates.py).
    """
    if request.node.get_closest_marker("real_plans"):
        return
    try:
        from app.services import feature_gate
    except Exception:  # pragma: no cover - app not importable in this run
        return

    async def _complete(db, family_file_id):
        return "complete"

    monkeypatch.setattr(feature_gate, "family_tier", _complete)


# ---------------------------------------------------------------------------
# Transactional session + minimal family graph (Postgres, migrated schema).
# Everything a test writes is rolled back, so tests never leave rows behind.
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture
async def db_session(db_engine):
    from sqlalchemy.ext.asyncio import AsyncSession

    async with db_engine.connect() as conn:
        trans = await conn.begin()
        session = AsyncSession(
            bind=conn,
            expire_on_commit=False,
            join_transaction_mode="create_savepoint",
        )
        try:
            yield session
        finally:
            await session.close()
            await trans.rollback()


@pytest_asyncio.fixture
async def family_file_fixture(db_session, unique_id):
    from app.models.family_file import FamilyFile
    from app.models.user import User

    parents = []
    for label in ("ParentA", "ParentB"):
        uid = unique_id()
        db_session.add(User(
            id=uid, supabase_id=unique_id(), email=f"test-{uid}@example.com",
            first_name="Test", last_name=label, email_verified=True,
            phone_verified=False, is_active=True, is_deleted=False,
            mfa_enabled=False,
        ))
        parents.append(uid)
    ff_id = unique_id()
    ff = FamilyFile(
        id=ff_id, family_file_number=f"TEST-{ff_id[:8]}", title="Test family",
        created_by=parents[0], parent_a_id=parents[0], parent_b_id=parents[1],
    )
    db_session.add(ff)
    await db_session.flush()
    return ff


@pytest_asyncio.fixture
async def child_fixture(db_session, family_file_fixture):
    from datetime import date

    from app.models.child import Child

    child = Child(
        family_file_id=family_file_fixture.id,
        created_by=family_file_fixture.parent_a_id,
        first_name="Test", last_name="Child", date_of_birth=date(2018, 5, 1),
    )
    db_session.add(child)
    await db_session.flush()
    return child


@pytest_asyncio.fixture
async def custody_exchange_fixture(
    db_session, family_file_fixture, child_fixture, unique_id
):
    from datetime import datetime

    from app.models.custody_exchange import CustodyExchange

    exchange = CustodyExchange(
        id=unique_id(),  # model has no client-side default; services set it
        family_file_id=family_file_fixture.id,
        created_by=family_file_fixture.parent_a_id,
        from_parent_id=family_file_fixture.parent_a_id,
        to_parent_id=family_file_fixture.parent_b_id,
        exchange_type="dropoff", child_ids=[child_fixture.id],
        scheduled_time=datetime(2026, 1, 15, 18, 0), duration_minutes=30,
        is_recurring=False, status="active", notes_visible_to_coparent=False,
    )
    db_session.add(exchange)
    await db_session.flush()
    return exchange
