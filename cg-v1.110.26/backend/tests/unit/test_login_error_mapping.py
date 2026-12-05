"""Supabase Auth rejections must map to client errors, not 500s."""
import pytest
from supabase_auth.errors import AuthApiError

from app.services.auth import _login_http_error


@pytest.mark.parametrize(
    "status_code,code,message,expected",
    [
        (400, "invalid_credentials", "Invalid login credentials", 401),
        (400, None, "Invalid login credentials", 401),
        (400, "email_not_confirmed", "Email not confirmed", 403),
        (429, "over_request_rate_limit", "Too many requests", 429),
        (500, "unexpected_failure", "boom", 503),
    ],
)
def test_login_http_error_mapping(status_code, code, message, expected):
    exc = _login_http_error(AuthApiError(message, status_code, code))
    assert exc.status_code == expected
    # Never echo Supabase's raw message back to the client.
    assert exc.detail != message
