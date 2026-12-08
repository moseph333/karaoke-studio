"""Daily copies of the library, so a damaged or emptied projects.json can be put back.

``projects.json.bak`` follows the store within a minute. It recovers a file that was cut off
mid-write, but whatever empties or damages the library itself (a bug in a new version, a store
that loaded empty and was then saved, songs deleted by mistake) is in the backup a minute
later. A snapshot is the store as it stood on one day, gzipped, in
``<data dir>/snapshots/projects-YYYY-MM-DD.json.gz``. One is made when the server starts and
then once a day, only if the library changed since the last one, and the newest
LIBRARY_SNAPSHOT_DAYS are kept (14 by default; 0 makes none and removes none).

Nothing reads a snapshot back by itself: restoring one is the owner's decision, made with the
server stopped (docs/SELF_HOSTING.md says how). The store is replaced in one step on every save, so the
copy is read without ``PROJECTS_LOCK`` and is always one whole save.

A venue's karaoke nights are kept the same way (``take_show_snapshots``): each of the files
in ``services/show_files.NAMES`` (the night with the sign-up code on the venue's slips, what
was sung, the house music, the do-not-play list, the songs asked for, the videos used) gets
a copy of its own per day, ``snapshots/show_history-YYYY-MM-DD.json.gz`` and so on, on the
same terms and for as many days.
"""

import gzip
import json
import logging
import os
import re
import threading
import time
import uuid
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

from backend import config
from backend.services import show_files

logger = logging.getLogger("karaoke_backend")

SNAPSHOTS_DIR_NAME = "snapshots"
DEFAULT_SNAPSHOT_DAYS = 14
# How often the thread looks whether today has its copy yet
CHECK_INTERVAL_SEC = 3600.0
# What the library's copies are called before the day; a show file's are called by its own
# name without the ".json" (show_history-2026-12-07.json.gz)
LIBRARY_PREFIX = "projects"

_thread_lock = threading.Lock()
_thread: threading.Thread | None = None


def snapshot_days() -> int:
    """LIBRARY_SNAPSHOT_DAYS: how many daily copies are kept, at least 0; unset or
    unreadable is 14. Read on each call."""
    try:
        return max(0, int(os.getenv("LIBRARY_SNAPSHOT_DAYS", str(DEFAULT_SNAPSHOT_DAYS)).strip()))
    except (TypeError, ValueError):
        return DEFAULT_SNAPSHOT_DAYS


def snapshots_dir() -> Path:
    return Path(config.DATA_DIR) / SNAPSHOTS_DIR_NAME


def _store_file() -> Path:
    import backend.main as main_mod
    from backend.project_store import PROJECTS_STORE_FILE

    return getattr(main_mod, "PROJECTS_STORE_FILE", PROJECTS_STORE_FILE)


def _copies(prefix: str) -> list[Path]:
    """The daily copies there are of one file, oldest first (their names sort by day)."""
    named = re.compile(re.escape(prefix) + r"-\d{4}-\d{2}-\d{2}\.json\.gz")
    try:
        names = [p for p in snapshots_dir().iterdir() if named.fullmatch(p.name)]
    except OSError:
        return []
    return sorted(names, key=lambda p: p.name)


def list_snapshots() -> list[Path]:
    """The library's snapshots there are, oldest first."""
    return _copies(LIBRARY_PREFIX)


def take_snapshot(today: date | None = None) -> Path | None:
    """Copies the store to today's snapshot and removes the copies past the limit. Returns
    the new file, or None when there is nothing to do: snapshots are off, today has its copy,
    the library has not changed since the newest copy, or the store is missing, empty of
    songs or not a library (a damaged store must not push a good copy out).

    Raises OSError when the copy cannot be written, leaving no partial file."""
    return _copy_of_the_day(
        _store_file(),
        LIBRARY_PREFIX,
        today,
        worth_keeping=lambda library: isinstance(library, dict) and bool(library),
    )


def take_show_snapshots(today: date | None = None) -> list[Path]:
    """Copies each of a venue's show files (``show_files.NAMES``) to its snapshot of today,
    on the library's terms: one a day, only when the file changed since its newest copy, the
    newest LIBRARY_SNAPSHOT_DAYS kept, and never of a file that is missing or damaged.
    Returns the new files. One that cannot be written is logged and the others still made."""
    made: list[Path] = []
    for name in show_files.NAMES:
        try:
            copy = _copy_of_the_day(
                Path(config.DATA_DIR) / name,
                name.removesuffix(".json"),
                today,
                worth_keeping=lambda stored: isinstance(stored, dict),
            )
        except OSError as exc:
            # Usually a full disk; the next look tries again
            logger.warning(f"Could not write a snapshot of {name}: {exc}")
            continue
        if copy is not None:
            made.append(copy)
    return made


def _copy_of_the_day(
    store: Path, prefix: str, today: date | None, *, worth_keeping: Callable[[Any], bool]
) -> Path | None:
    """One file's snapshot of today, and its copies past the limit removed: see
    ``take_snapshot``, whose rules these are. ``worth_keeping`` says of the file's contents
    whether they are what the file is meant to hold."""
    keep = snapshot_days()
    if keep <= 0:
        return None
    folder = snapshots_dir()
    target = folder / f"{prefix}-{(today or date.today()).isoformat()}.json.gz"
    if target.exists():
        return None
    try:
        changed_at = store.stat().st_mtime
    except OSError:
        return None  # no such file yet
    existing = _copies(prefix)
    if existing:
        try:
            if changed_at <= existing[-1].stat().st_mtime:
                return None
        except OSError:
            pass  # removed meanwhile: make a new one

    raw = store.read_bytes()
    try:
        stored = json.loads(raw)
    except ValueError:
        logger.warning(f"{store.name} cannot be read; no snapshot made of it")
        return None
    if not worth_keeping(stored):
        return None

    folder.mkdir(parents=True, exist_ok=True)
    temp = folder / f".{target.name}.tmp.{uuid.uuid4().hex}"
    try:
        temp.write_bytes(gzip.compress(raw, compresslevel=6))
        os.replace(temp, target)
    except BaseException:
        temp.unlink(missing_ok=True)
        raise

    for old in _copies(prefix)[:-keep]:
        try:
            old.unlink()
        except OSError as exc:
            logger.warning(f"Could not remove the old snapshot {old.name}: {exc}")
    return target


def _keep_taking() -> None:
    while True:
        try:
            made = take_snapshot()
            if made is not None:
                logger.info(f"Library snapshot written: {SNAPSHOTS_DIR_NAME}/{made.name}")
        except Exception as exc:
            # Usually a full disk; the next look tries again
            logger.warning(f"Could not write a library snapshot: {exc}")
        try:
            for copy in take_show_snapshots():
                logger.info(f"Show snapshot written: {SNAPSHOTS_DIR_NAME}/{copy.name}")
        except Exception as exc:
            logger.warning(f"Could not write the shows' snapshots: {exc}")
        time.sleep(CHECK_INTERVAL_SEC)


def start() -> None:
    """Starts the thread that makes the day's snapshot, now and then hourly (once per
    process)."""
    global _thread
    with _thread_lock:
        if _thread is not None and _thread.is_alive():
            return
        _thread = threading.Thread(target=_keep_taking, name="library-snapshots", daemon=True)
        _thread.start()
