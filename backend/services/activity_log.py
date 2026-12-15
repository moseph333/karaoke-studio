"""What happened on this server, written down as it happens: what the stats pages count.

The library says what the server holds now and a night's queue says who is waiting now.
Neither says what was: a song sung is cleared from the queue, a song that failed is tried
again or deleted. So the moments worth counting are appended to
``<data dir>/activity.jsonl``, one JSON object a line, each with ``t`` (seconds since 1970)
and ``k`` (its kind):

- ``sung`` and ``unsung``: a singer finished a song at a show, or the host put it back
  (``services/show_stats``, which is what a venue's stats page reads).
- ``song``, ``render``, ``job`` and ``cloud``: a song was made or was not, a video was
  exported, another background job ended, a cloud machine ran for so long
  (``services/server_stats``, the owner's page).
- ``steps``: what each step of a finished song took (``services/song_eta``, which estimates
  the time left of later songs from it).

Appending a short line is one write at the end of the file, so nothing is rewritten for an
event and a crash costs at most the line being written; a line that cannot be read is
skipped. Nothing is kept in memory: a page reads the file when somebody opens it. Past
MAX_BYTES the older half is dropped, so the file holds years of a busy venue and no more.

``record`` never raises. What is counted is never worth failing the thing counted: a night's
queue is saved, a song is made and a video is exported whether or not this can write.
"""

import json
import logging
import threading
import time
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from backend import config

logger = logging.getLogger("karaoke_backend")

LOG_FILE_NAME = "activity.jsonl"
# About 100,000 events: a venue open every night sings some 25,000 songs a year
MAX_BYTES = 16 * 1024 * 1024
# A value longer than this is cut: a title, a name, a reason
TEXT_MAX = 300

_lock = threading.Lock()


def log_file() -> Path:
    return Path(config.DATA_DIR) / LOG_FILE_NAME


def _plain(value: Any) -> Any:
    """A value as an event keeps it: text on one line and no longer than TEXT_MAX, numbers
    and booleans as they are, anything else left out (None)."""
    if isinstance(value, bool | int):
        return value
    if isinstance(value, float):
        return round(value, 1) if value == value and abs(value) != float("inf") else None
    if isinstance(value, str):
        return " ".join(value.split())[:TEXT_MAX]
    return None


def record(kind: str, *, at: float | None = None, **fields: Any) -> None:
    """Writes one event down. Fields that are None, or not text, a number or a boolean, are
    left out. Never raises."""
    event: dict[str, Any] = {"t": int(time.time() if at is None else at), "k": kind}
    for name, value in fields.items():
        kept = _plain(value)
        if kept is not None and name not in ("t", "k"):
            event[name] = kept
    line = json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n"
    try:
        path = log_file()
        with _lock:
            path.parent.mkdir(parents=True, exist_ok=True)
            with open(path, "a", encoding="utf-8") as f:
                f.write(line)
                size = f.tell()
            if size > MAX_BYTES:
                _drop_older_half(path)
    except Exception as e:
        logger.warning(f"Could not write down a {kind} event for the stats: {e}")


def _drop_older_half(path: Path) -> None:
    """Keeps the newer half of the file's lines. Called with _lock held."""
    # Imported here so this module can be loaded before the library is (a tool, a worker)
    from backend.project_store import write_text_atomically

    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    kept = lines[len(lines) // 2 :]
    write_text_atomically(path, "".join(kept))
    logger.info(f"{path.name} was full: the older {len(lines) - len(kept)} events were dropped")


def events(kinds: Iterable[str] | None = None) -> list[dict[str, Any]]:
    """Every event of these kinds (all kinds when None), oldest first. A line that is not an
    event is skipped; a file that cannot be read gives no events."""
    wanted = None if kinds is None else frozenset(kinds)
    path = log_file()
    try:
        with _lock:
            text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return []
    except (OSError, ValueError) as e:
        logger.warning(f"Could not read {path.name} for the stats: {e}")
        return []
    found: list[dict[str, Any]] = []
    for line in text.splitlines():
        # The kind is looked for in the text first: most lines are not the kinds asked for
        if not line or (wanted is not None and not any(f'"k":"{k}"' in line for k in wanted)):
            continue
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if not isinstance(event, dict) or not isinstance(event.get("k"), str):
            continue
        when = event.get("t")
        if not isinstance(when, int) or isinstance(when, bool) or when <= 0:
            continue
        if wanted is None or event["k"] in wanted:
            found.append(event)
    # Appended in order, but a clock set back must not break what reads them as ordered
    found.sort(key=lambda event: event["t"])
    return found
