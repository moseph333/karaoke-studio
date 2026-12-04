"""A venue's house music: the songs that play in the room while nobody is singing.

A bar has music on before the first singer, between singers and after the last one. The
host screen plays it (``hooks/useHouseMusic``): it comes up when a song ends, goes down as
the next singer is counted in, and picks up where it left off. This module keeps what it
plays: a list of songs for each room (``show_night`` has the rooms), which the venue's host
keeps on the host screen ("House music"), and a copy of each song's sound on the server.
The list is not part of a night, so "Start a new night" leaves it be.

**A song on the list** is a title, an artist and a length, as a music catalog names it
(``song_search``; the host screen searches with ``POST /api/show/music/search``). Its sound
is found the way a pasted Spotify link's is: ``song_lookup.find_on_youtube`` picks the
YouTube upload of the same recording (same title, artist and length, never a live take or a
cover), and that upload's sound is kept as ``<data dir>/show_music/<video id>.m4a``. Every
copy is brought to one loudness (``LOUDNESS``), so the room's music does not jump from song
to song, and the host's one volume holds for all of them.

**Where a song stands** (``status``) is read from the list and the files, never from memory
alone: ``ready`` when its copy is there, ``fetching`` while a job is getting it, ``failed``
when the last job could not (with why), and ``missing`` when nobody has tried, or the server
restarted while one did. The host screen asks for a ``missing`` one again by itself.

A copy is removed with the last song that uses it. Unlike the copies of karaoke videos
(``show_videos``) these are never pushed out by a size limit: they are the list. The list
itself is what is limited (``MAX_TRACKS`` songs a room). ``SHOW_VIDEO_DOWNLOADS=0`` turns
these copies off with the videos': a server that keeps no copies plays no house music.

One song of the list can be the **closing song**: the host screen plays it from the top
when the night's credits roll.
"""

import json
import logging
import os
import re
import subprocess
import threading
import time
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

import yt_dlp

from backend import config
from backend.project_store import write_text_atomically
from backend.services import show_videos
from backend.services.downloader import refuse_unsuitable
from backend.services.media_links import UnusableLink
from backend.services.song_lookup import SongInfo, SongNotFound, find_on_youtube

logger = logging.getLogger("karaoke_backend")

MUSIC_FILE_NAME = "show_music.json"
AUDIO_DIR_NAME = "show_music"
MAIN_ROOM = "main"
ROOM_PATTERN = r"^[a-z0-9-]{1,32}$"
TRACK_ID_PATTERN = r"^[0-9a-f]{1,32}$"
_VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
# Songs a room's list takes. A copy is about a megabyte a minute, so a full list of
# four-minute songs is under a gigabyte
MAX_TRACKS = 200
# Rooms with a list of their own. Past this, the one whose list was added to longest ago
# makes way (its copies with it), never ``main``
MAX_ROOMS = 50
TITLE_MAX = 200
ARTIST_MAX = 200
# The longest song a list takes, whatever the studio's own limit for a song is
MAX_TRACK_SEC = 20 * 60.0
# The uploads of a song that are tried before it is given up on
MATCH_ATTEMPTS = 3
# What every copy is brought to: EBU R 128 loudness, true peak and loudness range
LOUDNESS = "loudnorm=I=-16:TP=-2:LRA=11"
AUDIO_BITRATE = "128k"
FFMPEG_TIMEOUT_SEC = 300
# The best sound YouTube has, AAC first: it is what the copy is kept as
AUDIO_FORMAT = "ba[acodec^=mp4a]/ba/b"
# What a job's cancel event is registered under, so a host update waits for a running fetch
CANCEL_SUFFIX = "_show_music"
# One fetch at a time: each is a search, a download and an FFmpeg pass
FETCH_SEMAPHORE = threading.Semaphore(1)
FAILED_KEPT = 256

FULL_DETAIL = (
    f"The list holds {MAX_TRACKS} songs, which is as many as it takes. Remove one to add another."
)
NOT_FOUND_DETAIL = "No recording of that song could be found. Look for another version of it."
FETCH_FAILED_DETAIL = "That song could not be fetched. Try again in a moment."

_lock = threading.RLock()
# "<room>/<track id>" -> {"status": "fetching" | "failed", "progress": 0..100, "error": str | None}
_jobs: dict[str, dict[str, Any]] = {}


class ListFull(Exception):
    """The room's list holds MAX_TRACKS songs already."""


def music_file() -> Path:
    return Path(config.DATA_DIR) / MUSIC_FILE_NAME


def audio_dir() -> Path:
    """The folder of kept copies, read on each call (tests give every test its own data folder)."""
    path = Path(config.DATA_DIR) / AUDIO_DIR_NAME
    path.mkdir(parents=True, exist_ok=True)
    return path


def audio_file(video_id: str) -> Path:
    return audio_dir() / f"{video_id}.m4a"


def has_audio(video_id: str | None) -> bool:
    if not video_id:
        return False
    try:
        return audio_file(video_id).stat().st_size > 0
    except OSError:
        return False


def audio_url(video_id: str) -> str:
    return f"/api/show/music/audio/{video_id}"


def job_key(room: str, track_id: str) -> str:
    return f"{room}/{track_id}"


def clean(value: Any, limit: int) -> str:
    """Typed text as it is kept: one line, single spaces, no longer than ``limit``."""
    text = " ".join(value.split()) if isinstance(value, str) else ""
    return text[:limit].strip()


def _same(a: str, b: str) -> bool:
    return a.casefold() == b.casefold()


# --- The list -----------------------------------------------------------------------------


def _track(raw: Any) -> dict[str, Any] | None:
    """A stored song, or None for something that is not one."""
    if not isinstance(raw, dict):
        return None
    track_id = raw.get("id")
    title = clean(raw.get("title"), TITLE_MAX)
    if not isinstance(track_id, str) or not re.fullmatch(TRACK_ID_PATTERN, track_id) or not title:
        return None
    duration = raw.get("duration")
    known = isinstance(duration, int | float) and not isinstance(duration, bool) and duration > 0
    video_id = raw.get("video_id")
    added_at = raw.get("added_at")
    return {
        "id": track_id,
        "title": title,
        "artist": clean(raw.get("artist"), ARTIST_MAX),
        "duration": float(duration) if known else None,
        "video_id": video_id
        if isinstance(video_id, str) and _VIDEO_ID.fullmatch(video_id)
        else None,
        "added_at": added_at if isinstance(added_at, int) and not isinstance(added_at, bool) else 0,
    }


def _read() -> dict[str, dict[str, Any]]:
    """Every room's list, each in the order it was added to, with its closing song. A missing
    file is no lists, and so is one that cannot be read: the room is then quiet, and the next
    song added starts the file again."""
    path = music_file()
    try:
        stored = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        logger.warning(f"Could not read {path.name}, starting the house music lists again: {e}")
        return {}
    raw = stored.get("rooms") if isinstance(stored, dict) else None
    if not isinstance(raw, dict):
        return {}
    rooms: dict[str, dict[str, Any]] = {}
    for name, kept in raw.items():
        if not isinstance(name, str) or not re.fullmatch(ROOM_PATTERN, name):
            continue
        listed = kept.get("tracks") if isinstance(kept, dict) else None
        if not isinstance(listed, list):
            continue
        tracks: list[dict[str, Any]] = []
        seen: set[str] = set()
        for item in listed:
            track = _track(item)
            if track and track["id"] not in seen:
                seen.add(track["id"])
                tracks.append(track)
        if not tracks:
            continue
        closing = kept.get("closing")
        rooms[name] = {
            "tracks": tracks[:MAX_TRACKS],
            "closing": closing if closing in seen else None,
        }
    return rooms


def _write(rooms: dict[str, dict[str, Any]]) -> None:
    """Raises what the disk raised (OSError on a full one), leaving the file as it was."""
    kept = {name: room for name, room in rooms.items() if room["tracks"]}
    text = json.dumps({"version": 1, "rooms": kept}, ensure_ascii=False, indent=1)
    write_text_atomically(music_file(), text)


def _used(rooms: dict[str, dict[str, Any]]) -> set[str]:
    """The videos whose copies some room's list plays."""
    return {t["video_id"] for room in rooms.values() for t in room["tracks"] if t["video_id"]}


def _drop_unused(before: set[str], rooms: dict[str, dict[str, Any]]) -> None:
    """Removes the copies no list plays any more."""
    for video_id in before - _used(rooms):
        audio_file(video_id).unlink(missing_ok=True)


def _public(room: str, track: dict[str, Any]) -> dict[str, Any]:
    """A song as the API gives it: what it is, and where its copy stands."""
    with _lock:
        job = dict(_jobs.get(job_key(room, track["id"])) or {})
    ready = has_audio(track["video_id"])
    if ready:
        state, progress, error = "ready", 100, None
    elif job:
        state, progress, error = job["status"], job.get("progress", 0), job.get("error")
    else:
        state, progress, error = "missing", 0, None
    return {
        "id": track["id"],
        "title": track["title"],
        "artist": track["artist"],
        "duration": track["duration"],
        "added_at": track["added_at"],
        "status": state,
        "progress": progress,
        "error": error,
        "url": audio_url(track["video_id"]) if ready else None,
    }


def listing(room: str = MAIN_ROOM) -> dict[str, Any]:
    """The room's songs in the order they were added (``tracks``, each with its ``status``
    and, once ``ready``, the ``url`` to play), and the id of its ``closing`` song or None."""
    with _lock:
        kept = _read().get(room) or {"tracks": [], "closing": None}
    return {
        "tracks": [_public(room, track) for track in kept["tracks"]],
        "closing": kept["closing"],
    }


def find(track_id: str, room: str = MAIN_ROOM) -> dict[str, Any] | None:
    """The stored song with that id on the room's list, or None."""
    with _lock:
        kept = _read().get(room)
    return next((t for t in kept["tracks"] if t["id"] == track_id), None) if kept else None


def listed(room: str = MAIN_ROOM) -> list[tuple[str, str]]:
    """The room's songs as (title, artist), for a search to say which it already has."""
    with _lock:
        kept = _read().get(room)
    return [(t["title"], t["artist"]) for t in kept["tracks"]] if kept else []


def on_list(songs: list[tuple[str, str]], title: str, artist: str) -> bool:
    return any(_same(t, title) and _same(a, artist) for t, a in songs)


def add(
    title: str, artist: str, duration: float | None = None, room: str = MAIN_ROOM
) -> dict[str, Any]:
    """Puts a song on the room's list and returns it as stored; its copy is still to fetch
    (``claim_fetch``, ``run_fetch``). A song that is on the list already (the same title and
    artist) is returned as it is. Raises ValueError for a song without a title or one longer
    than MAX_TRACK_SEC, ListFull when the list has no room, and OSError when the disk refuses
    the write."""
    title = clean(title, TITLE_MAX)
    artist = clean(artist, ARTIST_MAX)
    if not title:
        raise ValueError("a song needs a title")
    if duration is not None and not 0 < duration <= MAX_TRACK_SEC:
        raise ValueError("a song needs a length a song has")
    with _lock:
        rooms = _read()
        kept = rooms.get(room) or {"tracks": [], "closing": None}
        same = next(
            (t for t in kept["tracks"] if _same(t["title"], title) and _same(t["artist"], artist)),
            None,
        )
        if same:
            return same
        if len(kept["tracks"]) >= MAX_TRACKS:
            raise ListFull()
        before = _used(rooms)
        if room not in rooms and len(rooms) >= MAX_ROOMS:
            idle = [name for name in rooms if name != MAIN_ROOM]
            if idle:
                oldest = min(
                    idle, key=lambda name: max(t["added_at"] for t in rooms[name]["tracks"])
                )
                del rooms[oldest]
        track = {
            "id": uuid.uuid4().hex[:12],
            "title": title,
            "artist": artist,
            "duration": float(duration) if duration else None,
            "video_id": None,
            "added_at": int(time.time()),
        }
        rooms[room] = {"tracks": [*kept["tracks"], track], "closing": kept["closing"]}
        _write(rooms)
        _drop_unused(before, rooms)
        return track


def remove(track_id: str, room: str = MAIN_ROOM) -> bool:
    """Takes a song off the room's list, and its copy with it unless another song plays it;
    False when the list has no song with that id. A closing song that is removed leaves the
    room without one. Raises OSError when the disk refuses the write."""
    with _lock:
        rooms = _read()
        kept = rooms.get(room)
        if not kept or all(t["id"] != track_id for t in kept["tracks"]):
            return False
        before = _used(rooms)
        rooms[room] = {
            "tracks": [t for t in kept["tracks"] if t["id"] != track_id],
            "closing": None if kept["closing"] == track_id else kept["closing"],
        }
        _write(rooms)
        _drop_unused(before, rooms)
        _jobs.pop(job_key(room, track_id), None)
        return True


def set_closing(track_id: str | None, room: str = MAIN_ROOM) -> bool:
    """Makes a song of the room's list its closing song, or with None leaves the room
    without one; False when the list has no song with that id. Raises OSError when the disk
    refuses the write."""
    with _lock:
        rooms = _read()
        kept = rooms.get(room)
        if track_id is None:
            if kept and kept["closing"] is not None:
                kept["closing"] = None
                _write(rooms)
            return True
        if not kept or all(t["id"] != track_id for t in kept["tracks"]):
            return False
        if kept["closing"] != track_id:
            kept["closing"] = track_id
            _write(rooms)
        return True


# --- A song's copy ------------------------------------------------------------------------


def claim_fetch(room: str, track_id: str) -> bool:
    """Marks the song as being fetched. False when it has its copy or a fetch already runs,
    so two requests for one song start one job."""
    key = job_key(room, track_id)
    with _lock:
        track = find(track_id, room)
        if track is None or has_audio(track["video_id"]):
            return False
        if (_jobs.get(key) or {}).get("status") == "fetching":
            return False
        _jobs[key] = {"status": "fetching", "progress": 0, "error": None}
        return True


def _set_progress(key: str, percent: float) -> None:
    with _lock:
        job = _jobs.get(key)
        if job and job.get("status") == "fetching":
            job["progress"] = max(job.get("progress", 0), min(99, int(percent)))


def _note_failed(key: str, error: str) -> None:
    """Remembers why a fetch failed, for the host screen to show. Only the newest
    FAILED_KEPT are kept."""
    with _lock:
        _jobs.pop(key, None)
        failed = [name for name, job in _jobs.items() if job.get("status") == "failed"]
        for oldest in failed[: max(0, len(failed) - FAILED_KEPT + 1)]:
            del _jobs[oldest]
        _jobs[key] = {"status": "failed", "progress": 0, "error": error}


def _remove_partials(video_id: str) -> None:
    for leftover in audio_dir().glob(f"{video_id}.fetch.*"):
        leftover.unlink(missing_ok=True)


def level(source: Path, target: Path) -> None:
    """Writes ``source``'s sound to ``target`` as AAC at the one loudness every copy has.
    Raises RuntimeError when FFmpeg fails or takes longer than FFMPEG_TIMEOUT_SEC."""
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        str(source),
        "-vn",
        "-af",
        LOUDNESS,
        # loudnorm works at 192 kHz and would leave the file there
        "-ar",
        "44100",
        "-ac",
        "2",
        "-c:a",
        "aac",
        "-b:a",
        AUDIO_BITRATE,
        "-movflags",
        "+faststart",
        str(target),
    ]
    try:
        done = subprocess.run(cmd, capture_output=True, text=True, timeout=FFMPEG_TIMEOUT_SEC)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise RuntimeError(f"FFmpeg could not be run on {source.name}: {e}") from e
    if done.returncode != 0 or not target.is_file() or target.stat().st_size == 0:
        raise RuntimeError(f"FFmpeg failed on {source.name}: {(done.stderr or '').strip()[-400:]}")


def download_audio(video_id: str, on_progress: Callable[[float], None]) -> Path:
    """Downloads the video's sound, brings it to the list's loudness and returns the finished
    file, which the caller moves into place. Raises UnusableLink for a live stream or a
    recording over the studio's length limit, RuntimeError when no YouTube client could
    download it or FFmpeg could not read it."""
    folder = audio_dir()
    target = folder / f"{video_id}.fetch.m4a"

    def hook(event: dict[str, Any]) -> None:
        total = event.get("total_bytes") or event.get("total_bytes_estimate")
        if event.get("status") == "downloading" and total:
            # The download is most of the wait; FFmpeg's pass is the rest
            on_progress(90.0 * float(event.get("downloaded_bytes") or 0) / float(total))

    options: dict[str, Any] = {
        "format": AUDIO_FORMAT,
        "outtmpl": str(folder / f"{video_id}.fetch.src.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        # Checked on the metadata, before anything downloads
        "match_filter": refuse_unsuitable,
        "progress_hooks": [hook],
    }
    errors: list[str] = []
    for clients in show_videos.CLIENT_PROFILES:
        if clients is None:
            options.pop("extractor_args", None)
        else:
            options["extractor_args"] = {"youtube": {"player_client": clients}}
        try:
            with yt_dlp.YoutubeDL(options) as ydl:
                ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=True)
        except UnusableLink:
            raise
        except Exception as exc:
            errors.append(f"{clients or 'default clients'}: {exc}")
            _remove_partials(video_id)
            continue
        sources = [
            path
            for path in folder.glob(f"{video_id}.fetch.src.*")
            if path.suffix != ".part" and path.stat().st_size > 0
        ]
        if not sources:
            errors.append(f"{clients or 'default clients'}: no sound was written")
            _remove_partials(video_id)
            continue
        on_progress(92.0)
        level(sources[0], target)
        return target
    raise RuntimeError(f"Could not download {video_id}: {'; '.join(errors)}")


def _candidates(track: dict[str, Any], search: Callable[..., list[dict[str, Any]]]) -> list[str]:
    """The uploads to try for a song, best first: the one matched before (its copy is gone),
    then the uploads of the same recording YouTube lists now. Raises SongNotFound when
    YouTube lists none and RuntimeError when it does not answer."""
    known = [track["video_id"]] if track["video_id"] else []
    info = SongInfo(
        title=track["title"],
        artists=[track["artist"]] if track["artist"] else [],
        duration=track["duration"],
    )
    try:
        found = [str(match.get("id") or "") for match in find_on_youtube(info, search)]
    except (SongNotFound, RuntimeError):
        if not known:
            raise
        found = []
    ids = [vid for vid in [*known, *found] if _VIDEO_ID.fullmatch(vid)]
    return list(dict.fromkeys(ids))[:MATCH_ATTEMPTS]


def _matched(room: str, track_id: str, video_id: str) -> None:
    """Writes down the upload a song's copy came from. A song that was removed while its
    copy was fetched leaves no copy behind."""
    with _lock:
        rooms = _read()
        kept = rooms.get(room)
        track = next((t for t in kept["tracks"] if t["id"] == track_id), None) if kept else None
        if track is None:
            if video_id not in _used(rooms):
                audio_file(video_id).unlink(missing_ok=True)
            return
        if track["video_id"] != video_id:
            before = _used(rooms)
            track["video_id"] = video_id
            _write(rooms)
            _drop_unused(before, rooms)


def fetch(room: str, track_id: str, search: Callable[..., list[dict[str, Any]]]) -> None:
    """Finds the song's recording and keeps its copy. Raises SongNotFound when no upload of
    the recording is found or none could be downloaded, RuntimeError when YouTube does not
    answer."""
    key = job_key(room, track_id)
    track = find(track_id, room)
    if track is None or has_audio(track["video_id"]):
        return
    try:
        candidates = _candidates(track, search)
    except SongNotFound as e:
        # The lookup's own words are for somebody pasting a link in the studio
        raise SongNotFound(NOT_FOUND_DETAIL) from e
    refused: str | None = None
    for video_id in candidates:
        if not has_audio(video_id):
            try:
                finished = download_audio(video_id, lambda pct: _set_progress(key, pct))
                os.replace(finished, audio_file(video_id))
            except UnusableLink as e:
                refused = str(e)
                continue
            except Exception as e:
                logger.warning(f"House music: {video_id} for {track['title']!r} failed: {e}")
                continue
            finally:
                _remove_partials(video_id)
        _matched(room, track_id, video_id)
        return
    raise SongNotFound(refused or NOT_FOUND_DETAIL)


def run_fetch(key: str) -> None:
    """The background job behind adding a song and ``POST /api/show/music/{id}/fetch``. The
    route claimed the fetch and registered its cancel event; this releases both."""
    import backend.main as main_mod
    from backend.background_jobs import release_cancel_event

    room, _, track_id = key.partition("/")
    cancel_key = f"{key}{CANCEL_SUFFIX}"
    event = main_mod.active_cancellations.get(cancel_key)
    try:
        with FETCH_SEMAPHORE:
            fetch(room, track_id, main_mod.downloader.search_tracks_or_raise)
        with _lock:
            _jobs.pop(key, None)
    except SongNotFound as e:
        _note_failed(key, str(e))
    except Exception:
        logger.exception(f"Fetching house music {key} failed")
        _note_failed(key, FETCH_FAILED_DETAIL)
    finally:
        if event is not None:
            release_cancel_event(main_mod.active_cancellations, cancel_key, event)


def reset() -> None:
    """Forgets jobs (between tests)."""
    with _lock:
        _jobs.clear()
