"""
Security test suite for CommonGround.

Tests for:
- XSS (Cross-Site Scripting) protection
- SQL Injection protection
- Input validation and sanitization
- Authentication and authorization
- CSRF protection
"""

from datetime import timedelta

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from tests.security._fixtures import make_family, make_session, make_user

from app.utils.sanitize import (
    sanitize_text,
    sanitize_email,
    sanitize_filename,
    sanitize_url,
    validate_phone,
    sanitize_case_name
)


# =============================================================================
# Shared app fixture: real routers on an in-memory SQLite database
# =============================================================================


@pytest_asyncio.fixture
async def api(monkeypatch):
    """Family-file and message routers wired to SQLite, two parents, one family."""
    from app.api.v1.endpoints import family_files, messages
    from app.core import redis_client
    from app.core.config import settings
    from app.core.database import get_db
    from app.core.security import create_access_token
    from app.services.aria import aria_service

    engine, db = await make_session()
    a, b = make_user("a"), make_user("b")
    fam = make_family(a, b)
    fam.aria_enabled = True
    fam.aria_provider = "regex"  # deterministic, no LLM calls
    fam.aria_mode = "standard"
    db.add_all([a, b, fam])
    await db.commit()

    async def _no_redis():
        return None

    async def _noop(*args, **kwargs):
        return None

    monkeypatch.setattr(redis_client, "get_redis", _no_redis)
    monkeypatch.setattr(settings, "ARIA_V2_ENABLED", False, raising=False)
    monkeypatch.setattr(aria_service, "log_event", _noop)
    monkeypatch.setattr(messages.manager, "send_personal_message", _noop, raising=False)
    # No Daily.co in tests: family-file creation's call-room step is a no-op.
    monkeypatch.setattr(
        family_files.parent_call_service, "get_or_create_permanent_room", _room_stub
    )

    app = FastAPI()
    app.include_router(family_files.router, prefix="/api/v1/family-files")
    app.include_router(messages.router, prefix="/api/v1/messages")

    async def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    client = AsyncClient(transport=ASGITransport(app=app), base_url="http://t")
    token = create_access_token({"sub": a.id})
    yield {
        "client": client, "db": db, "a": a, "b": b, "fam": fam,
        "auth": {"Authorization": f"Bearer {token}"},
    }
    await client.aclose()
    await db.close()
    await engine.dispose()


async def _room_stub(*args, **kwargs):
    class _Room:
        daily_room_name = "test-room"

    return _Room()


XSS = "<script>alert('xss')</script><img src=x onerror=alert(1)>Pickup is at 5pm"


# =============================================================================
# XSS Protection Tests
# =============================================================================

class TestXSSProtection:
    """Test XSS (Cross-Site Scripting) protection."""

    def test_sanitize_text_removes_script_tags(self):
        """Test that script tags are removed from text."""
        malicious = "<script>alert('xss')</script>Hello World"
        sanitized = sanitize_text(malicious)
        assert "<script" not in sanitized
        assert "Hello World" in sanitized

    def test_sanitize_text_removes_inline_javascript(self):
        """Test that inline JavaScript is removed."""
        malicious = "<img src=x onerror='alert(1)'>"
        sanitized = sanitize_text(malicious)
        assert "onerror" not in sanitized
        assert "alert" not in sanitized

    def test_sanitize_text_removes_dangerous_patterns(self):
        """Test that dangerous patterns are removed."""
        dangerous_patterns = [
            "javascript:alert('xss')",
            "<iframe src='evil.com'>",
            "data:text/html,<script>alert('xss')</script>",
            "vbscript:msgbox('xss')",
            "<object data='evil.swf'>",
            "<embed src='evil.swf'>"
        ]

        for pattern in dangerous_patterns:
            sanitized = sanitize_text(pattern)
            # Verify dangerous elements are removed or neutralized
            assert "<script" not in sanitized.lower()
            assert "javascript:" not in sanitized.lower()
            assert "<iframe" not in sanitized.lower()
            assert "onerror" not in sanitized.lower()

    def test_sanitize_text_preserves_safe_content(self):
        """Test that safe content is preserved."""
        safe_text = "This is a safe message with normal text."
        sanitized = sanitize_text(safe_text)
        assert sanitized == safe_text

    def test_sanitize_text_enforces_max_length(self):
        """Test that max length is enforced."""
        long_text = "a" * 15000
        sanitized = sanitize_text(long_text, max_length=10000)
        assert len(sanitized) <= 10000

    @pytest.mark.asyncio
    async def test_message_endpoint_sanitizes_content(self, api):
        """The message API strips markup: tags-only content is refused and
        mixed content comes back without tags or handlers."""
        body = {"family_file_id": api["fam"].id, "recipient_id": api["b"].id}
        r = await api["client"].post(
            "/api/v1/messages/", json={**body, "content": "<img src=x onerror=alert(1)>"},
            headers=api["auth"],
        )
        assert r.status_code == 422  # nothing left after sanitizing

        r = await api["client"].post(
            "/api/v1/messages/", json={**body, "content": XSS}, headers=api["auth"]
        )
        assert r.status_code == 201, r.text
        content = r.json()["content"]
        assert "<script" not in content.lower()
        assert "onerror" not in content.lower()
        assert "Pickup is at 5pm" in content


# =============================================================================
# SQL Injection Protection Tests
# =============================================================================

class TestSQLInjectionProtection:
    """Test SQL injection protection."""

    def test_sql_injection_in_email_registration(self):
        """Classic injection strings are not valid emails at registration."""
        from pydantic import ValidationError
        from app.schemas.auth import RegisterRequest

        for email in (
            "admin'--",
            "' OR '1'='1",
            "x@example.com' OR 1=1--",
            "a@b.com; DROP TABLE users;--",
            "\"; DELETE FROM users; --@example.com",
        ):
            with pytest.raises(ValidationError):
                RegisterRequest(
                    email=email, password="SecurePass123", first_name="T", last_name="U"
                )

    @pytest.mark.asyncio
    async def test_email_lookup_is_parameterized(self):
        """The ORM email lookup used at login/registration treats input as data."""
        from app.models.user import User

        engine, db = await make_session()
        try:
            db.add_all([make_user("a"), make_user("b")])
            await db.commit()
            for payload in ("' OR '1'='1", "x' OR 1=1--", "'; DROP TABLE users;--"):
                found = (
                    await db.execute(select(User).where(User.email == payload))
                ).scalar_one_or_none()
                assert found is None
            assert (await db.execute(select(func.count(User.id)))).scalar() == 2
        finally:
            await db.close()
            await engine.dispose()

    @pytest.mark.asyncio
    async def test_sql_injection_in_search_parameters(self):
        """The admin chatbot search (a free-text ILIKE) matches literally."""
        from app.models.chatbot import ChatbotSession, ChatbotVisitor
        from app.services.chatbot import chatbot_service

        engine, db = await make_session()
        try:
            visitor = ChatbotVisitor(name="Jordan Reyes", email="jordan@example.com", ip_address="1.1.1.1")
            db.add(visitor)
            await db.flush()
            db.add(ChatbotSession(visitor_id=visitor.id, status="active"))
            await db.commit()

            _, total = await chatbot_service.list_sessions(db=db, search="Jordan")
            assert total == 1
            for payload in ("test' OR 1=1--", "%' OR '1'='1", "'; DROP TABLE chatbot_sessions;--"):
                sessions, total = await chatbot_service.list_sessions(db=db, search=payload)
                assert total == 0 and list(sessions) == []
            # Tables are intact after the attempts.
            _, total = await chatbot_service.list_sessions(db=db, search="Jordan")
            assert total == 1
        finally:
            await db.close()
            await engine.dispose()


# =============================================================================
# Input Validation Tests
# =============================================================================

class TestInputValidation:
    """Test input validation and length limits."""

    def test_reject_empty_message_content(self):
        """Test that empty message content is rejected."""
        from pydantic import ValidationError
        from app.schemas.message import MessageCreate

        with pytest.raises(ValidationError):
            MessageCreate(
                case_id="123",
                recipient_id="456",
                content="",
                message_type="text"
            )

    def test_reject_message_exceeding_max_length(self):
        """Test that messages exceeding max length are rejected."""
        from pydantic import ValidationError
        from app.schemas.message import MessageCreate

        long_content = "a" * 15000  # Exceeds 10000 char limit

        with pytest.raises(ValidationError):
            MessageCreate(
                case_id="123",
                recipient_id="456",
                content=long_content,
                message_type="text"
            )

    def test_validate_email_format(self):
        """Test email validation."""
        # Valid email
        valid_email = sanitize_email("user@example.com")
        assert valid_email == "user@example.com"

        # Invalid emails should raise ValueError
        invalid_emails = [
            "not-an-email",
            "missing@domain",
            "@no-local.com",
            "spaces in@email.com",
            "double..dots@example.com"
        ]

        for email in invalid_emails:
            with pytest.raises(ValueError):
                sanitize_email(email)

    def test_validate_phone_format(self):
        """Test phone number validation."""
        # Valid phone numbers
        assert validate_phone("+15551234567") == "+15551234567"
        assert validate_phone("555-123-4567") == "5551234567"
        assert validate_phone("(555) 123-4567") == "5551234567"

        # Invalid phone numbers
        invalid_phones = [
            "123",  # Too short
            "abcdefghijk",  # Not digits
            "+1-555-CALL-NOW",  # Letters
            "123456789012345678"  # Too long
        ]

        for phone in invalid_phones:
            with pytest.raises(ValueError):
                validate_phone(phone)

    def test_validate_case_name(self):
        """Test case name validation."""
        # Valid case names
        valid_names = [
            "Smith v. Jones",
            "Family Case 2025",
            "Doe vs. Doe"
        ]

        for name in valid_names:
            sanitized = sanitize_case_name(name)
            assert len(sanitized) >= 3
            assert len(sanitized) <= 200

        # Invalid case names
        with pytest.raises(ValueError):
            sanitize_case_name("AB")  # Too short

        with pytest.raises(ValueError):
            sanitize_case_name("")  # Empty

        # Very long case name should be truncated
        long_name = "A" * 300
        sanitized_long = sanitize_case_name(long_name)
        assert len(sanitized_long) == 200  # Truncated to max length

    def test_password_strength_requirements(self):
        """Test password strength validation."""
        from pydantic import ValidationError
        from app.schemas.auth import RegisterRequest

        # Valid password
        valid_request = RegisterRequest(
            email="test@example.com",
            password="SecurePass123",
            first_name="Test",
            last_name="User"
        )
        assert valid_request.password == "SecurePass123"

        # Too short
        with pytest.raises(ValidationError):
            RegisterRequest(
                email="test@example.com",
                password="short1",
                first_name="Test",
                last_name="User"
            )

        # No number
        with pytest.raises(ValidationError):
            RegisterRequest(
                email="test@example.com",
                password="NoNumbersHere",
                first_name="Test",
                last_name="User"
            )

        # No letter
        with pytest.raises(ValidationError):
            RegisterRequest(
                email="test@example.com",
                password="12345678",
                first_name="Test",
                last_name="User"
            )


# =============================================================================
# File Upload Security Tests
# =============================================================================

class TestFileUploadSecurity:
    """Test file upload security."""

    def test_sanitize_filename_prevents_path_traversal(self):
        """Test that path traversal is prevented in filenames."""
        dangerous_filenames = [
            "../../etc/passwd",
            "../../../windows/system32/config/sam",
            "..\\..\\..\\windows\\system32",
            "/etc/shadow",
            "C:\\Windows\\System32\\config\\SAM"
        ]

        for filename in dangerous_filenames:
            sanitized = sanitize_filename(filename)
            # Should not contain path separators
            assert "/" not in sanitized
            assert "\\" not in sanitized
            # Should not start with ..
            assert not sanitized.startswith("..")

    def test_sanitize_filename_removes_dangerous_chars(self):
        """Test that dangerous characters are removed from filenames."""
        dangerous = "file!@#$%^&*()name.pdf"
        sanitized = sanitize_filename(dangerous)
        # Should only contain alphanumeric, dash, underscore, period
        import re
        assert re.match(r'^[a-zA-Z0-9\-_.]+$', sanitized)

    def test_sanitize_filename_preserves_extension(self):
        """Test that file extension is preserved."""
        filename = "important_document.pdf"
        sanitized = sanitize_filename(filename)
        assert sanitized.endswith(".pdf")


# =============================================================================
# URL Validation Tests
# =============================================================================

class TestURLValidation:
    """Test URL validation and SSRF protection."""

    def test_reject_javascript_protocol(self):
        """Test that javascript: URLs are rejected."""
        with pytest.raises(ValueError):
            sanitize_url("javascript:alert('xss')")

    def test_reject_data_protocol(self):
        """Test that data: URLs are rejected."""
        with pytest.raises(ValueError):
            sanitize_url("data:text/html,<script>alert('xss')</script>")

    def test_reject_file_protocol(self):
        """Test that file: URLs are rejected."""
        with pytest.raises(ValueError):
            sanitize_url("file:///etc/passwd")

    def test_reject_internal_urls(self):
        """Test that internal/localhost URLs are rejected (SSRF prevention)."""
        internal_urls = [
            "http://localhost:8080/admin",
            "http://127.0.0.1/secret",
            "http://192.168.1.1/router",
            "http://10.0.0.1/internal",
            "http://172.16.0.1/private"
        ]

        for url in internal_urls:
            with pytest.raises(ValueError):
                sanitize_url(url)

    def test_accept_valid_https_urls(self):
        """Test that valid HTTPS URLs are accepted."""
        valid_urls = [
            "https://example.com",
            "https://www.example.com/path",
            "https://subdomain.example.com:8443/api"
        ]

        for url in valid_urls:
            sanitized = sanitize_url(url)
            assert sanitized == url


# =============================================================================
# Authentication & Authorization Tests
# =============================================================================

class TestAuthenticationSecurity:
    """Test authentication and authorization security."""

    PROTECTED = [
        ("GET", "/api/v1/family-files/"),
        ("POST", "/api/v1/family-files/"),
        ("POST", "/api/v1/messages/"),
        ("GET", "/api/v1/messages/family-file/some-id"),
    ]

    @pytest.mark.asyncio
    async def test_protected_endpoints_require_auth(self, api):
        """No Authorization header -> 401, and the valid token works."""
        for method, path in self.PROTECTED:
            r = await api["client"].request(method, path, json={})
            assert r.status_code == 401, (method, path, r.status_code)
        r = await api["client"].get("/api/v1/family-files/", headers=api["auth"])
        assert r.status_code == 200, r.text

    @pytest.mark.asyncio
    async def test_invalid_token_rejected(self, api):
        """Garbage, wrongly-signed, and refresh tokens are all refused."""
        import jwt
        from app.core.config import settings
        from app.core.security import create_refresh_token

        forged = jwt.encode(
            {"sub": api["a"].id, "type": "access"}, "not-the-secret", algorithm=settings.JWT_ALGORITHM
        )
        unsigned = jwt.encode({"sub": api["a"].id, "type": "access"}, None, algorithm="none")
        for token in ("not.a.jwt", "abc", forged, unsigned, create_refresh_token({"sub": api["a"].id})):
            r = await api["client"].get(
                "/api/v1/family-files/", headers={"Authorization": f"Bearer {token}"}
            )
            assert r.status_code == 401, token

    @pytest.mark.asyncio
    async def test_expired_token_rejected(self, api):
        from app.core.security import create_access_token

        expired = create_access_token({"sub": api["a"].id}, expires_delta=timedelta(seconds=-5))
        r = await api["client"].get(
            "/api/v1/family-files/", headers={"Authorization": f"Bearer {expired}"}
        )
        assert r.status_code == 401


# =============================================================================
# Integration Tests
# =============================================================================

class TestSecurityIntegration:
    """Integration tests for security features."""

    @pytest.mark.asyncio
    async def test_message_creation_with_xss_attempt(self, api):
        """Authenticate, send an XSS payload, and check what the DB stored."""
        from app.models.message import Message

        r = await api["client"].post(
            "/api/v1/messages/",
            json={"family_file_id": api["fam"].id, "recipient_id": api["b"].id, "content": XSS},
            headers=api["auth"],
        )
        assert r.status_code == 201, r.text
        stored = (
            await api["db"].execute(select(Message).where(Message.id == r.json()["id"]))
        ).scalar_one()
        for text in (stored.content, stored.original_content or ""):
            assert "<script" not in text.lower()
            assert "onerror" not in text.lower()
        assert "Pickup is at 5pm" in stored.content

    @pytest.mark.asyncio
    async def test_case_creation_with_sql_injection_attempt(self, api):
        """A family file titled with SQL is stored as text; tables survive."""
        from app.models.family_file import FamilyFile
        from app.models.user import User

        from app.core.security import create_access_token

        newcomer = make_user("c")  # no family file yet, so the plan limit isn't hit
        api["db"].add(newcomer)
        await api["db"].commit()
        title = "Smith'); DROP TABLE users;--"
        r = await api["client"].post(
            "/api/v1/family-files/",
            json={"title": title, "state": "CA"},
            headers={"Authorization": f"Bearer {create_access_token({'sub': newcomer.id})}"},
        )
        assert r.status_code == 201, r.text
        created = (
            await api["db"].execute(select(FamilyFile).where(FamilyFile.id == r.json()["id"]))
        ).scalar_one()
        assert "DROP TABLE users" in created.title
        assert (await api["db"].execute(select(func.count(User.id)))).scalar() == 3


# =============================================================================
# CSRF Protection Tests
# =============================================================================

class TestCSRFProtection:
    """Test CSRF protection."""

    @pytest.mark.asyncio
    async def test_jwt_tokens_prevent_csrf(self, api):
        """Access tokens are only read from the Authorization header, so a
        browser's ambient cookies can't authenticate a forged request."""
        from app.core.config import settings

        token = api["auth"]["Authorization"].split(" ", 1)[1]
        for name in ("access_token", "token", settings.REFRESH_COOKIE_NAME, "Authorization"):
            api["client"].cookies.clear()
            api["client"].cookies.set(name, token)
            r = await api["client"].post(
                "/api/v1/messages/",
                json={"family_file_id": api["fam"].id, "recipient_id": api["b"].id, "content": "hi"},
            )
            assert r.status_code == 401, name
        api["client"].cookies.clear()

    def test_refresh_cookie_is_httponly_samesite_and_scoped(self):
        """The one cookie the API sets is HttpOnly, SameSite and limited to /auth."""
        from fastapi import Response
        from app.core.auth_cookies import REFRESH_COOKIE_PATH, set_refresh_cookie

        resp = Response()
        set_refresh_cookie(resp, "r-token")
        header = resp.headers["set-cookie"].lower()
        assert "httponly" in header
        assert "samesite=" in header
        assert f"path={REFRESH_COOKIE_PATH.lower()}" in header
        assert REFRESH_COOKIE_PATH.endswith("/auth")


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
