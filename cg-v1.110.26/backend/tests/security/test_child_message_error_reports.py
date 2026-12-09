"""SAFE-04: a child's message never reaches an error report.

A real request to the child's send endpoint fails inside the message path with
a database error that carries the message as a SQL parameter (as SQLAlchemy
errors do), while the message is also in the stack frames' local variables.
Sentry runs with the app's own init options (app.main._sentry_init_options),
so before_send / before_send_log are the production ones; a transport keeps
everything that would have left the server. None of it may contain the text.
"""

import json
from datetime import date

import pytest
import pytest_asyncio
import sentry_sdk
from httpx import ASGITransport, AsyncClient
from sentry_sdk.transport import Transport
from sqlalchemy.exc import IntegrityError

from tests.security._fixtures import consent_for, make_family, make_session, make_user, new_id

from app import main as app_main
from app.core.database import get_db
from app.core.security import get_current_child_user
from app.models.child import Child
from app.models.kidcoms import ChildUser
from app.services import family_messaging as fm
from app.services.aria_child_chat import aria_child_chat_monitor

SECRET = "Maya-private-7731 my teacher was mean to me today"


class _Keep(Transport):
    """Keeps every envelope instead of sending it."""

    sent: list = []

    def capture_envelope(self, envelope):
        _Keep.sent.append(envelope)


def _everything_sent() -> str:
    out = []
    for env in _Keep.sent:
        for item in env.items:
            payload = item.payload
            body = payload.json if payload.json is not None else payload.get_bytes().decode("utf-8", "replace")
            out.append(json.dumps(body) if not isinstance(body, str) else body)
    return "\n".join(out)


def _events():
    for env in _Keep.sent:
        for item in env.items:
            if item.type == "event" and item.payload.json:
                yield item.payload.json


@pytest_asyncio.fixture
async def ctx(monkeypatch):
    engine, db = await make_session()
    a, b = make_user("mum"), make_user("dad")
    fam = make_family(a, b)
    child = Child(id=new_id(), family_file_id=fam.id, first_name="Maya", last_name="T",
                  date_of_birth=date(2017, 3, 1))
    db.add_all([a, b, fam])
    await db.commit()
    db.add(child)
    db.add(consent_for(child.id, fam.id, a.id))
    await db.commit()
    child_user = ChildUser(id=new_id(), child_id=child.id, family_file_id=fam.id,
                           username="maya", is_active=True)
    db.add(child_user)
    await db.commit()

    async def ai_clean(*args, **kwargs):
        return aria_child_chat_monitor._safe_result()

    monkeypatch.setattr(aria_child_chat_monitor, "analyze_message_with_ai", ai_clean)
    monkeypatch.setattr(app_main.settings, "ARIA3_ENABLED", False)

    # The forced error: saving the message fails the way a database error does,
    # with the message text among the SQL parameters.
    async def failing_commit():
        raise IntegrityError(
            "INSERT INTO parent_child_messages (id, content) VALUES ($1, $2)",
            (new_id(), SECRET),
            Exception("duplicate key value violates unique constraint"),
        )

    monkeypatch.setattr(db, "commit", failing_commit)

    async def _db():
        yield db

    async def _child():
        return child_user

    app = app_main.app
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[get_current_child_user] = _child

    # Sentry exactly as production starts it, with a keeping transport.
    _Keep.sent = []
    options = app_main._sentry_init_options()
    options.update(dsn="https://public@o0.ingest.sentry.io/0", transport=_Keep)
    monkeypatch.setattr(app_main.settings, "SENTRY_DSN", options["dsn"])
    sentry_sdk.init(**options)

    yield {"app": app, "child": child, "db": db}

    sentry_sdk.get_client().close()
    sentry_sdk.init()  # back to a no-op client for the rest of the run
    app.dependency_overrides.pop(get_db, None)
    app.dependency_overrides.pop(get_current_child_user, None)
    await db.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_forced_error_in_child_message_path_reports_no_message_text(ctx):
    transport = ASGITransport(app=ctx["app"], raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://api.test") as client:
        res = await client.post(
            f"/api/v1/family-messaging/threads/{ctx['child'].id}/messages/from-child",
            json={"content": SECRET},
            headers={"Authorization": "Bearer child-token"},
        )
    assert res.status_code == 500
    sentry_sdk.flush(timeout=5)

    # The error was reported (so this test isn't passing on an empty outbox)...
    errors = [e for e in _events() if e.get("exception")]
    assert errors, "the forced error should reach Sentry"
    types = {v.get("type") for e in errors for v in e["exception"]["values"]}
    assert "IntegrityError" in types
    assert all(e.get("tags", {}).get("child_facing") == "true" for e in errors)
    # ...with its stack, so it can still be debugged.
    frames = [f for e in errors for v in e["exception"]["values"]
              for f in (v.get("stacktrace") or {}).get("frames", [])]
    assert any(f.get("function") == "send_from_child" for f in frames)

    # ...and nothing that left the server holds the message, or a piece of it.
    sent = _everything_sent()
    assert SECRET not in sent
    assert "Maya-private-7731" not in sent
    assert "teacher was mean" not in sent


def test_sql_parameters_are_removed_from_any_error_text():
    value = (
        "(builtins.Exception) boom\n[SQL: INSERT INTO messages (content) VALUES ($1)]\n"
        "[parameters: ('you are [so] late again',)]\n"
        "(Background on this error at: https://sqlalche.me/e/20/gkpj)"
    )
    event = {
        "request": {"url": "https://api.x/api/v1/messages"},
        "exception": {"values": [{"type": "IntegrityError", "value": value,
                                  "stacktrace": {"frames": [{"vars": {"content": "x"}}]}}]},
        "logentry": {"message": "failed: %s", "params": ["p"], "formatted": "failed: " + value},
    }
    out = app_main._sentry_before_send(event, {})
    exc = out["exception"]["values"][0]
    assert "late again" not in exc["value"] and "[SQL: INSERT" in exc["value"]
    assert "late again" not in out["logentry"]["formatted"]
    # Not a child-facing path: frame locals stay for debugging.
    assert exc["stacktrace"]["frames"][0]["vars"] == {"content": "x"}

    log = app_main._sentry_before_send_log(
        {"severity_number": 17, "body": "failed: " + value,
         "attributes": {"sentry.message.parameter.0": value}}, {})
    assert "late again" not in log["body"]
    assert "late again" not in log["attributes"]["sentry.message.parameter.0"]


def test_child_facing_event_loses_frame_locals_and_exception_text():
    event = {
        "request": {"url": "https://api.x/api/v1/circle-messages/"},
        "exception": {"values": [{"type": "ValueError", "value": "bad message: hello Maya",
                                  "stacktrace": {"frames": [{"function": "send", "vars": {"content": "hello Maya"}}]}}]},
        "logentry": {"message": "send failed for %s", "params": ["hello Maya"], "formatted": "send failed for hello Maya"},
    }
    out = json.dumps(app_main._sentry_before_send(event, {}))
    assert "hello Maya" not in out
    assert "ValueError" in out and '"function": "send"' in out and "send failed for %s" in out
