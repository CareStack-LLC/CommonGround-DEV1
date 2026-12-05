"""Rolling 5-minute error rate used by the admin status bar."""
from app.core import request_stats


def test_error_rate_counts_only_5xx(monkeypatch):
    request_stats._events.clear()
    now = [1000.0]
    monkeypatch.setattr(request_stats.time, "monotonic", lambda: now[0])
    for code in (200, 200, 404, 500, 503):
        request_stats.record(code)
    snap = request_stats.snapshot()
    assert snap == {"requests_5m": 5, "errors_5m": 2, "error_rate_5m_pct": 40.0}


def test_old_requests_drop_out_of_window(monkeypatch):
    request_stats._events.clear()
    now = [1000.0]
    monkeypatch.setattr(request_stats.time, "monotonic", lambda: now[0])
    request_stats.record(500)
    now[0] += request_stats.WINDOW_SECONDS + 1
    request_stats.record(200)
    assert request_stats.snapshot() == {"requests_5m": 1, "errors_5m": 0, "error_rate_5m_pct": 0.0}
