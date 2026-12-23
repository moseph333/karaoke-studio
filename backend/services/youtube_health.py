"""Whether YouTube still answers this server, for the owner's Server stats page.

Everything the studio takes from YouTube goes through yt-dlp, and YouTube changes under it
every few weeks: a copy of yt-dlp a few months old searches, and then stops downloading. A
song that fails says so to whoever asked for it, one song at a time, and that looks like one
bad link. Nothing told the owner that every download had been failing since Friday.

So the four things the studio asks of YouTube each say how they ended here (``worked``,
``failed``): a ``search``, a ``song`` downloaded, a karaoke ``video`` copied for a show, and
house ``music`` fetched. They are counted apart because they break apart: a search usually
still answers when downloads have stopped. A kind is ``failing`` once it has failed
FAILING_AFTER times in a row, for more than one song or search (one video that is private or
taken down fails every time it is tried, and says nothing about YouTube). A song that is
looked up on YouTube and has several uploads tried counts once, however many of them were
refused (``as_one``).

``summary`` also says which yt-dlp is installed and how old it is: its version is the day it
was released.

When a kind starts failing, and when it works again, the owner gets one line on their phone
if ``ALERT_WEBHOOK_URL`` is set (``services/alerts.py``), at most once an hour for each.
``failing`` goes into ``update_drain``'s job report, so ``scripts/update_when_idle.sh`` can
look for a newer yt-dlp at once instead of waiting for its daily check.

All of it is in memory and counts from when the server started. An update restarts the
server and brings a new yt-dlp with it (the image's last layer installs the newest one, see
the ``Dockerfile``), so what failed before it says little about now. Nothing here asks
YouTube anything: it only notes what the studio's own work ran into. ``worked`` and
``failed`` never raise.
"""

from __future__ import annotations

import contextlib
import datetime
import logging
import re
import threading
import time
from typing import Any

from backend.services import alerts

logger = logging.getLogger("karaoke_backend")

# What the studio asks of YouTube, in the order the page lists them
KINDS = ("search", "song", "video", "music")
# This many failures in a row, with nothing of the kind working in between, and for at least
# DIFFERENT_FOR_FAILING different songs or searches, and the kind is failing
FAILING_AFTER = 3
DIFFERENT_FOR_FAILING = 2
# A yt-dlp this many days old is called old: its releases come every few weeks
OLD_AFTER_DAYS = 60
ERROR_MAX = 300
# How many different songs or searches a run of failures remembers (it only needs to know
# there was more than one)
_TARGETS_KEPT = 8
# What an alert calls each kind
LABELS = {
    "search": "YouTube searches",
    "song": "Song downloads from YouTube",
    "video": "Karaoke video copies for shows",
    "music": "House music downloads",
}
# A kind that fails, works and fails again within this long sends one alert, not three
ALERT_EVERY_SEC = 3600

_ANSI = re.compile(r"\x1b\[[0-9;]*m")
_VERSION_DAY = re.compile(r"(\d{4})\.(\d{1,2})\.(\d{1,2})")

_lock = threading.Lock()
_kinds: dict[str, dict[str, Any]] = {}
# What this thread is counting as one (as_one)
_one = threading.local()


@contextlib.contextmanager
def as_one(kind: str, target: str):
    """Counts everything of ``kind`` this thread notes inside as one song, named ``target``:
    it worked if anything did, and failed once, with the last error, if nothing did. A song
    from a catalog has up to three uploads of it tried, and three uploads blocked where the
    server is said "YouTube has stopped answering" after one song."""
    held = {"kind": kind, "worked": False, "error": None}
    before = getattr(_one, "held", None)
    _one.held = held
    try:
        yield
    finally:
        _one.held = before
        if held["worked"]:
            worked(kind)
        elif held["error"] is not None:
            failed(kind, target, held["error"])


def _held(kind: str) -> dict[str, Any] | None:
    held = getattr(_one, "held", None)
    return held if held and held["kind"] == kind else None


def _fresh() -> dict[str, Any]:
    return {
        "worked": 0,
        "failed": 0,
        "last_worked": None,
        "last_failed": None,
        # The failures since the last one that worked
        "run": 0,
        "run_since": None,
        "run_targets": set(),
        "error": "",
    }


def _of(kind: str) -> dict[str, Any]:
    return _kinds.setdefault(kind, _fresh())


def worked(kind: str) -> None:
    """YouTube answered: a search listed videos, or a download left its file."""
    held = _held(kind)
    if held is not None:
        held["worked"] = True
        return
    try:
        with _lock:
            entry = _of(kind)
            was_failing = _is_failing(entry)
            entry["worked"] += 1
            entry["last_worked"] = int(time.time())
            entry["run"] = 0
            entry["run_since"] = None
            entry["run_targets"] = set()
            entry["error"] = ""
        if was_failing:
            logger.info(f"YouTube answers again ({kind})")
            alerts.send(
                f"{LABELS.get(kind, kind)} work again (yt-dlp {version() or 'unknown'}).",
                key=f"youtube-works-{kind}",
                every_sec=ALERT_EVERY_SEC,
            )
    except Exception:  # pragma: no cover - a note that fails must not fail the work
        logger.debug("Could not note that YouTube answered", exc_info=True)


def failed(kind: str, target: str, error: BaseException | str) -> None:
    """YouTube did not give what was asked for. ``target`` is what was asked (a video id, a
    search's words): a run of failures counts only once it is about more than one. Do not
    call it for what the studio itself refused (a live stream, a recording too long, a
    cancelled download)."""
    held = _held(kind)
    if held is not None:
        held["error"] = error
        return
    try:
        text = _ANSI.sub("", str(error)).strip()
        text = text.removeprefix("ERROR:").strip()
        if len(text) > ERROR_MAX:
            text = text[: ERROR_MAX - 1].rstrip() + "…"
        now = int(time.time())
        with _lock:
            entry = _of(kind)
            was_failing = _is_failing(entry)
            entry["failed"] += 1
            entry["last_failed"] = now
            entry["run"] += 1
            entry["run_since"] = entry["run_since"] or now
            if len(entry["run_targets"]) < _TARGETS_KEPT:
                entry["run_targets"].add(str(target))
            entry["error"] = text
            is_failing = _is_failing(entry)
        if is_failing and not was_failing:
            logger.warning(
                f"YouTube has stopped answering this server ({kind}): {entry['run']} failures "
                f"in a row with yt-dlp {version()}. The last one: {text}"
            )
            alerts.send(
                f"{LABELS.get(kind, kind)} have failed {entry['run']} times in a row for "
                f"different songs (yt-dlp {version() or 'unknown'}). The last error: {text}",
                key=f"youtube-failing-{kind}",
                every_sec=ALERT_EVERY_SEC,
            )
    except Exception:  # pragma: no cover - a note that fails must not fail the work
        logger.debug("Could not note that YouTube failed", exc_info=True)


def _is_failing(entry: dict[str, Any]) -> bool:
    return entry["run"] >= FAILING_AFTER and len(entry["run_targets"]) >= DIFFERENT_FOR_FAILING


def failing() -> bool:
    """Whether any kind is failing now (a run of FAILING_AFTER failures for more than one
    song or search, with nothing of the kind working since)."""
    with _lock:
        return any(_is_failing(entry) for entry in _kinds.values())


def is_failing(kind: str) -> bool:
    """Whether ``kind`` (one of KINDS) is failing now."""
    with _lock:
        entry = _kinds.get(kind)
        return bool(entry) and _is_failing(entry)


def version() -> str:
    """The yt-dlp installed here, "" when it cannot be read."""
    try:
        from yt_dlp.version import __version__

        return str(__version__)
    except Exception:
        return ""


def released(installed: str) -> datetime.date | None:
    """The day a yt-dlp version was released: its version is that day ("2026.10.26", and
    "2026.10.26.232815" for a nightly build)."""
    match = _VERSION_DAY.match(installed)
    if not match:
        return None
    try:
        return datetime.date(int(match[1]), int(match[2]), int(match[3]))
    except ValueError:
        return None


def summary(now: float | None = None) -> dict[str, Any]:
    """What the Server stats page says of YouTube: the installed yt-dlp (``version``, the day
    it was ``released`` as YYYY-MM-DD, its ``age_days`` and whether that is ``old``; the last
    three None or false when the version is not a day), and for each of KINDS how often it
    ``worked`` and ``failed`` since the server started, when it last did either
    (``last_worked``, ``last_failed``, seconds since 1970 or None), and ``failing``: None, or
    the run of failures it is in (``count``, ``since``, and the last ``error`` as yt-dlp
    wrote it)."""
    now = time.time() if now is None else now
    installed = version()
    day = released(installed)
    today = datetime.datetime.fromtimestamp(now, datetime.UTC).date()
    age = max(0, (today - day).days) if day else None
    kinds = []
    with _lock:
        for kind in KINDS:
            entry = _kinds.get(kind) or _fresh()
            kinds.append(
                {
                    "kind": kind,
                    "worked": entry["worked"],
                    "failed": entry["failed"],
                    "last_worked": entry["last_worked"],
                    "last_failed": entry["last_failed"],
                    "failing": {
                        "count": entry["run"],
                        "since": entry["run_since"],
                        "error": entry["error"],
                    }
                    if _is_failing(entry)
                    else None,
                }
            )
    return {
        "version": installed,
        "released": day.isoformat() if day else None,
        "age_days": age,
        "old": age is not None and age >= OLD_AFTER_DAYS,
        "kinds": kinds,
    }


def forget() -> None:
    """Forgets what was counted (tests start each case with nothing noted)."""
    with _lock:
        _kinds.clear()
