"""Which version of the cloud app is deployed, next to the one this server expects.

The cloud workers (``gpu/modal_app.py``) are deployed by hand with ``modal deploy``; the
server is updated by a push. Nothing told the two apart: a server that had moved on kept
calling an older deployment, and what went wrong then looked like something else.

The app's version is a number in ``backend/assets/cloud_app.json``, kept by
``python -m backend.tools.cloud_app``. ``expected`` is the number in this server's copy.
Every deployed function returns the number it was deployed with as ``app_version``, and
``services/modal_jobs.run_modal_job`` hands each result to ``note``, which keeps what it
saw in ``<data dir>/cloud_app_seen.json``, so the answer outlives a restart (an update
restarts the server, and that is exactly when the two may have come apart).

``state`` says how they stand: ``current``, ``older`` (deploy again), ``newer`` (the server
is behind the deployment, as after going back to an earlier version) or ``unknown`` (no
cloud job has answered yet). A deployment from before the version existed returns none and
counts as version 0, which is older than any.

The owner is told of an older deployment once for each version the server expects
(``services/owner_watch.check_cloud_app``): which one that was is kept in the same file
(``told``, ``mark_told``), since the throttle of ``alerts`` is forgotten at a restart.

``note`` never raises: it is called where a song's stems have just come back.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from pathlib import Path
from typing import Any

logger = logging.getLogger("karaoke_backend")

VERSION_FILE = Path(__file__).resolve().parents[1] / "assets" / "cloud_app.json"
SEEN_FILE_NAME = "cloud_app_seen.json"
# The key a deployed function returns its version under (same in gpu/modal_app.py)
RESULT_KEY = "app_version"
# The file is written again for an unchanged version at most this often
REWRITE_EVERY_SEC = 3600.0

_lock = threading.Lock()
# What was last seen, by data folder (tests give every case one of its own)
_seen: dict[str, dict[str, Any]] = {}


def expected() -> int:
    """The version this server's code was written against (0 when the file cannot be
    read, which no deployment is older than)."""
    try:
        value = json.loads(VERSION_FILE.read_text(encoding="utf-8")).get("version")
    except (OSError, ValueError, AttributeError):
        return 0
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def seen_file() -> Path:
    from backend import config

    return Path(config.DATA_DIR) / SEEN_FILE_NAME


def _as_version(value: Any) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def _read(path: Path) -> dict[str, Any] | None:
    try:
        kept = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(kept, dict) or not isinstance(kept.get("seen_at"), (int, float)):
        return None
    return {
        "version": _as_version(kept.get("version")),
        "seen_at": int(kept["seen_at"]),
        "function": str(kept.get("function") or ""),
        "told": _as_version(kept.get("told")),
        "written_at": float(kept["seen_at"]),
    }


def deployed() -> dict[str, Any] | None:
    """What the deployed app last said of itself: its ``version`` (0 for a deployment from
    before it had one), when (``seen_at``) and which ``function`` answered. None when no
    cloud job has answered."""
    path = seen_file()
    with _lock:
        seen = _seen.get(str(path))
        if seen is None:
            seen = _read(path)
            if seen is not None:
                _seen[str(path)] = seen
        return dict(seen) if seen else None


def note(function_name: str, result: Any, now: float | None = None) -> None:
    """A deployed function answered with ``result``: remembers the version it carries.
    Never raises."""
    try:
        if not isinstance(result, dict):
            return
        version = _as_version(result.get(RESULT_KEY))
        now = time.time() if now is None else now
        path = seen_file()
        before = deployed()
        seen = {
            "version": version,
            "seen_at": int(now),
            "function": str(function_name),
            "told": before["told"] if before else 0,
            "written_at": before["written_at"] if before else 0.0,
        }
        changed = before is None or before["version"] != version
        if changed or now - seen["written_at"] >= REWRITE_EVERY_SEC:
            seen["written_at"] = now
            _write(path, seen)
        with _lock:
            _seen[str(path)] = seen
        if changed:
            logger.info(
                f"The deployed cloud app is version {version or 'unknown (an older deployment)'}; "
                f"this server expects {expected()}"
            )
    except Exception:  # pragma: no cover - a note that fails must not fail the job
        logger.debug("Could not note the cloud app's version", exc_info=True)


def _write(path: Path, seen: dict[str, Any]) -> None:
    try:
        from backend.project_store import write_text_atomically

        kept = {key: seen[key] for key in ("version", "seen_at", "function", "told")}
        write_text_atomically(path, json.dumps(kept) + "\n")
    except Exception:
        logger.debug("Could not keep the cloud app's version", exc_info=True)


def state() -> dict[str, Any]:
    """``expected`` and, of the deployment, ``deployed`` (None when unknown), ``seen_at``,
    and ``state``: "current", "older", "newer" or "unknown"."""
    want = expected()
    seen = deployed()
    if seen is None:
        return {"expected": want, "deployed": None, "seen_at": None, "state": "unknown"}
    have = seen["version"]
    standing = "current" if have == want else "older" if have < want else "newer"
    return {"expected": want, "deployed": have, "seen_at": seen["seen_at"], "state": standing}


def told() -> int:
    """The expected version the owner was last told an older deployment for (0: never)."""
    seen = deployed()
    return seen["told"] if seen else 0


def mark_told(version: int) -> None:
    """The owner was told that the deployment is older than ``version``. Never raises."""
    try:
        seen = deployed()
        if seen is None:
            return
        seen["told"] = _as_version(version)
        path = seen_file()
        _write(path, seen)
        with _lock:
            _seen[str(path)] = seen
    except Exception:  # pragma: no cover - see note
        logger.debug("Could not keep that the owner was told", exc_info=True)


def forget() -> None:
    """Forgets what was seen (between tests)."""
    with _lock:
        _seen.clear()
