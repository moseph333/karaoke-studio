"""What the server looks at by itself, so the owner hears of it before a friend does.

A thread started with the server (``start``) runs ``run_checks`` every CHECK_EVERY_SEC.
Each check reads something cheap and sends the owner a line through ``services/alerts``
when it finds trouble; none of them changes anything, and none can stop the others or the
server: a check that raises is logged and tried again on the next round.

- ``check_disk``: the data folder's disk has less than DISK_WARN_FREE_MB free. New songs
  are still taken (they stop below DISK_MIN_FREE_MB, which ``project_store.ensure_free_space``
  alerts about when somebody is refused), so this is the alert with time to act on it.
- ``check_library``: neither projects.json nor its backup could be read
  (``project_store.library_unread``). The load says so at once; this says it again once a
  day while it lasts.
"""

import logging
import shutil
import threading
import time
from collections.abc import Callable
from typing import Any

from backend import config
from backend.services import alerts

logger = logging.getLogger("karaoke_backend")

CHECK_EVERY_SEC = 600.0
# One line a day while the disk stays low
DISK_LOW_ALERT_EVERY_SEC = 24 * 3600.0

_thread: threading.Thread | None = None
_thread_lock = threading.Lock()


def _gb(megabytes: float) -> str:
    return f"{megabytes / 1024:.1f} GB"


def check_disk() -> bool:
    """Alerts when the data folder's disk is low. Returns whether it is."""
    warn_mb = config.DISK_WARN_FREE_MB
    if warn_mb <= 0:
        return False
    try:
        free_mb = shutil.disk_usage(config.DATA_DIR).free // (1024 * 1024)
    except OSError as e:
        logger.warning(f"Could not read the free disk space of {config.DATA_DIR}: {e}")
        return False
    if free_mb >= warn_mb:
        return False
    min_mb = config.DISK_MIN_FREE_MB
    stops = (
        f" New songs, uploads and videos stop below {_gb(min_mb)}."
        if min_mb > 0 and free_mb >= min_mb
        else ""
    )
    alerts.send(
        f"The disk is getting low: {_gb(free_mb)} free.{stops}",
        key="disk-low",
        every_sec=DISK_LOW_ALERT_EVERY_SEC,
    )
    return True


def check_library() -> bool:
    """Alerts while the library on disk cannot be read. Returns whether it cannot."""
    from backend import project_store

    return project_store.tell_owner_library_unread()


CHECKS: tuple[Callable[[], object], ...] = (check_disk, check_library)


def run_checks() -> None:
    """Runs every check once. Never raises."""
    for check in CHECKS:
        try:
            check()
        except Exception:
            logger.exception(f"The check {check.__name__} could not run")


def _keep_checking() -> None:
    while True:
        run_checks()
        time.sleep(CHECK_EVERY_SEC)


def daily_check() -> dict[str, Any]:
    """The last daily check of YouTube and the lyric lookup (``tools/canary``), as the
    updater ran it: ``at`` (seconds since 1970, None when it never ran), ``ok`` and, for one
    that failed, ``failed`` (each failed step and why)."""
    from backend.tools import canary

    status = canary.read_status()
    at = status.get("checked_at")
    if not isinstance(at, int | float) or isinstance(at, bool) or at <= 0:
        return {"at": None, "ok": None, "failed": ""}
    ok = status.get("ok") is True
    steps = status.get("steps")
    failed = ""
    if not ok and isinstance(steps, list):
        failed = "; ".join(
            f"{step.get('name')}: {step.get('detail')}"
            for step in steps
            if isinstance(step, dict) and not step.get("ok")
        )
    return {"at": int(at), "ok": ok, "failed": failed}


def summary() -> dict[str, Any]:
    """What the Server stats page says of the watch itself: whether ``alerts`` are ``on``
    and where they go (``to``, a host or "Telegram", never the address), and the last
    ``daily_check``."""
    return {
        "alerts": {"on": alerts.configured(), "to": alerts.destination()},
        "daily_check": daily_check(),
    }


def send_test() -> bool:
    """Sends the owner a line that says it is a test, and waits for the address's answer.
    Returns whether the address took it."""
    return alerts.send("This is a test from the Server stats page. Alerts reach you.", wait=True)


def start() -> None:
    """Starts the thread that runs the checks, now and every CHECK_EVERY_SEC (once per
    process)."""
    global _thread
    with _thread_lock:
        if _thread is not None and _thread.is_alive():
            return
        _thread = threading.Thread(target=_keep_checking, name="owner-watch", daemon=True)
        _thread.start()
