"""bug_hunt_service must not call the synchronous Stripe SDK on the event loop.

Every ``stripe.<Resource>.<method>(...)`` inside an ``async def`` blocks the
whole loop for a network round trip; it has to go through ``_stripe_call``
(asyncio.to_thread). This walks the module's AST so a new direct call fails.
"""

import ast
import asyncio
import pathlib
import threading

import tests.security._fixtures  # noqa: F401

SERVICE = pathlib.Path(__file__).resolve().parents[2] / "app" / "services" / "bug_hunt_service.py"


def _root_name(node):
    while isinstance(node, ast.Attribute):
        node = node.value
    return node.id if isinstance(node, ast.Name) else None


def _direct_stripe_calls_in_async(tree):
    bad = []
    for fn in ast.walk(tree):
        if not isinstance(fn, ast.AsyncFunctionDef):
            continue
        for node in ast.walk(fn):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Attribute)
                and isinstance(node.func.value, ast.Attribute)  # stripe.X.method(...)
                and _root_name(node.func) == "stripe"
            ):
                bad.append(f"{fn.name}:{node.lineno}")
    return bad


def test_no_direct_stripe_sdk_calls_in_async_code():
    tree = ast.parse(SERVICE.read_text())
    assert _direct_stripe_calls_in_async(tree) == []
    assert "_stripe_call(" in SERVICE.read_text()


def test_the_check_catches_a_direct_call():
    sample = ast.parse("async def f():\n    import stripe\n    stripe.Customer.create(email='x')\n")
    assert _direct_stripe_calls_in_async(sample) == ["f:3"]


def test_stripe_call_runs_off_the_event_loop_thread():
    from app.services.stripe_service import _stripe_call

    async def run():
        loop_thread = threading.get_ident()
        worker = await _stripe_call(threading.get_ident)
        return loop_thread, worker

    loop_thread, worker = asyncio.run(run())
    assert loop_thread != worker
