"""The bin: a deleted song is kept for a week, where the owner can bring it back.

A delete used to be final at once: one press on the wrong row, by anybody who made the song
or by the owner, and its stems, hand-fixed timing and videos were gone. Now the song's entry
and its files move to ``<data dir>/bin/<entry>/`` and stay there for BIN_KEEP_DAYS (7; 0
turns the bin off). The owner lists, restores and empties it from the Server stats page
(``routers/admin.py``); nobody else sees it.

One folder per deleted song, named ``<when>-<song id>``:

    song.json   the song's entry as it was, who deleted it and when, and ``files``: where
                each moved file or folder came from and what it is called here
    files/      those files, under the paths they had in the data folder

Moving is a rename on the same disk, so a delete is as quick as it was and needs no room.
It also frees none, which is why the bin gives way: ``make_room`` empties it when new work
would otherwise be refused for lack of space (``project_store.ensure_free_space``), and the
owner's watcher (``owner_watch.sweep_bin``) removes what is older than the keep time.

Only a finished song is kept. One that failed, is still being made or is an album waiting
for its songs to be picked is deleted outright, as is the demo song: there is nothing in
them that pasting the link again does not make. A song whose files cannot all be moved is
deleted outright too, so the bin never holds half a song.
"""

import json
import logging
import os
import re
import shutil
import threading
import time
from pathlib import Path
from typing import Any

from backend import config

logger = logging.getLogger("karaoke_backend")

BIN_DIR_NAME = "bin"
ENTRY_FILE = "song.json"
FILES_DIR = "files"
DEFAULT_KEEP_DAYS = 7
DAY_SEC = 24 * 3600.0
# A folder without a readable song.json is a delete that was cut off: removed once this old
UNFINISHED_AFTER_SEC = 3600.0
_ENTRY_ID = re.compile(r"[0-9]{1,12}-[A-Za-z0-9_.-]{1,200}")

# One change to the bin at a time (a delete, a restore, a sweep). Whoever also needs the
# library's lock takes that one first: the free-space guard empties the bin from routes that
# already hold it.
_lock = threading.RLock()


class NotInBin(Exception):
    """No such entry in the bin."""


class InTheWay(Exception):
    """A restore cannot go ahead: the song, or one of its files, is in the library again."""


def keep_days() -> int:
    """BIN_KEEP_DAYS: how many days a deleted song is kept, at least 0 (0: no bin); unset or
    unreadable is 7."""
    try:
        return max(0, int(os.getenv("BIN_KEEP_DAYS", str(DEFAULT_KEEP_DAYS)).strip()))
    except ValueError:
        return DEFAULT_KEEP_DAYS


def bin_dir() -> Path:
    return Path(config.DATA_DIR) / BIN_DIR_NAME


def keeps(proj: dict[str, Any]) -> bool:
    """Whether a delete of this song goes to the bin."""
    from backend.demo_song import DEMO_ID

    return keep_days() > 0 and proj.get("status") == "ready" and proj.get("id") != DEMO_ID


def _entry_dir(entry: str) -> Path:
    """The folder of a bin entry, for a name that can only be a folder of the bin's own."""
    if not _ENTRY_ID.fullmatch(entry or "") or ".." in entry:
        raise NotInBin(entry)
    folder = bin_dir() / entry
    if not folder.is_dir():
        raise NotInBin(entry)
    return folder


def _read(folder: Path) -> dict[str, Any] | None:
    try:
        data = json.loads((folder / ENTRY_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get("song"), dict):
        return None
    return data


def _size(folder: Path) -> int:
    total = 0
    for path in folder.rglob("*"):
        try:
            if path.is_file() and not path.is_symlink():
                total += path.stat().st_size
        except OSError:
            continue
    return total


def _name_in_bin(item: Path, data_dir: Path, taken: set[str]) -> str:
    """What a moved file is called under ``files/``: its path in the data folder, or for a
    file from somewhere else a name of its own."""
    try:
        name = item.relative_to(data_dir).as_posix()
    except ValueError:
        name = f"elsewhere/{len(taken)}/{item.name}"
    while name in taken:
        name = f"elsewhere/{len(taken)}/{item.name}"
    taken.add(name)
    return name


def put(proj: dict[str, Any], deleted_by: str, now: float | None = None) -> str | None:
    """Moves a deleted song's files into the bin and writes its entry there. Call it once the
    song is out of the library. Returns the entry's name, or None when the song was not
    kept: the caller then deletes its files as a delete always did.

    Never raises. When a file cannot be moved, what was moved is put back, so the caller's
    cleanup finds everything where it was."""
    from backend import project_store

    if not keeps(proj):
        return None
    when = time.time() if now is None else now
    pid = str(proj.get("id") or "")
    entry = f"{int(when)}-{pid}"
    if not _ENTRY_ID.fullmatch(entry):
        return None
    data_dir = Path(config.DATA_DIR).resolve()
    moved: list[tuple[Path, Path]] = []
    with project_store.PROJECTS_LOCK, _lock:
        folder = bin_dir() / entry
        try:
            if folder.exists():
                # The same song deleted twice in one second: the older copy gives way
                shutil.rmtree(folder)
            (folder / FILES_DIR).mkdir(parents=True)
            files = []
            taken: set[str] = set()
            for item in project_store.song_disk_items(pid, proj.get("track_id"), proj):
                if project_store.STAGING_DIR_NAME in item.parts:
                    # Half-made stems of a job the delete has just cancelled
                    project_store.remove_disk_item(item)
                    continue
                source = item if item.is_absolute() else item.resolve()
                name = _name_in_bin(source, data_dir, taken)
                target = folder / FILES_DIR / name
                target.parent.mkdir(parents=True, exist_ok=True)
                os.replace(source, target)
                moved.append((source, target))
                files.append({"from": str(source), "as": name})
            record = {
                "song": proj,
                "deleted_at": when,
                "deleted_by": deleted_by,
                "files": files,
            }
            scratch = folder / f"{ENTRY_FILE}.tmp"
            scratch.write_text(json.dumps(record), encoding="utf-8")
            os.replace(scratch, folder / ENTRY_FILE)
        except Exception as e:
            logger.warning(
                f"Could not keep the deleted song {pid} in the bin ({e}); it is deleted outright"
            )
            for source, target in reversed(moved):
                try:
                    os.replace(target, source)
                except OSError:
                    logger.warning(f"Could not put {source} back from the bin", exc_info=True)
            shutil.rmtree(folder, ignore_errors=True)
            return None
    return entry


def _described(entry: str, record: dict[str, Any], folder: Path, now: float) -> dict[str, Any]:
    song = record["song"]
    deleted_at = float(record.get("deleted_at") or 0)
    return {
        "entry": entry,
        "id": song.get("id"),
        "title": song.get("title") or "",
        "artist": song.get("artist") or "",
        "made_by": song.get("created_by") or "",
        "deleted_by": record.get("deleted_by") or "",
        "deleted_at": deleted_at,
        "seconds_left": max(0.0, deleted_at + keep_days() * DAY_SEC - now),
        "bytes": _size(folder),
    }


def _folders() -> list[Path]:
    try:
        return sorted(child for child in bin_dir().iterdir() if child.is_dir())
    except OSError:
        return []


def listing(now: float | None = None) -> dict[str, Any]:
    """What the owner's page shows: the songs in the bin, newest first, how many days a
    deleted song is kept and how much room the bin takes."""
    when = time.time() if now is None else now
    songs = []
    with _lock:
        for folder in _folders():
            record = _read(folder)
            if record is not None:
                songs.append(_described(folder.name, record, folder, when))
    songs.sort(key=lambda song: -song["deleted_at"])
    return {
        "keep_days": keep_days(),
        "songs": songs,
        "bytes": sum(song["bytes"] for song in songs),
    }


def _forget_disk_figures() -> None:
    """The Server stats page keeps the data folder's sizes for a while: not across a change
    the owner has just made to them."""
    from backend.services import server_stats

    server_stats.forget_disk()


def remove(entry: str) -> None:
    """Deletes one song of the bin for good. NotInBin when there is no such entry."""
    with _lock:
        shutil.rmtree(_entry_dir(entry), ignore_errors=True)
    _forget_disk_figures()


def empty() -> int:
    """Deletes everything in the bin for good. Returns how many folders went."""
    with _lock:
        folders = _folders()
        for folder in folders:
            shutil.rmtree(folder, ignore_errors=True)
    if folders:
        _forget_disk_figures()
    return len(folders)


def sweep(now: float | None = None) -> int:
    """Removes what has been in the bin longer than the keep time, and folders a cut-off
    delete left without an entry. Returns how many went. With the bin switched off
    everything in it is past its time."""
    when = time.time() if now is None else now
    limit = keep_days() * DAY_SEC
    gone = 0
    with _lock:
        for folder in _folders():
            record = _read(folder)
            if record is None:
                try:
                    old = when - folder.stat().st_mtime > UNFINISHED_AFTER_SEC
                except OSError:
                    old = False
                if not old:
                    continue
            elif when - float(record.get("deleted_at") or 0) < limit:
                continue
            shutil.rmtree(folder, ignore_errors=True)
            gone += 1
            if record is not None:
                song = record["song"]
                logger.info(
                    f"The bin let go of {song.get('id')} "
                    f"({song.get('artist') or '?'} - {song.get('title') or '?'})"
                )
    if gone:
        _forget_disk_figures()
    return gone


def make_room() -> int:
    """Empties the bin because the disk has no room for new work. Returns how many songs
    went. A song somebody deleted must not be what stops the next one from being made."""
    with _lock:
        count = sum(1 for folder in _folders() if _read(folder) is not None)
    if not count:
        return 0
    empty()
    logger.warning(f"The disk is short of room: emptied the bin ({count} deleted song(s))")
    return count


def restore(entry: str) -> dict[str, Any]:
    """Puts a song of the bin back in the library with its files, as it was when it was
    deleted. Returns the song's entry.

    NotInBin when there is no such entry; InTheWay when a song with its id is in the library
    again or one of its files' places is taken. Nothing is moved unless everything can be,
    and a library that cannot be saved puts the files back in the bin (the HTTPException of
    ``save_projects(strict=True)`` goes on to the caller)."""
    import backend.main as main_mod
    from backend.project_store import PROJECTS_LOCK, save_projects

    with PROJECTS_LOCK, _lock:
        folder = _entry_dir(entry)
        record = _read(folder)
        if record is None:
            raise NotInBin(entry)
        song = record["song"]
        pid = str(song.get("id") or "")
        files = [
            (folder / FILES_DIR / str(item.get("as")), Path(str(item.get("from"))))
            for item in record.get("files") or []
            if isinstance(item, dict) and item.get("as") and item.get("from")
        ]
        projs = main_mod.projects
        if pid in projs or any(
            isinstance(other, dict) and other.get("id") == pid for other in projs.values()
        ):
            raise InTheWay(
                "A song with this id is in the library again. Delete that one first, or "
                "leave this one in the bin."
            )
        for kept, home in files:
            if kept.exists() and home.exists():
                raise InTheWay(
                    f"{home.name} is in the song's place already, so it cannot be put back."
                )
        moved: list[tuple[Path, Path]] = []
        try:
            for kept, home in files:
                if not kept.exists():
                    continue  # nothing was kept under this name
                home.parent.mkdir(parents=True, exist_ok=True)
                os.replace(kept, home)
                moved.append((kept, home))
            projs[pid] = song
            save_projects(strict=True)
        except BaseException:
            projs.pop(pid, None)
            for kept, home in reversed(moved):
                try:
                    kept.parent.mkdir(parents=True, exist_ok=True)
                    os.replace(home, kept)
                except OSError:
                    logger.warning(f"Could not put {home} back in the bin", exc_info=True)
            raise
        shutil.rmtree(folder, ignore_errors=True)
    _forget_disk_figures()
    logger.info(
        f"Restored {pid} ({song.get('artist') or '?'} - {song.get('title') or '?'}) from the bin"
    )
    return song
