"""Feedback people send and browser errors the page reports, kept small on the server.

The studio has no accounts and no third-party tracker. When somebody writes a note, or a
page trips, the server keeps a short record under the data folder: ``feedback.json`` for
what people wrote, ``client_errors.json`` for rolled-up browser errors. Both are written
atomically with a backup beside them, capped so they cannot fill the disk, and cleaned of
query strings (a join code lives in one). Nothing here is a log of who was on the page.

Rate limits are in memory, per address, like the login limit: a flood is refused, and a
restart forgets the counts.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from backend import config
from backend.auth import get_client_ip
from backend.project_store import write_text_atomically

logger = logging.getLogger("karaoke_backend")

FEEDBACK_FILE = "feedback.json"
ERRORS_FILE = "client_errors.json"

FEEDBACK_MAX = 100
ERRORS_MAX = 50
FEEDBACK_PER_WINDOW = 5
FEEDBACK_WINDOW_SEC = 600.0
ERRORS_PER_WINDOW = 30
ERRORS_WINDOW_SEC = 60.0
MAX_TRACKED = 10_000

MESSAGE_MAX = 2000
NOTE_MAX = 500
SHORT_MAX = 80

FEEDBACK_KINDS = frozenset({"feedback", "problem"})
ERROR_KINDS = frozenset({"error", "rejection", "boundary", "video"})
SCREENS = frozenset({"studio", "show", "remote", "join", "stage", "sheet", "signin"})

BUSY_DETAIL = "Too many reports from here. Wait a while and try again."

# A URL or a path, with its query or fragment: the query is dropped (a join code lives there)
_URL = re.compile(r"((?:https?://|/)[^\s?#]*)(?:[?#][^\s]*)?", re.IGNORECASE)

_lock = threading.Lock()
_hits: dict[str, list[float]] = {}
# Files whose last read failed with no backup: not written until a read goes through
_unread: set[str] = set()


def feedback_path() -> Path:
    return Path(config.DATA_DIR) / FEEDBACK_FILE


def errors_path() -> Path:
    return Path(config.DATA_DIR) / ERRORS_FILE


def clean_text(value: Any, limit: int) -> str:
    """One line of text, query strings stripped, no longer than ``limit``."""
    text = " ".join(str(value or "").split())
    text = _URL.sub(r"\1", text)
    return text[:limit]


def _backup_of(path: Path) -> Path:
    return path.with_name(f"{path.name}.bak")


def _read_json(path: Path) -> Any:
    """The file's JSON, its backup if the file is damaged, or None when there is nothing."""
    key = str(path)
    try:
        stored = json.loads(path.read_text(encoding="utf-8"))
        _unread.discard(key)
        return stored
    except FileNotFoundError:
        _unread.discard(key)
        return None
    except (OSError, ValueError):
        try:
            stored = json.loads(_backup_of(path).read_text(encoding="utf-8"))
            _unread.discard(key)
            logger.warning(f"{path.name} could not be read; using its backup")
            return stored
        except (OSError, ValueError):
            if path.exists():
                _unread.add(key)
            return None


def _write_json(path: Path, payload: Any) -> None:
    key = str(path)
    if key in _unread:
        raise OSError(f"{path.name} could not be read, so it is not written over")
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    backup = _backup_of(path)
    write_text_atomically(path, text, backup=backup, backup_every=0.0)
    # The first write has nothing to copy from, so the backup is made from what was just written
    if not backup.exists():
        backup.write_bytes(path.read_bytes())


def _feedback_items() -> list[dict[str, Any]]:
    stored = _read_json(feedback_path())
    if not isinstance(stored, dict):
        return []
    items = stored.get("items")
    if not isinstance(items, list):
        return []
    kept: list[dict[str, Any]] = []
    for item in items:
        if isinstance(item, dict) and isinstance(item.get("id"), str) and item.get("message"):
            kept.append(item)
    return kept


def _error_rows() -> dict[str, dict[str, Any]]:
    stored = _read_json(errors_path())
    if not isinstance(stored, dict):
        return {}
    rows = stored.get("rows")
    if not isinstance(rows, dict):
        return {}
    kept: dict[str, dict[str, Any]] = {}
    for key, row in rows.items():
        if isinstance(key, str) and isinstance(row, dict) and row.get("message"):
            kept[key] = row
    return kept


def _recent(key: str, now: float, window: float) -> list[float]:
    hits = [t for t in _hits.get(key, []) if now - t < window]
    if hits:
        _hits[key] = hits
    else:
        _hits.pop(key, None)
    return hits


def throttle(key: str, limit: int, window: float) -> None:
    """Counts one more of ``key`` and raises 429 once there have been ``limit`` in the window."""
    now = time.time()
    with _lock:
        hits = _recent(key, now, window)
        if len(hits) >= limit:
            retry_after = max(1, int(hits[0] + window - now) + 1)
            raise HTTPException(
                status_code=429, detail=BUSY_DETAIL, headers={"Retry-After": str(retry_after)}
            )
        if len(_hits) >= MAX_TRACKED and key not in _hits:
            _hits.pop(next(iter(_hits)))
        _hits.setdefault(key, []).append(now)


def throttle_feedback(request) -> None:
    throttle(f"feedback|{get_client_ip(request)}", FEEDBACK_PER_WINDOW, FEEDBACK_WINDOW_SEC)


def throttle_errors(request) -> None:
    throttle(f"client-errors|{get_client_ip(request)}", ERRORS_PER_WINDOW, ERRORS_WINDOW_SEC)


def _screen(value: Any) -> str:
    screen = clean_text(value, 20).lower()
    return screen if screen in SCREENS else "studio"


def add_feedback(
    *,
    kind: str,
    message: str,
    screen: str,
    version: str = "",
    browser: str = "",
    note: str = "",
    at: float | None = None,
) -> dict[str, Any]:
    """Keeps one feedback report and answers it. Drops the oldest past FEEDBACK_MAX."""
    kind = kind if kind in FEEDBACK_KINDS else "feedback"
    message = clean_text(message, MESSAGE_MAX)
    if not message:
        raise ValueError("empty message")
    item = {
        "id": uuid.uuid4().hex[:16],
        "at": int(time.time() if at is None else at),
        "kind": kind,
        "message": message,
        "screen": _screen(screen),
        "version": clean_text(version, SHORT_MAX),
        "browser": clean_text(browser, SHORT_MAX),
        "note": clean_text(note, NOTE_MAX),
    }
    with _lock:
        items = _feedback_items()
        items.append(item)
        if len(items) > FEEDBACK_MAX:
            items = items[-FEEDBACK_MAX:]
        _write_json(feedback_path(), {"items": items})
    return item


def feedback() -> list[dict[str, Any]]:
    """Feedback reports, newest first."""
    with _lock:
        items = _feedback_items()
    return list(reversed(items))


def dismiss_feedback(item_id: str) -> bool:
    """Removes one report. False when it was not there."""
    with _lock:
        items = _feedback_items()
        kept = [item for item in items if item.get("id") != item_id]
        if len(kept) == len(items):
            return False
        _write_json(feedback_path(), {"items": kept})
    return True


def _fingerprint(kind: str, screen: str, message: str) -> str:
    return f"{kind}|{screen}|{message}"


def add_error(
    *,
    kind: str,
    message: str,
    screen: str,
    version: str = "",
    browser: str = "",
    at: float | None = None,
) -> dict[str, Any]:
    """Counts one browser error. The same kind, screen and message share a row."""
    kind = kind if kind in ERROR_KINDS else "error"
    message = clean_text(message, MESSAGE_MAX)
    if not message:
        raise ValueError("empty message")
    screen = _screen(screen)
    now = int(time.time() if at is None else at)
    key = _fingerprint(kind, screen, message)
    with _lock:
        rows = _error_rows()
        row = rows.get(key)
        if row is None:
            if len(rows) >= ERRORS_MAX:
                oldest = min(rows, key=lambda name: int(rows[name].get("last_at") or 0))
                rows.pop(oldest, None)
            row = {
                "kind": kind,
                "message": message,
                "screen": screen,
                "count": 0,
                "first_at": now,
                "last_at": now,
                "version": clean_text(version, SHORT_MAX),
                "browser": clean_text(browser, SHORT_MAX),
            }
            rows[key] = row
        row["count"] = int(row.get("count") or 0) + 1
        row["last_at"] = now
        row["version"] = clean_text(version, SHORT_MAX) or row.get("version") or ""
        row["browser"] = clean_text(browser, SHORT_MAX) or row.get("browser") or ""
        _write_json(errors_path(), {"rows": rows})
        return dict(row)


def errors() -> dict[str, Any]:
    """Browser errors rolled up: ``total`` and ``samples`` newest first."""
    with _lock:
        rows = list(_error_rows().values())
    samples = sorted(rows, key=lambda row: int(row.get("last_at") or 0), reverse=True)
    total = sum(int(row.get("count") or 0) for row in samples)
    return {"total": total, "samples": samples}


def clear_errors() -> None:
    with _lock:
        _write_json(errors_path(), {"rows": {}})


def summary() -> dict[str, Any]:
    """What the Server stats page shows of reports."""
    return {"feedback": feedback(), "errors": errors()}


def forget() -> None:
    """Forgets rate-limit counts and unread marks (tests)."""
    with _lock:
        _hits.clear()
        _unread.clear()
