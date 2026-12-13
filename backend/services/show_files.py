"""How a venue's karaoke nights reach the disk: with a way back.

Seven small JSON files in the data folder hold what a venue cannot make again by opening the
host screen (``NAMES``): the night with its sign-up code, which is printed on the venue's
paper slips; what its shows have sung; its house music; its do-not-play list; the songs
people asked for; the videos it has used; and the songs its guests loved. Each service keeps
its own file and decides what the contents mean. This module is how they read and write it, so that one bad read
never costs a venue its history or its code:

- **A backup beside every file.** A write first copies what it replaces to ``<name>.bak``:
  the file as it stood one write ago.
- **A damaged file is set aside, not written over.** One that is not JSON is copied to
  ``<name>.damaged-<when it was written>`` (as the library's is) and the backup is read in
  its place. With no backup that can be read either, the file starts again.
- **A file the disk would not hand over is left alone.** When reading fails for any other
  reason (too many open files, a disk error, a permission), the backup is read in its
  place. With no backup that can be read either, this one read finds nothing and ``write``
  refuses, with the ``OSError`` every caller already expects from a full disk, until a later
  read has gone through: what could not be read may be whole, and the next save must not
  replace it with a list that starts again.
- **A copy per day.** ``library_snapshots`` keeps each file's day beside the library's, for
  what is noticed later than one write.

A missing file is no trouble: it holds nothing yet.
"""

import errno
import json
import logging
import threading
from pathlib import Path
from typing import Any

from backend.project_store import _keep_damaged_store, write_text_atomically

logger = logging.getLogger("karaoke_backend")

# Every file kept this way, by its name in the data folder. A service that keeps another one
# adds it here, which is also what gives it its daily copy
NAMES: tuple[str, ...] = (
    "show_night.json",
    "show_history.json",
    "show_music.json",
    "show_blocklist.json",
    "show_requests.json",
    "show_video_memory.json",
    "show_loves.json",
)

_lock = threading.Lock()
# Files whose last read the disk refused, with no backup to read instead: not written to
# until a read goes through
_unread: set[str] = set()
# Files last read from their backup because they are damaged: said once in the log, and the
# next write keeps the backup as it is (copying the damaged file over it would lose it)
_damaged: set[str] = set()


def backup_of(path: Path) -> Path:
    return path.with_name(f"{path.name}.bak")


def _from_backup(path: Path) -> tuple[bool, Any]:
    """(whether the backup could be read, what it holds)."""
    try:
        return True, json.loads(backup_of(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False, None


def read(path: Path) -> Any:
    """What the file holds, as parsed JSON, or None when it holds nothing to go on: there is
    no file yet, or it cannot be read and neither can its backup (see the module's notes for
    what happens to the file then). Never raises."""
    key = str(path)
    try:
        stored = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        stored, trouble = None, None
    except (OSError, ValueError) as e:
        stored, trouble = None, e
    else:
        trouble = None
    if trouble is None:
        with _lock:
            _unread.discard(key)
            _damaged.discard(key)
        return stored

    damaged = isinstance(trouble, ValueError)
    with _lock:
        said = key in (_damaged if damaged else _unread)
    if damaged:
        _keep_damaged_store(path)
    found, kept = _from_backup(path)
    with _lock:
        _unread.discard(key)
        _damaged.discard(key)
        if damaged:
            # Remembered either way: the next write must not copy this file over a backup
            _damaged.add(key)
        elif not found:
            _unread.add(key)
    if not said:
        if found:
            logger.warning(
                f"Could not read {path.name} ({trouble}); going on from {backup_of(path).name}, "
                "the file as it stood one change earlier"
            )
        elif damaged:
            logger.warning(
                f"Could not read {path.name} ({trouble}) and it has no backup that can be "
                "read, so it starts again"
            )
        else:
            logger.warning(
                f"Could not read {path.name} ({trouble}) and it has no backup that can be "
                "read. Nothing is written to it until it can be read again"
            )
    return kept if found else None


def unread(path: Path) -> bool:
    """Whether the file's last read was refused by the disk with no backup to go on from:
    what ``read`` answered then was not what the file holds, and ``write`` refuses."""
    with _lock:
        return str(path) in _unread


def write(path: Path, text: str) -> None:
    """Replaces the file's contents in one step, keeping what it replaces as the backup.
    Raises what the disk raised (OSError on a full one), leaving the file as it was; and
    OSError as well while the file's last read was refused (``unread``)."""
    key = str(path)
    with _lock:
        if key in _unread:
            raise OSError(
                errno.EIO, f"{path.name} could not be read, so it is not written over", key
            )
        keep_backup = key in _damaged
    write_text_atomically(
        path, text, backup=None if keep_backup else backup_of(path), backup_every=0.0
    )
    with _lock:
        _damaged.discard(key)


def forget() -> None:
    """Forgets which files could not be read (tests start each case with none)."""
    with _lock:
        _unread.clear()
        _damaged.clear()
