"""What the server looks at by itself, so the owner hears of it before a friend does.

A thread started with the server (``start``) runs ``run_checks`` every CHECK_EVERY_SEC.
Each check reads something cheap and sends the owner a line through ``services/alerts``
when it finds trouble; none of them changes anything, and none can stop the others or the
server: a check that raises is logged and tried again on the next round.

- ``check_disk``: the data folder's disk has less than DISK_WARN_FREE_MB free. New songs
  are still taken (they stop below DISK_MIN_FREE_MB, which ``project_store.ensure_free_space``
  alerts about when somebody is refused), so this is the alert with time to act on it.
- ``check_updater``: ``scripts/update_when_idle.sh`` has not reported for three hours
  (``<data dir>/.update_report``, written by every run). The script cannot say that it no
  longer runs, so the server does. The script in turn alerts when the server stops writing
  its job report.
- ``check_daily_check``: the daily check of YouTube and the lyric lookup has not run for
  two days though the updater runs.
- ``check_library``: neither projects.json nor its backup could be read
  (``project_store.library_unread``). The load says so at once; this says it again once a
  day while it lasts.
"""

import json
import logging
import os
import shutil
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from backend import config
from backend.services import alerts, cloud_app

logger = logging.getLogger("karaoke_backend")

CHECK_EVERY_SEC = 600.0
# One line a day while the disk stays low
DISK_LOW_ALERT_EVERY_SEC = 24 * 3600.0
# The updater's timer runs every half hour and a run can wait an hour and a half for CI and
# for running jobs, so three hours without a report is a timer that stopped
UPDATER_REPORT_NAME = ".update_report"
UPDATER_QUIET_SEC = 3 * 3600.0
# The daily check runs once a day; two days without one is a check that does not run
DAILY_CHECK_QUIET_SEC = 2 * 86400.0
QUIET_ALERT_EVERY_SEC = 24 * 3600.0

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


def _moment(value: Any) -> int | None:
    if not isinstance(value, int | float) or isinstance(value, bool) or value <= 0:
        return None
    return int(value)


def updater_quiet_sec() -> float:
    """UPDATER_QUIET_SEC (default three hours): how long the updater may go without
    reporting before the owner is told. 0 never tells. Read on each call."""
    try:
        return max(0.0, float(os.getenv("UPDATER_QUIET_SEC", "").strip() or UPDATER_QUIET_SEC))
    except ValueError:
        return UPDATER_QUIET_SEC


def updater(now: float | None = None) -> dict[str, Any]:
    """The updater's last report (``scripts/update_when_idle.sh`` writes one per run to
    ``<data dir>/.update_report``): ``at`` (seconds since 1970, None when none was ever
    written), ``status`` (its exit code, None while it runs), ``note`` (its last line) and
    ``quiet`` (no report for longer than ``updater_quiet_sec``)."""
    now = time.time() if now is None else now
    path = Path(config.DATA_DIR) / UPDATER_REPORT_NAME
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError:
        return {"at": None, "status": None, "note": "", "quiet": False}
    try:
        report = json.loads(raw)
    except ValueError:
        report = None
    if not isinstance(report, dict):
        report = {}
    at = _moment(report.get("at"))
    if at is None:
        # A report that cannot be read still says when it was written
        try:
            at = int(path.stat().st_mtime)
        except OSError:
            return {"at": None, "status": None, "note": "", "quiet": False}
    status = report.get("status")
    limit = updater_quiet_sec()
    return {
        "at": at,
        "status": status if isinstance(status, int) and not isinstance(status, bool) else None,
        "note": str(report.get("note") or "")[:300],
        "quiet": limit > 0 and now - at > limit,
    }


def check_updater(now: float | None = None) -> bool:
    """Alerts when the updater has stopped reporting: its timer was stopped, or the script
    dies before it gets anywhere. Returns whether it has. A server that never had a report
    (no updater here) is left alone."""
    now = time.time() if now is None else now
    report = updater(now)
    if not report["quiet"]:
        return False
    hours = max(1, round((now - report["at"]) / 3600))
    alerts.send(
        f"The updater last ran {hours} hours ago. Its timer may have stopped: until it runs, "
        "no update arrives, yt-dlp is not refreshed and the daily check does not run.",
        key="updater-quiet",
        every_sec=QUIET_ALERT_EVERY_SEC,
    )
    return True


def daily_check(now: float | None = None) -> dict[str, Any]:
    """The last daily check of YouTube and the lyric lookup (``tools/canary``), as the
    updater ran it: ``at`` (seconds since 1970, None when it never ran), ``ok``, for one
    that failed ``failed`` (each failed step and why), and ``quiet`` (none for longer than
    DAILY_CHECK_QUIET_SEC, unless UPDATE_SELF_HEAL=0 turned the check off)."""
    from backend.tools import canary

    now = time.time() if now is None else now
    status = canary.read_status()
    at = _moment(status.get("checked_at"))
    if at is None:
        return {"at": None, "ok": None, "failed": "", "quiet": False}
    ok = status.get("ok") is True
    steps = status.get("steps")
    failed = ""
    if not ok and isinstance(steps, list):
        failed = "; ".join(
            f"{step.get('name')}: {step.get('detail')}"
            for step in steps
            if isinstance(step, dict) and not step.get("ok")
        )
    wanted = os.getenv("UPDATE_SELF_HEAL", "1").strip() != "0"
    return {
        "at": at,
        "ok": ok,
        "failed": failed,
        "quiet": wanted and now - at > DAILY_CHECK_QUIET_SEC,
    }


def check_daily_check(now: float | None = None) -> bool:
    """Alerts when the daily check has not run for two days while the updater still runs
    (a quiet updater is said by ``check_updater``, and the check waits on it). Returns
    whether it has not."""
    now = time.time() if now is None else now
    check = daily_check(now)
    if not check["quiet"] or updater(now)["quiet"]:
        return False
    days = max(2, round((now - check["at"]) / 86400))
    alerts.send(
        f"The daily check of YouTube and the lyric lookup last ran {days} days ago, though "
        "the updater still runs. Its log says why (journalctl, or wherever the updater's "
        "output goes).",
        key="daily-check-quiet",
        every_sec=QUIET_ALERT_EVERY_SEC,
    )
    return True


def check_cloud_app() -> bool:
    """Tells the owner, once for each version this server expects, that the cloud app on
    Modal is older than the server's code: it is deployed by hand, and until it is deployed
    again cloud jobs run the older workers. Returns whether it is older."""
    state = cloud_app.state()
    if state["state"] != "older":
        return False
    expected = state["expected"]
    if cloud_app.told() == expected:
        return True
    deployed = (
        f"is version {state['deployed']}"
        if state["deployed"]
        else "was deployed before it had a version"
    )
    sent = alerts.send(
        f"The cloud app on Modal {deployed} and this server expects version {expected}. "
        "Deploy it again from the repository: modal deploy gpu/modal_app.py. Until then "
        "cloud jobs run the older workers, and some may fail or run on this server instead.",
        key=f"cloud-app-older-{expected}",
        every_sec=QUIET_ALERT_EVERY_SEC,
    )
    if sent:
        cloud_app.mark_told(expected)
    return True


def summary() -> dict[str, Any]:
    """What the Server stats page says of the watch itself: whether ``alerts`` are ``on``
    and where they go (``to``, a host or "Telegram", never the address), the last
    ``daily_check`` and the ``updater``'s last report."""
    return {
        "alerts": {"on": alerts.configured(), "to": alerts.destination()},
        "daily_check": daily_check(),
        "updater": updater(),
    }


def send_test() -> bool:
    """Sends the owner a line that says it is a test, and waits for the address's answer.
    Returns whether the address took it."""
    return alerts.send("This is a test from the Server stats page. Alerts reach you.", wait=True)


def sweep_bin() -> int:
    """Removes the deleted songs that have been in the bin longer than BIN_KEEP_DAYS.
    Returns how many went. Not an alert: the bin is the owner's, and it empties itself."""
    from backend.services import song_bin

    return song_bin.sweep()


CHECKS: tuple[Callable[[], object], ...] = (
    check_disk,
    check_library,
    check_updater,
    check_daily_check,
    check_cloud_app,
    sweep_bin,
)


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


def start() -> None:
    """Starts the thread that runs the checks, now and every CHECK_EVERY_SEC (once per
    process)."""
    global _thread
    with _thread_lock:
        if _thread is not None and _thread.is_alive():
            return
        _thread = threading.Thread(target=_keep_checking, name="owner-watch", daemon=True)
        _thread.start()
