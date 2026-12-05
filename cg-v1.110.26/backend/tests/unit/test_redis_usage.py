"""Redis command budget: scheduler leadership and idle-job skips."""
import pytest

from app.services import scheduler


def test_only_one_process_per_host_wins_scheduler_leadership(tmp_path, monkeypatch):
    lock = tmp_path / "sched.lock"
    monkeypatch.setattr(scheduler.settings, "SCHEDULER_LOCK_FILE", str(lock))
    monkeypatch.setattr(scheduler, "_leader_lock_file", None)
    assert scheduler._acquire_host_leadership() is True
    first = scheduler._leader_lock_file
    # A second process trying the same lock file must lose. flock locks are
    # per open file description, so a fresh open() in this process models it.
    monkeypatch.setattr(scheduler, "_leader_lock_file", None)
    assert scheduler._acquire_host_leadership() is False
    first.close()  # leader exits -> lock released
    assert scheduler._acquire_host_leadership() is True


@pytest.mark.asyncio
async def test_watchdog_skips_redis_when_no_live_calls(monkeypatch):
    used = []

    async def no_calls():
        return False

    class _Lock:
        async def __aenter__(self):
            used.append("lock")
            return True

        async def __aexit__(self, *a):
            return False

    monkeypatch.setattr(scheduler, "_any_live_monitored_call", no_calls)
    monkeypatch.setattr(scheduler, "redis_lock", lambda *a, **k: _Lock())
    await scheduler._run_supervision_watchdog()
    assert used == []


@pytest.mark.asyncio
async def test_goodnight_sweep_skips_redis_when_no_open_calls(monkeypatch):
    used = []

    async def none_open():
        return False

    monkeypatch.setattr(scheduler, "_any_open_goodnight_call", none_open)
    monkeypatch.setattr(scheduler, "redis_lock", lambda *a, **k: used.append("lock"))
    await scheduler._run_goodnight_sweep()
    assert used == []
