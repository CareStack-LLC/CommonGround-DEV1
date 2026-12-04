"""Video-frame analysis is gone: no endpoint accepts a child's camera frames."""

import importlib

import tests.security._fixtures  # noqa: F401 - test env vars
from fastapi import FastAPI
from fastapi.testclient import TestClient


def _app() -> FastAPI:
    from app.api.v1.endpoints import circle_calls, parent_calls

    app = FastAPI()
    app.include_router(circle_calls.router, prefix="/api/v1/circle-calls")
    app.include_router(parent_calls.router, prefix="/api/v1/parent-calls")
    return app


def test_video_frame_endpoints_return_404():
    client = TestClient(_app())
    body = {"frame_b64": "AAAA", "participant_id": "p"}
    for prefix in ("circle-calls", "parent-calls"):
        r = client.post(f"/api/v1/{prefix}/abc/video-frame", json=body)
        assert r.status_code == 404, (prefix, r.status_code)


def test_no_registered_route_mentions_video_frame():
    from app.api.v1.router import api_router

    assert not [r.path for r in api_router.routes if "video-frame" in getattr(r, "path", "")]


def test_vision_monitor_module_is_gone():
    try:
        importlib.import_module("app.services.aria_vision_monitor")
    except ModuleNotFoundError:
        return
    raise AssertionError("aria_vision_monitor should be removed")
