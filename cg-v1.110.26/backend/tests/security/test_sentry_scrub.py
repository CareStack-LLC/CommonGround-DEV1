"""Sentry privacy scrub (COPPA): no user, IP, credentials or query strings
leave the server, child-facing paths lose breadcrumbs, and Sentry Logs carry
WARNING+ only. See docs/legal/TRACKING_INVENTORY.md."""

from tests.security import _fixtures  # noqa: F401  (sets test env vars)
from app.main import (
    _sentry_before_send,
    _sentry_before_send_log,
    _sentry_before_send_transaction,
)


def _event(url: str) -> dict:
    return {
        "user": {"id": "child-1", "email": "a@b.c", "ip_address": "203.0.113.9"},
        "request": {
            "url": f"{url}?token=secret&child_id=c1",
            "query_string": "token=secret&child_id=c1",
            "method": "GET",
            "cookies": {"cg_refresh": "x"},
            "data": {"message": "hi"},
            "env": {"REMOTE_ADDR": "203.0.113.9", "SERVER_NAME": "api"},
            "headers": {
                "User-Agent": "UA",
                "Authorization": "Bearer x",
                "X-Forwarded-For": "203.0.113.9",
                "X-Real-IP": "203.0.113.9",
                "Referer": "https://www.x.com/my-circle/child?c=1",
            },
        },
        "breadcrumbs": {
            "values": [
                {"category": "app.kidcoms", "message": "Child Mia joined session s1"},
                {"category": "httplib", "data": {"url": "https://daily.co/x?k=1", "http.query": "k=1"}},
                {"category": "query", "data": {"db.system": "postgresql"}},
            ]
        },
        "contexts": {"request": {"path": "/x", "query": "child_id=c1", "method": "GET"}},
    }


def test_before_send_strips_user_ip_and_query():
    e = _sentry_before_send(_event("https://api.x.com/api/v1/family-files/1"), {})
    assert e["user"] == {"ip_address": None}
    req = e["request"]
    assert req["url"] == "https://api.x.com/api/v1/family-files/1"
    assert "query_string" not in req
    assert "cookies" not in req and "data" not in req
    assert "REMOTE_ADDR" not in req["env"]
    assert set(req["headers"]) == {"User-Agent"}
    assert "query" not in e["contexts"]["request"]
    # Non-child path keeps breadcrumbs, minus query strings.
    crumbs = e["breadcrumbs"]["values"]
    assert len(crumbs) == 3
    assert crumbs[1]["data"] == {"url": "https://daily.co/x"}
    assert e["tags"]["platform"] == "commonground"


def test_child_facing_path_drops_text_and_url_breadcrumbs():
    e = _sentry_before_send(_event("https://api.x.com/api/v1/kidcoms/sessions/s1"), {})
    assert [c["category"] for c in e["breadcrumbs"]["values"]] == ["query"]
    assert e["tags"]["child_facing"] == "true"
    assert e["user"] == {"ip_address": None}


def test_child_facing_detected_from_capture_context():
    ev = _event("")
    ev.pop("request")
    ev["contexts"]["request"]["path"] = "/api/v1/my-circle/child/messages"
    e = _sentry_before_send(ev, {})
    assert [c["category"] for c in e["breadcrumbs"]["values"]] == ["query"]


def test_prefix_lookalike_is_not_child_facing():
    e = _sentry_before_send(_event("https://api.x.com/api/v1/circleback"), {})
    assert len(e["breadcrumbs"]["values"]) == 3


def test_transactions_are_scrubbed_too():
    ev = _event("https://api.x.com/api/v1/children/c1")
    ev["transaction"] = "/api/v1/children/{child_id}"
    ev["spans"] = [
        {"description": "GET https://api.daily.co/v1/rooms?name=kid", "data": {"url": "https://api.daily.co/v1/rooms?name=kid", "http.query": "name=kid"}}
    ]
    e = _sentry_before_send_transaction(ev, {})
    assert e["user"] == {"ip_address": None}
    assert "query_string" not in e["request"]
    assert e["spans"][0]["description"] == "GET https://api.daily.co/v1/rooms"
    assert e["spans"][0]["data"] == {"url": "https://api.daily.co/v1/rooms"}


def test_health_transactions_still_dropped():
    assert _sentry_before_send_transaction({"transaction": "/health"}, {}) is None


def test_logs_below_warning_are_dropped():
    assert _sentry_before_send_log({"severity_number": 9, "severity_text": "info"}, {}) is None
    assert _sentry_before_send_log({"severity_number": 5, "severity_text": "debug"}, {}) is None
    warn = {"severity_number": 13, "severity_text": "warn"}
    assert _sentry_before_send_log(warn, {}) is warn
    err = {"severity_number": 17, "severity_text": "error"}
    assert _sentry_before_send_log(err, {}) is err
