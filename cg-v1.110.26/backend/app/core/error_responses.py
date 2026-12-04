"""Unified error envelope so no error is a mystery.

Every error response carries a stable ``reference`` (the per-request ID that is
also on the ``X-Request-ID`` response header, tagged on the Sentry event, and
printed in the canonical request log line). That single id is the thread that
ties together:

  - what the END USER sees  → a plain-language message + "reference: <id>"
  - what the SYSTEM records  → full stack trace + request context in Sentry/logs

so support can paste the reference into Sentry and see exactly what happened,
without ever exposing internals to the client.

Envelope shape (``detail`` stays a plain string for backward compat with the
existing frontend, which reads ``errorData.detail``):

    {
      "detail": "<user-safe message>",
      "error": {
        "reference": "<request_id>",
        "type": "<machine category, e.g. validation_error>",
        "status": <int>,
        "fields": [ {"field": "email", "message": "field required"} ],  # validation only
        "debug": { ... }        # non-production only: exception type/message/trace
      }
    }
"""
from __future__ import annotations

import re
from typing import Any, Optional

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.config import settings


def get_request_reference(request: Request) -> str:
    """Return the request's reference id (set by RequestIDMiddleware).

    Falls back to ``unknown`` if the middleware hasn't run yet (should not
    happen for normal request flow, but keeps error handling total).
    """
    return getattr(request.state, "request_id", None) or "unknown"


def cors_headers_for(request: Request) -> dict[str, str]:
    """Build CORS headers for an error response.

    Uncaught exceptions bypass the CORS middleware, so error responses must set
    these themselves or the browser hides the real status behind a CORS error
    (another way errors become mysterious).
    """
    origin = request.headers.get("origin", "")
    if not origin:
        return {}

    allowed = origin in settings.allowed_origins_list
    if not allowed and settings.CORS_ORIGIN_REGEX:
        try:
            allowed = bool(re.match(settings.CORS_ORIGIN_REGEX, origin))
        except re.error:
            allowed = False
    if not allowed:
        return {}

    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS, PATCH",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, X-Request-ID, sentry-trace, baggage",
    }


def build_error_response(
    request: Request,
    *,
    status_code: int,
    message: str,
    error_type: str,
    fields: Optional[list[dict[str, Any]]] = None,
    debug: Optional[dict[str, Any]] = None,
    extra_headers: Optional[dict[str, str]] = None,
    code: Optional[str] = None,
    extra: Optional[dict[str, Any]] = None,
) -> JSONResponse:
    """Assemble a consistent JSON error response with a reference id.

    Args:
        message: user-safe, plain-language description of what went wrong.
        error_type: stable machine category (``validation_error``,
            ``not_found``, ``internal_error``, ...). Lets the frontend branch
            without string-matching prose.
        fields: per-field validation problems (validation errors only).
        debug: extra diagnostic detail — only attached OUTSIDE production so we
            never leak internals to end users.
        code: stable machine code for this specific refusal (e.g. ``time_up``),
            sent as a top-level ``code`` key. Omitted when None.
        extra: other author-written keys from a dict ``detail`` (e.g.
            ``upgrade_url``), merged at the top level. Never overrides
            ``detail``, ``error`` or ``code``.
    """
    reference = get_request_reference(request)

    error_obj: dict[str, Any] = {
        "reference": reference,
        "type": error_type,
        "status": status_code,
    }
    if fields:
        error_obj["fields"] = fields
    if debug and not settings.is_production:
        error_obj["debug"] = debug

    headers = {"X-Request-ID": reference}
    headers.update(cors_headers_for(request))
    if extra_headers:
        headers.update(extra_headers)

    content: dict[str, Any] = {}
    if extra:
        content.update({k: v for k, v in extra.items() if k not in _RESERVED_KEYS})
    content["detail"] = message
    content["error"] = error_obj
    if code:
        content["code"] = code

    return JSONResponse(
        status_code=status_code,
        content=content,
        headers=headers,
    )


_RESERVED_KEYS = {"detail", "error", "code", "message"}
_FALLBACK_MESSAGE = "Request could not be completed."


def split_http_detail(detail: Any) -> tuple[Optional[str], str, Optional[dict[str, Any]]]:
    """Turn an ``HTTPException.detail`` into ``(code, message, extra)``.

    * A string detail is the message, as before (no code is added, so the
      response shape for string details is unchanged).
    * A dict detail keeps its machine code: ``detail["code"]`` (or the older
      ``detail["error"]``) becomes the top-level ``code``; ``detail["message"]``
      (falling back to the code) becomes ``detail``; any other keys are passed
      through. Before this, dict details were replaced by a generic message and
      codes such as KidSpace's ``time_up`` never reached the client.
    * Anything else gets the generic message.
    """
    if isinstance(detail, str):
        return None, detail, None
    if isinstance(detail, dict):
        raw_code = detail.get("code") or detail.get("error")
        code = str(raw_code) if isinstance(raw_code, (str, int)) and raw_code != "" else None
        message = detail.get("message") or detail.get("detail")
        if not isinstance(message, str) or not message:
            message = code or _FALLBACK_MESSAGE
        extra = {k: v for k, v in detail.items() if k not in _RESERVED_KEYS}
        return code, message, extra or None
    return None, _FALLBACK_MESSAGE, None
