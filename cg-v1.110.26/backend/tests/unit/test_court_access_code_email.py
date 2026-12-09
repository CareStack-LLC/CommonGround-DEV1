"""FL-300 respondent access code is emailed (and retried via the outbox)."""

import hashlib

import pytest

import tests.security._fixtures  # noqa: F401  (sets test env before app imports)
from tests.security._fixtures import make_session, new_id

from app.models.case import Case
from app.services.court_form import CourtFormService
from app.services.email import email_service


@pytest.fixture
def sent(monkeypatch):
    calls = []

    async def fake_send(to_email, subject, html_body, text_body=None,
                        from_name_override=None, _retry_count=0, outbox_category=None):
        calls.append({"to": to_email, "subject": subject, "html": html_body,
                      "category": outbox_category})
        return "msg_1"

    monkeypatch.setattr(email_service, "_send_email", fake_send)
    return calls


async def _make_code(db, case_name="Rivera / Chen"):
    case = Case(id=new_id(), case_name=case_name, state="CA", status="active")
    db.add(case)
    await db.commit()
    access = await CourtFormService(db).create_respondent_access_code(
        case_id=case.id,
        respondent_email="respondent@example.com",
        respondent_name="Sam Chen",
        fl300_submission_id=new_id(),
    )
    return case, access


@pytest.mark.asyncio
async def test_access_code_email_is_sent_with_outbox_category(sent):
    engine, db = await make_session()
    try:
        case, access = await _make_code(db)
    finally:
        await db.close()
        await engine.dispose()

    assert len(sent) == 1
    mail = sent[0]
    assert mail["to"] == "respondent@example.com"
    assert mail["category"] == "court_access_code"  # retried by the outbox on failure
    assert access.access_code in mail["html"]
    assert access.access_code not in mail["subject"]
    assert "Sam Chen" in mail["html"]
    assert "Rivera / Chen" in mail["html"]
    assert "/login" in mail["html"]
    assert access.code_hash == hashlib.sha256(access.access_code.encode()).hexdigest()


@pytest.mark.asyncio
async def test_email_failure_does_not_lose_the_code(monkeypatch):
    async def boom(*args, **kwargs):
        raise RuntimeError("template exploded")

    monkeypatch.setattr(email_service, "send_respondent_access_code", boom)
    engine, db = await make_session()
    try:
        _, access = await _make_code(db)
        assert len(access.access_code) == 6 and access.access_code.isdigit()
    finally:
        await db.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_template_renders_consistently():
    html = email_service._render_template("notifications/court_access_code.html", {
        "to_name": None, "access_code": "123456", "case_name": None,
        "expires_on": "January 8, 2027", "access_url": "https://x/login",
    })
    assert "123456" in html and "Hi there" in html
    assert "Help Center" in html  # shared footer/help note
    assert "January 8, 2027" in html
