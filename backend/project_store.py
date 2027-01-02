"""Thread-safe atomic project persistence, state management, lookup helpers, and filesystem media artifact cleanup.

A full disk fails loudly where someone is waiting on the answer: request handlers that report an
edit as saved use a strict save (HTTP 507 when the disk refuses the write) and roll the edit back
in memory, and ensure_free_space refuses new songs, uploads, renders and re-separations once the
data folder's disk drops below DISK_MIN_FREE_MB. Both tell the person at the screen to tell
whoever runs the server, and send the owner an alert (services/alerts): room is not a guest's
to make. Background and progress saves stay soft: they
log the failure and keep the newest state in memory for the next write.

A library that cannot be read is never written over: when neither projects.json nor its backup
can be read, the library is empty in memory, every save is refused, new work is not started and
the owner is sent an alert, until one of the files can be read again."""

import json
import logging
import os
import shutil
import threading
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from backend import config
from backend.config import DATA_DIR, DOWNLOADS_DIR, OUTPUT_DIR, STEMS_DIR
from backend.services import alerts

logger = logging.getLogger("karaoke_backend")

# Persistent store for project states
PROJECTS_STORE_FILE = DATA_DIR / "projects.json"
PROJECTS_BACKUP_FILE = DATA_DIR / "projects.json.bak"
PROJECTS_LOCK = threading.RLock()

# Jobs report progress several times a second. The studio reads it from memory, so the file
# only needs to catch up about once a second; status changes are always written at once.
PROGRESS_SAVE_INTERVAL_SEC = 1.0
# The backup is a recovery copy for a corrupted store, renewed at most this often
BACKUP_REFRESH_SEC = 60.0

# time.monotonic() of the last write attempt, successful or not
_last_save_at = 0.0

# What a strict save answers when the disk refuses the write (HTTP 507). Neither this nor
# OUT_OF_ROOM_DETAIL tells the reader to delete songs: on a shared server they are other
# people's, and room is the owner's to make, who is sent an alert instead
SAVE_FAILED_DETAIL = (
    "The server could not write this change to its disk, which may be full, so it was not "
    "saved. Tell the person who runs this server."
)
# What ensure_free_space answers below DISK_MIN_FREE_MB (HTTP 507)
OUT_OF_ROOM_DETAIL = "This server is out of room. Tell the person who runs it."
# One alert about a full disk in this long, however many people are refused meanwhile
DISK_ALERT_EVERY_SEC = 6 * 3600.0
# What a strict save answers when the write failed for any other reason (HTTP 500)
SAVE_ERROR_DETAIL = "The server could not save this change."
# What a save and new work answer while the library on disk cannot be read (HTTP 503)
LIBRARY_UNREAD_DETAIL = (
    "This server could not read its song library, so nothing can be saved or started. Tell "
    "the person who runs it."
)
LIBRARY_UNREAD_ALERT_EVERY_SEC = 24 * 3600.0

# The library files as they were when neither could be read: (projects.json, its backup),
# each as _store_signature gives it. None while the library on disk is readable (or there is
# none yet). While it is set, nothing is written over those files: memory then holds no songs
# or only what was started since, and a save would replace a library that a person can still
# repair, or put back from a snapshot, with an empty one
_unread: tuple[Any, Any] | None = None

_MISSING = object()


def _keep_damaged_store(store_file: Path) -> None:
    """Copies a store that could not be read to ``projects.json.damaged-<when it was
    written>``, once. The next save replaces the store (and, a minute later, the backup), and
    what the damaged file held could then no longer be looked at or repaired by hand."""
    try:
        written = time.strftime("%Y%m%d-%H%M%S", time.localtime(store_file.stat().st_mtime))
        kept = store_file.with_name(f"{store_file.name}.damaged-{written}")
        if kept.exists():
            return
        shutil.copy2(store_file, kept)
        logger.warning(f"The unreadable {store_file.name} is kept as {kept.name}")
    except OSError as e:
        logger.warning(f"Could not keep a copy of the unreadable {store_file.name}: {e}")


def _app_module():
    """backend.main, once this store has finished loading.

    Tests point the store at a temp folder by patching attributes on backend.main, so
    reads and writes look those up there. Importing backend.main while this module is
    still loading re-enters it through the pipeline, before get_project_or_404 exists.
    """
    if "get_project_or_404" not in globals():
        return None
    import backend.main as main_mod

    return main_mod


def load_projects() -> dict[str, dict[str, Any]]:
    main_mod = _app_module()
    store_file = getattr(main_mod, "PROJECTS_STORE_FILE", PROJECTS_STORE_FILE)
    backup_file = getattr(main_mod, "PROJECTS_BACKUP_FILE", PROJECTS_BACKUP_FILE)

    with PROJECTS_LOCK:
        unreadable = False
        # 1. Attempt primary load
        if store_file.exists():
            try:
                content = store_file.read_text(encoding="utf-8").strip()
                if content:
                    library = _as_library(json.loads(content))
                    _note_read()
                    return library
            except Exception as e:
                unreadable = True
                logger.error(
                    f"Corrupted projects.json detected: {e}. Attempting backup recovery...",
                    exc_info=True,
                )
                _keep_damaged_store(store_file)

        # 2. Attempt fallback to backup if primary failed or does not exist
        if backup_file.exists():
            try:
                content = backup_file.read_text(encoding="utf-8").strip()
                if content:
                    library = _as_library(json.loads(content))
                    logger.info("Successfully recovered projects state from projects.json.bak")
                    _note_read()
                    return library
            except Exception as e:
                unreadable = True
                logger.error(f"Could not load backup projects.json.bak: {e}", exc_info=True)

        if unreadable:
            _note_unread(store_file, backup_file)
        else:
            _note_read()
        return {}


def _as_library(stored: Any) -> dict[str, dict[str, Any]]:
    """What a library file holds, or a ValueError when it is not a library: a file that
    parses as a list or a number is as unreadable as one that does not parse."""
    if not isinstance(stored, dict):
        raise ValueError(f"the file holds a {type(stored).__name__}, not a library of songs")
    return stored


def _signature_or_none(path: Path) -> tuple[str, int, int, int] | None:
    try:
        stat = path.stat()
    except OSError:
        return None
    return (str(path), stat.st_ino, stat.st_size, stat.st_mtime_ns)


def _note_read() -> None:
    global _unread
    if _unread is not None:
        logger.info("The library on disk can be read again")
        alerts.send("The song library can be read again.", key="library-read-again", every_sec=0)
    _unread = None


def _note_unread(store_file: Path, backup_file: Path) -> None:
    """Remembers that neither library file could be read, says so in the log and to the
    owner. Called with PROJECTS_LOCK held."""
    global _unread
    first = _unread is None
    _unread = (_signature_or_none(store_file), _signature_or_none(backup_file))
    if first:
        logger.error(
            "Neither projects.json nor its backup holds a library that can be read, so "
            "the library is empty for now and nothing is saved over them. The daily copies "
            "are in the data folder's snapshots/ (docs/SELF_HOSTING.md: Restoring the library)"
        )
    tell_owner_library_unread()


def library_unread() -> bool:
    """Whether the library on disk could not be read when it was last looked at. While true,
    the library shows no songs, saves are refused and new work is not started."""
    return _unread is not None


def tell_owner_library_unread() -> bool:
    """Sends the owner a line while the library cannot be read, at most one a day. Returns
    whether it cannot. Also one of ``services/owner_watch``'s checks."""
    if _unread is None:
        return False
    alerts.send(
        "The song library (projects.json) and its backup could not be read. The server "
        "shows no songs and saves nothing until one of them can be read again. The daily "
        "copies are in snapshots/ in the data folder (docs/SELF_HOSTING.md: Restoring the "
        "library).",
        key="library-unread",
        every_sec=LIBRARY_UNREAD_ALERT_EVERY_SEC,
    )
    return True


def _read_again_if_changed(projs: dict[str, dict[str, Any]]) -> bool:
    """While the library is unread: looks at the files again when one of them changed (the
    owner put a copy back), and merges what they hold into memory once they can be read.
    Returns whether the library is readable now. Called with PROJECTS_LOCK held."""
    import backend.main as main_mod

    if _unread is None:
        return True
    store_file = getattr(main_mod, "PROJECTS_STORE_FILE", PROJECTS_STORE_FILE)
    backup_file = getattr(main_mod, "PROJECTS_BACKUP_FILE", PROJECTS_BACKUP_FILE)
    if _unread == (_signature_or_none(store_file), _signature_or_none(backup_file)):
        return False
    for pid, proj in load_projects().items():
        projs.setdefault(pid, proj)
    return _unread is None


def _backup_is_stale(backup_file: Path, max_age: float | None = None) -> bool:
    try:
        age = time.time() - backup_file.stat().st_mtime
    except OSError:
        return True  # no backup yet
    return age >= (BACKUP_REFRESH_SEC if max_age is None else max_age)


def write_text_atomically(
    path: Path,
    text: str,
    *,
    directory: Path | None = None,
    backup: Path | None = None,
    backup_every: float = 0.0,
) -> None:
    """Replaces a file's contents in one step: the text goes to a temporary file beside it,
    is flushed to the disk, and then takes the file's name, so a reader (or a crash) sees the
    old contents or the new, never half of either.

    With ``backup``, the contents being replaced are first copied there, at most once every
    ``backup_every`` seconds. Raises what the disk raised and removes the temporary file,
    leaving the file as it was."""
    folder = directory if directory is not None else path.parent
    folder.mkdir(parents=True, exist_ok=True)
    # The same directory, so the rename never crosses filesystems
    temp_file = folder / f".{path.name}.tmp.{uuid.uuid4().hex}"
    try:
        with open(temp_file, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())

        if (
            backup is not None
            and path.exists()
            and path.stat().st_size > 0
            and _backup_is_stale(backup, backup_every)
        ):
            try:
                backup.write_bytes(path.read_bytes())
            except Exception as bak_err:
                logger.warning(f"Could not update the backup {backup.name}: {bak_err}")

        os.replace(temp_file, path)
    except BaseException:
        try:
            if temp_file.exists():
                temp_file.unlink()
        except Exception:
            logger.debug(f"Could not remove {temp_file}", exc_info=True)
        raise


def save_projects(*, strict: bool = False) -> bool:
    """Writes every project to projects.json atomically and returns whether it was written.

    A soft save (the default, for background jobs and progress) logs a failed write and returns
    False: memory keeps the newest state and the next save writes it out. A request handler
    that reports an edit as saved passes strict=True, so a failed write becomes an error
    response instead: 507 when the disk refused it (OSError, usually a full disk), 500
    otherwise. Make the edit inside restore_on_failed_save so memory still matches the disk.

    While the library on disk could not be read (``library_unread``), nothing is written: a
    soft save returns False and a strict one answers 503. The files are looked at again when
    one of them changes, so a copy put back by hand is taken up without a restart."""
    global _last_save_at
    import backend.main as main_mod

    store_file = getattr(main_mod, "PROJECTS_STORE_FILE", PROJECTS_STORE_FILE)
    backup_file = getattr(main_mod, "PROJECTS_BACKUP_FILE", PROJECTS_BACKUP_FILE)
    data_dir = getattr(main_mod, "DATA_DIR", getattr(store_file, "parent", DATA_DIR))
    projs = getattr(main_mod, "projects", projects)

    with PROJECTS_LOCK:
        if not _read_again_if_changed(projs):
            # Throttled progress saves then ask again about once a second, not on every tick
            _last_save_at = time.monotonic()
            if strict:
                raise HTTPException(status_code=503, detail=LIBRARY_UNREAD_DETAIL)
            return False
        try:
            # Deduplicate aliased keys
            unique_projects: dict[str, Any] = {}
            # A snapshot: a project added meanwhile must not end the loop with a RuntimeError
            for k, v in list(projs.items()):
                pid = v.get("id", k)
                if pid not in unique_projects:
                    unique_projects[pid] = v
            # Compact: indenting makes json fall back to its much slower pure-Python encoder
            serialized = json.dumps(unique_projects, separators=(",", ":"))

            # Keep a copy of the previous store for recovery. Copying it on every save would
            # double the disk traffic of progress updates, so it is renewed once a minute.
            write_text_atomically(
                store_file,
                serialized,
                directory=data_dir,
                backup=backup_file,
                backup_every=BACKUP_REFRESH_SEC,
            )
            _last_save_at = time.monotonic()
            # Memory is what was just written, so the file holds nothing it lacks
            _note_merged(projs, store_file)
            return True
        except Exception as e:
            # An OSError (usually a full disk) says it all, and throttled progress saves retry
            # it about once a second; anything else is a bug worth its traceback
            logger.error(
                f"Failed to persist projects.json atomically: {e}",
                exc_info=not isinstance(e, OSError),
            )
            # Counted as a write: on a full disk, throttled progress saves then retry about
            # once a second instead of on every progress tick of every running job
            _last_save_at = time.monotonic()
            if isinstance(e, OSError):
                alerts.send(
                    f"The library could not be written to the disk ({e}). The disk may be "
                    "full: edits are refused and progress is kept in memory only.",
                    key="library-not-written",
                    every_sec=DISK_ALERT_EVERY_SEC,
                )
            if strict:
                if isinstance(e, OSError):
                    raise HTTPException(status_code=507, detail=SAVE_FAILED_DETAIL) from e
                raise HTTPException(status_code=500, detail=SAVE_ERROR_DETAIL) from e
            return False


@contextmanager
def restore_on_failed_save(proj: dict[str, Any], keys: tuple[str, ...]) -> Iterator[None]:
    """Puts these fields of proj back as they were when the block raises, typically because a
    strict save failed. Memory then still matches projects.json, so a reload or another device
    does not show an edit that was never written and that the next restart would lose.

    Only a shallow copy is kept, so the block must assign these keys, not change their values
    in place. Use it with PROJECTS_LOCK held."""
    before = {key: proj.get(key, _MISSING) for key in keys}
    try:
        yield
    except BaseException:
        for key, value in before.items():
            if value is _MISSING:
                proj.pop(key, None)
            else:
                proj[key] = value
        raise


def ensure_free_space() -> None:
    """Refuses new work with HTTP 507 when the data folder's disk has less than
    DISK_MIN_FREE_MB free (0 turns the check off).

    Called before a new song, an upload, a render or a re-separation starts writing media;
    edits to existing songs are never blocked. When the free space cannot be read, the
    request goes through.

    It also refuses new work, with HTTP 503, while the library on disk could not be read:
    a song made then could never be saved."""
    if library_unread():
        with PROJECTS_LOCK:
            import backend.main as main_mod

            readable = _read_again_if_changed(getattr(main_mod, "projects", projects))
        if not readable:
            raise HTTPException(status_code=503, detail=LIBRARY_UNREAD_DETAIL)
    min_free_mb = config.DISK_MIN_FREE_MB
    if min_free_mb <= 0:
        return
    import backend.main as main_mod

    data_dir = getattr(main_mod, "DATA_DIR", DATA_DIR)
    try:
        free_mb = shutil.disk_usage(data_dir).free // (1024 * 1024)
    except OSError as e:
        logger.warning(f"Could not read the free disk space of {data_dir}: {e}")
        return
    if free_mb < min_free_mb:
        # Deleted songs kept in the bin give way before anybody is refused
        from backend.services import song_bin

        if song_bin.make_room():
            try:
                free_mb = shutil.disk_usage(data_dir).free // (1024 * 1024)
            except OSError:
                return
    if free_mb < min_free_mb:
        logger.warning(
            f"Refusing new work: {free_mb} MB free on the data disk, {min_free_mb} MB required"
        )
        # The figures are the owner's to act on; the person at the screen can do nothing
        # with them
        alerts.send(
            f"The disk is out of room: {free_mb} MB free, and new songs, uploads and videos "
            f"need {min_free_mb} MB (DISK_MIN_FREE_MB). Somebody was just refused.",
            key="disk-out-of-room",
            every_sec=DISK_ALERT_EVERY_SEC,
        )
        raise HTTPException(status_code=507, detail=OUT_OF_ROOM_DETAIL)


def save_projects_throttled():
    """Save, unless the store was written less than PROGRESS_SAVE_INTERVAL_SEC ago.

    For progress-only updates: memory always holds the newest state, and the next status
    change or a later progress update writes it out."""
    if time.monotonic() - _last_save_at < PROGRESS_SAVE_INTERVAL_SEC:
        return
    save_projects()


projects: dict[str, dict[str, Any]] = load_projects()


# The library last merged from the disk and the file as it was then: (the dict, the file's
# path, its inode, size and time of change). While both are the same, the file holds nothing
# memory lacks, and reading it again would parse the whole library to add nothing
_merged: tuple[dict[str, Any], str, int, int, int] | None = None


def _store_signature(store_file: Path) -> tuple[str, int, int, int] | None:
    try:
        stat = store_file.stat()
    except OSError:
        return None  # no file: load_projects may still find the backup
    return (str(store_file), stat.st_ino, stat.st_size, stat.st_mtime_ns)


def _note_merged(projs: dict[str, Any], store_file: Path) -> None:
    global _merged
    signature = _store_signature(store_file)
    _merged = (projs, *signature) if signature else None


def merge_disk_projects(projs: dict[str, dict[str, Any]]) -> None:
    """Add projects that exist on disk but not in memory.

    Projects already in memory are kept as they are: memory holds their newest state
    (progress reaches the disk at most once a second), and request handlers and jobs may
    still hold those dicts, so replacing them would lose their writes.

    The file is read only when it changed since it was last merged into this library or
    written from it: a lookup of a song that does not exist costs a stat, not a parse of
    every song with the lock held."""
    global _merged
    import backend.main as main_mod

    store_file = getattr(main_mod, "PROJECTS_STORE_FILE", PROJECTS_STORE_FILE)
    with PROJECTS_LOCK:
        # Read before the file is: a change during the load is then merged by the next call
        signature = _store_signature(store_file)
        if signature and _merged is not None and _merged[0] is projs and _merged[1:] == signature:
            return
        if _unread is not None:
            # Read again only once a file changed: a lookup must not parse a damaged library
            # (and log it) on every miss
            _read_again_if_changed(projs)
            _merged = (projs, *signature) if signature and _unread is None else None
            return
        for pid, proj in load_projects().items():
            projs.setdefault(pid, proj)
        _merged = (projs, *signature) if signature else None


def find_project(project_id: str) -> dict[str, Any] | None:
    import backend.main as main_mod

    projs = getattr(main_mod, "projects", projects)
    with PROJECTS_LOCK:
        if project_id in projs:
            return projs[project_id]
        merge_disk_projects(projs)
        if project_id in projs:
            return projs[project_id]
        for p in projs.values():
            if p.get("id") == project_id or p.get("track_id") == project_id:
                return p
        return None


def get_project_or_404(project_id: str) -> dict[str, Any]:
    proj = find_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    return proj


def update_project_chords(project_id: str, chords: list[dict[str, Any]]) -> dict[str, Any]:
    """Atomically updates and persists chord progression segments for a project.

    Acquires PROJECTS_LOCK, updates the project state, and persists to disk
    using an atomic temporary file swap.
    """
    with PROJECTS_LOCK:
        proj = get_project_or_404(project_id)
        proj["chords"] = chords
        save_projects()
        return proj


# Where a re-separation makes its stems before it swaps them in (backend/reseparation.py)
STAGING_DIR_NAME = ".staging"
_SONG_PATH_KEYS = (
    "audio_path",
    "thumbnail_path",
    "vocals_path",
    "instrumental_path",
    "master_audio_path",
    "video_path",
)


def song_disk_items(
    project_id: str,
    track_id: str | None = None,
    proj: dict[str, Any] | None = None,
) -> list[Path]:
    """The files and folders that are this song's alone: its stems folder (and the staged
    stems of an unfinished re-separation), everything named after it in DOWNLOADS_DIR and
    OUTPUT_DIR, and the files its entry names. Nothing another project names or shares
    through a track id is listed, and nothing is listed twice or inside a folder that is.

    It is what a delete removes (``cleanup_project_disk_artifacts``) and what the bin keeps
    (``services/song_bin``)."""
    import backend.main as main_mod

    projs = getattr(main_mod, "projects", projects)
    downloads_dir = getattr(main_mod, "DOWNLOADS_DIR", DOWNLOADS_DIR)
    stems_dir = getattr(main_mod, "STEMS_DIR", STEMS_DIR)
    output_dir = getattr(main_mod, "OUTPUT_DIR", OUTPUT_DIR)

    pid = project_id
    tid = track_id
    if proj:
        pid = proj.get("id", project_id)
        if not tid:
            tid = proj.get("track_id")

    with PROJECTS_LOCK:
        other_projects = [p for p in projs.values() if isinstance(p, dict) and p.get("id") != pid]

    other_referenced_paths: set[Path] = set()
    other_ids: set[str] = set()

    for op in other_projects:
        for key in _SONG_PATH_KEYS:
            val = op.get(key)
            if val:
                try:
                    other_referenced_paths.add(Path(val).resolve())
                except Exception:
                    logger.debug(f"Could not resolve {val!r} while deleting {pid}", exc_info=True)
        if op.get("id"):
            other_ids.add(str(op["id"]))
        if op.get("track_id"):
            other_ids.add(str(op["track_id"]))

    items: list[Path] = []

    # 1. STEMS_DIR / pid (and STEMS_DIR / tid if not referenced by others)
    stem_targets = [pid]
    if tid and tid not in other_ids and tid not in stem_targets:
        stem_targets.append(tid)

    if stems_dir.exists():
        for ident in stem_targets:
            stem_subdir = stems_dir / ident
            if stem_subdir.exists() and stem_subdir.is_dir():
                has_external_ref = False
                for f in stem_subdir.rglob("*"):
                    if f.is_file():
                        try:
                            if f.resolve() in other_referenced_paths:
                                has_external_ref = True
                                break
                        except Exception:
                            logger.debug(
                                f"Could not resolve {f} while deleting {pid}", exc_info=True
                            )
                if not has_external_ref:
                    items.append(stem_subdir)
            # Half-made stems from an unfinished re-separation
            staging = stems_dir / STAGING_DIR_NAME / ident
            if staging.exists():
                items.append(staging)

    # 2. The flat directories: DOWNLOADS_DIR and OUTPUT_DIR
    target_prefixes = [f"{pid}.", f"{pid}_"]
    exact_names = {pid}
    if tid and tid not in other_ids:
        target_prefixes.extend([f"{tid}.", f"{tid}_"])
        exact_names.add(tid)

    for directory in (downloads_dir, output_dir):
        if not directory.exists():
            continue
        for item in directory.iterdir():
            try:
                name = item.name
                matches = (name in exact_names) or any(
                    name.startswith(pfx) for pfx in target_prefixes
                )
                if matches and item.resolve() not in other_referenced_paths:
                    items.append(item)
            except Exception as e:
                logger.warning(f"Error checking disk item {item}: {e}")

    # 3. The files the entry itself names, wherever they are
    if proj:
        listed = {item.resolve() for item in items}
        for key in _SONG_PATH_KEYS:
            val = proj.get(key)
            if not val:
                continue
            try:
                path = Path(val).resolve()
                inside = path in listed or any(parent in listed for parent in path.parents)
                if path.exists() and not inside and path not in other_referenced_paths:
                    items.append(path)
                    listed.add(path)
            except Exception as e:
                logger.warning(f"Error checking metadata-referenced file {val}: {e}")

    return items


def remove_disk_item(item: Path) -> None:
    """Deletes one file, link or folder. A failure is logged, not raised."""
    try:
        if item.is_file() or item.is_symlink():
            item.unlink(missing_ok=True)
        elif item.is_dir():
            shutil.rmtree(item, ignore_errors=True)
    except Exception as e:
        logger.warning(f"Error removing disk item {item}: {e}")


def cleanup_project_disk_artifacts(
    project_id: str,
    track_id: str | None = None,
    proj: dict[str, Any] | None = None,
) -> None:
    """Safely removes all media files associated with project_id (and unshared track_id)

    from DOWNLOADS_DIR, STEMS_DIR, and OUTPUT_DIR without affecting other projects.
    """
    for item in song_disk_items(project_id, track_id, proj):
        remove_disk_item(item)
