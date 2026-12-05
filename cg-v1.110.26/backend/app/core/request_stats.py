"""Rolling 5-minute request/error counts for the admin status bar.

Kept in process memory: each uvicorn worker sees its share of traffic, so the
error *rate* is a fair sample even though the request count is per worker.
No Redis on purpose (the Upstash command cap is shared with security controls).
"""
import threading
import time
from collections import deque
from typing import Deque, Dict, Tuple

WINDOW_SECONDS = 300
_MAX_EVENTS = 50_000

_events: Deque[Tuple[float, bool]] = deque(maxlen=_MAX_EVENTS)
_lock = threading.Lock()


def record(status_code: int) -> None:
    with _lock:
        _events.append((time.monotonic(), status_code >= 500))


def snapshot() -> Dict[str, float]:
    cutoff = time.monotonic() - WINDOW_SECONDS
    with _lock:
        while _events and _events[0][0] < cutoff:
            _events.popleft()
        total = len(_events)
        errors = sum(1 for _, is_error in _events if is_error)
    return {
        "requests_5m": total,
        "errors_5m": errors,
        "error_rate_5m_pct": round(errors * 100.0 / total, 2) if total else 0.0,
    }
