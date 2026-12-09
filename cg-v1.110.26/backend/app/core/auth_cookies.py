"""HttpOnly refresh-token cookie helpers.

Strategy: the short-lived ACCESS token stays in frontend memory (sent as a
Bearer header — so the API stays immune to CSRF), while the long-lived REFRESH
token is delivered as an HttpOnly cookie the browser stores and JS can never
read. That removes both tokens from localStorage (the XSS-exfiltration risk)
without adding CSRF surface to every endpoint: only /auth/refresh consumes the
cookie, and its response isn't readable cross-origin, so a forged cross-site
call to it gains nothing.

Cross-subdomain note: frontend (www.find-commonground.com) and API
(api.find-commonground.com) differ, so the cookie needs Domain=.find-commonground.com
and SameSite=None; Secure to be sent on the cross-subdomain XHR. On localhost
(COOKIE_DOMAIN empty) we emit a host-only, SameSite=Lax cookie so dev works over
http.
"""
from __future__ import annotations

from fastapi import Response

from app.core.config import settings

# Scope the cookie to the auth routes so it isn't sent on every API call.
REFRESH_COOKIE_PATH = f"/api/{settings.API_VERSION}/auth"


def set_refresh_cookie(response: Response, refresh_token: str) -> None:
    """Attach the HttpOnly refresh-token cookie to a response."""
    domain = settings.COOKIE_DOMAIN or None
    # Cross-subdomain delivery requires SameSite=None + Secure. Locally
    # (no domain) fall back to Lax so it works over plain http.
    cross_site = bool(domain)
    response.set_cookie(
        key=settings.REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        httponly=True,
        secure=cross_site or settings.is_production,
        samesite="none" if cross_site else "lax",
        domain=domain,
        path=REFRESH_COOKIE_PATH,
    )


def clear_refresh_cookie(response: Response) -> None:
    """Expire the refresh-token cookie (logout)."""
    domain = settings.COOKIE_DOMAIN or None
    cross_site = bool(domain)
    response.delete_cookie(
        key=settings.REFRESH_COOKIE_NAME,
        domain=domain,
        path=REFRESH_COOKIE_PATH,
        samesite="none" if cross_site else "lax",
        secure=cross_site or settings.is_production,
        httponly=True,
    )


# ---------------------------------------------------------------------------
# Child (KidSpace) and Circle-contact session cookies
# ---------------------------------------------------------------------------
#
# Kids and Circle contacts have a single short-lived session token (no
# refresh token). It used to be handed to JS and kept in localStorage, where
# any XSS could read it. It now lives only in an HttpOnly cookie:
#
# - Path=/api/v1 — child/contact routes are spread over /my-circle, /kidcoms,
#   /kidspace, /circle-calls, /circle-messages, /chores, ... so the cookie is
#   scoped to the whole API (not the site root, so it never rides along on
#   non-API requests).
# - Host-only (no Domain) and SameSite=Lax: www and api are the same site, so
#   the frontend's credentialed fetches carry it, while cross-site requests
#   (CSRF) do not. Secure in production.
# - Max-Age matches the token lifetime, so the cookie disappears with it.
#
# Authorization: Bearer still works (tests, scripts); see the getters in
# app/core/security.py.

PARTICIPANT_COOKIE_PATH = f"/api/{settings.API_VERSION}"
CHILD_COOKIE_NAME = "cg_child"
CIRCLE_COOKIE_NAME = "cg_circle"


def _set_participant_cookie(response: Response, name: str, token: str, max_age: int) -> None:
    response.set_cookie(
        key=name,
        value=token,
        max_age=max_age,
        httponly=True,
        secure=settings.is_production,
        samesite="lax",
        path=PARTICIPANT_COOKIE_PATH,
    )


def _clear_participant_cookie(response: Response, name: str) -> None:
    response.delete_cookie(
        key=name,
        path=PARTICIPANT_COOKIE_PATH,
        samesite="lax",
        secure=settings.is_production,
        httponly=True,
    )


def set_child_cookie(response: Response, token: str, max_age: int) -> None:
    """Attach the HttpOnly child (KidSpace) session cookie."""
    _set_participant_cookie(response, CHILD_COOKIE_NAME, token, max_age)


def clear_child_cookie(response: Response) -> None:
    """Expire the child session cookie (child sign-out)."""
    _clear_participant_cookie(response, CHILD_COOKIE_NAME)


def set_circle_cookie(response: Response, token: str, max_age: int) -> None:
    """Attach the HttpOnly Circle-contact session cookie."""
    _set_participant_cookie(response, CIRCLE_COOKIE_NAME, token, max_age)


def clear_circle_cookie(response: Response) -> None:
    """Expire the Circle-contact session cookie (contact sign-out)."""
    _clear_participant_cookie(response, CIRCLE_COOKIE_NAME)
