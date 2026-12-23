"""A ceiling on how long the cloud may run in a day (CLOUD_DAILY_MINUTES; 0, the default,
is no ceiling).

The cloud bills by the second a machine works, and nothing stopped a bad day: a song that
fails and is retried by a script, a room of people making loops, a bug that sends the same
job again. With a ceiling set, the server adds up how long the cloud machines worked in
the last 24 hours (the ``cloud`` events of the activity log, which ``modal_jobs`` writes
when a job ends) and, once that reaches the limit, sends no new job: ``modal_jobs`` raises
``CloudCeilingReached``, a ``RemoteUnavailable``, so every caller does what it does when
the cloud is away. Stems are made with Fast on this server, a video renders on this
server, and what has no local path (a song loop, a vocal split) is refused with the
reason. Warm-ups are not sent either. The owner gets one alert a day while it lasts.

It counts time, not money: a minute of a render's CPUs costs less than a minute of a song
loop's GPU. It counts jobs that have ended, and a job that has started is never cut off,
so a day can end a job's length over the limit. The window moves: the cloud is used again
as soon as the last 24 hours hold less than the limit (``clears_at``).

The runs of the last day are read from the log once and then kept in memory (a single
server process writes them), so asking costs nothing while a song is made.
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Any

from backend import server_settings
from backend.services import activity_log, alerts

logger = logging.getLogger("karaoke_backend")

WINDOW_SEC = 24 * 3600.0
ALERT_EVERY_SEC = 24 * 3600.0
SETTING = "CLOUD_DAILY_MINUTES"

_lock = threading.Lock()
# The cloud runs of the last day, by data folder (tests give every case one of its own):
# when each ended and how many seconds it took
_runs: dict[str, list[tuple[float, float]]] = {}


def limit_minutes() -> int:
    """CLOUD_DAILY_MINUTES: the most minutes the cloud may run in 24 hours; 0 (also when
    unset or unreadable) is no ceiling."""
    try:
        return max(0, int((server_settings.env(SETTING) or "").strip()))
    except ValueError:
        return 0


def _folder() -> str:
    from backend import config

    return str(Path(config.DATA_DIR))


def _recent(now: float) -> list[tuple[float, float]]:
    """The runs of the last day, oldest first. Call with the lock held."""
    folder = _folder()
    runs = _runs.get(folder)
    if runs is None:
        runs = [
            (float(event["t"]), float(event["sec"]))
            for event in activity_log.events(("cloud",))
            if isinstance(event.get("sec"), int | float) and not isinstance(event["sec"], bool)
        ]
    runs = [run for run in runs if run[0] > now - WINDOW_SEC]
    _runs[folder] = runs
    return runs


def ran(seconds: float, now: float | None = None) -> None:
    """A cloud machine worked this long on a job that has just ended (``server_stats``
    calls this beside its line in the activity log). Never raises."""
    try:
        now = time.time() if now is None else now
        with _lock:
            runs = _runs.get(_folder())
            if runs is not None:  # else the log, which holds it, is read when first asked
                runs.append((now, max(0.0, float(seconds))))
    except Exception:  # pragma: no cover - counting must not fail the job it counts
        logger.debug("Could not count a cloud run", exc_info=True)


def state(now: float | None = None) -> dict[str, Any]:
    """``minutes`` (the limit, 0 for none), ``used_seconds`` (what the cloud ran in the
    last 24 hours), ``reached`` and, when it is, ``clears_at``: when enough of those runs
    are a day old for the cloud to be used again (seconds since 1970)."""
    now = time.time() if now is None else now
    limit = limit_minutes()
    with _lock:
        runs = list(_recent(now))
    used = sum(seconds for _, seconds in runs)
    reached = limit > 0 and used >= limit * 60
    clears_at = None
    if reached:
        left = used
        for ended, seconds in runs:
            left -= seconds
            if left < limit * 60:
                clears_at = int(ended + WINDOW_SEC) + 1
                break
    return {
        "minutes": limit,
        "used_seconds": round(used),
        "reached": reached,
        "clears_at": clears_at,
    }


def reason(now: float | None = None) -> str | None:
    """Why no cloud job may be sent now, or None when one may. Tells the owner once a day
    while the ceiling is reached. Never raises."""
    try:
        if limit_minutes() <= 0:
            return None
        told = state(now)
        if not told["reached"]:
            return None
        used = int(told["used_seconds"] // 60)
        alerts.send(
            f"The cloud has run {used} minutes in the last 24 hours, the limit this server "
            f"is set to ({SETTING}={told['minutes']}). Until that is under the limit again, "
            "stems are made with Fast on the server, videos render on the server, and song "
            "loops and vocal splits are refused.",
            key="cloud-ceiling",
            every_sec=ALERT_EVERY_SEC,
        )
        return (
            f"the cloud has run its limit for a day: {used} of {told['minutes']} minutes "
            f"in the last 24 hours ({SETTING})"
        )
    except Exception:  # pragma: no cover - a ceiling that cannot be read is no ceiling
        logger.warning("Could not read the cloud's daily ceiling", exc_info=True)
        return None


def forget() -> None:
    """Forgets the runs kept in memory (between tests)."""
    with _lock:
        _runs.clear()
