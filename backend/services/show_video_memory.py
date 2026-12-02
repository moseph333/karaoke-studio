"""What this studio remembers of the karaoke videos its shows have used: how often each was
sung to here and when last, and whether a host liked or disliked it.

A song has a dozen karaoke uploads and a venue finds out which ones are good the hard way,
with a singer on stage. Two things are kept so it finds out once. Every video a singer has
sung to is counted (``played``, called when a night's queue is saved with a song newly
sung), so a search can say "Sung here 3 times". And a host marks a video (``mark``): a liked
one is listed first the next time the song is searched for, a disliked one is listed last on
the host screen and is not shown to guests at all. One person decides for the room, so the
marks are a like and a dislike that do something, not votes to be counted.

It is one memory for the whole studio, not one a room: a venue has one. It lives in
``<data dir>/show_video_memory.json``, read on every call and written atomically; nothing is
kept in memory. It holds MAX_VIDEOS videos. Past that the unmarked ones sung longest ago
make way; marks are never dropped, and a new one is refused once there are MAX_MARKS.
"""

import json
import logging
import threading
import time
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from backend import config
from backend.project_store import write_text_atomically

logger = logging.getLogger("karaoke_backend")

MEMORY_FILE_NAME = "show_video_memory.json"
MAX_VIDEOS = 5000
MAX_MARKS = 2000
MARKS = ("like", "dislike")
TEXT_MAX = 300
FULL_DETAIL = "This studio has marked as many videos as it can keep. Take a mark off another first."

_lock = threading.RLock()


class MarksFull(Exception):
    """MAX_MARKS videos are marked already."""


def memory_file() -> Path:
    return Path(config.DATA_DIR) / MEMORY_FILE_NAME


def _text(value: Any) -> str:
    return " ".join(str(value or "").split())[:TEXT_MAX]


def _entry(raw: Any) -> dict[str, Any] | None:
    """A stored video as this module keeps it, or None for one that is not one."""
    if not isinstance(raw, dict):
        return None
    plays = raw.get("plays")
    last = raw.get("last_played")
    mark = raw.get("mark")
    entry = {
        "title": _text(raw.get("title")),
        "channel": _text(raw.get("channel")),
        "plays": plays
        if isinstance(plays, int) and not isinstance(plays, bool) and plays > 0
        else 0,
        "last_played": int(last) if isinstance(last, int | float) and last > 0 else None,
        "mark": mark if mark in MARKS else None,
    }
    return entry if entry["plays"] or entry["mark"] else None


def _read() -> dict[str, dict[str, Any]]:
    path = memory_file()
    try:
        stored: Any = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        logger.warning(f"Could not read {path.name}, starting the videos' memory again: {e}")
        return {}
    videos = stored.get("videos") if isinstance(stored, dict) else None
    kept: dict[str, dict[str, Any]] = {}
    for video_id, raw in videos.items() if isinstance(videos, dict) else ():
        entry = _entry(raw)
        if isinstance(video_id, str) and entry:
            kept[video_id] = entry
    return kept


def _write(videos: dict[str, dict[str, Any]]) -> None:
    if len(videos) > MAX_VIDEOS:
        # The unmarked ones sung longest ago make way
        unmarked = sorted(
            (video_id for video_id, entry in videos.items() if not entry["mark"]),
            key=lambda video_id: videos[video_id]["last_played"] or 0,
        )
        for video_id in unmarked[: len(videos) - MAX_VIDEOS]:
            del videos[video_id]
    write_text_atomically(memory_file(), json.dumps({"version": 1, "videos": videos}))


def _known(entry: dict[str, Any]) -> dict[str, Any]:
    """What a search says of a video: nothing of its title, which the search has."""
    return {"plays": entry["plays"], "last_played": entry["last_played"], "mark": entry["mark"]}


def known(video_ids: Iterable[str]) -> dict[str, dict[str, Any]]:
    """What is remembered of each of these videos, by its id: ``plays`` (how often it was
    sung to here), ``last_played`` (when last, in seconds since 1970, or None) and ``mark``
    ("like", "dislike" or None). A video nothing is remembered of is left out."""
    with _lock:
        videos = _read()
    return {video_id: _known(videos[video_id]) for video_id in video_ids if video_id in videos}


def played(video_id: str, title: str = "", channel: str = "") -> None:
    """Somebody has sung to this video here. Never raises: a night's queue is saved whether
    or not this can be written down."""
    try:
        with _lock:
            videos = _read()
            entry = videos.get(video_id) or {
                "title": "",
                "channel": "",
                "plays": 0,
                "last_played": None,
                "mark": None,
            }
            entry["title"] = _text(title) or entry["title"]
            entry["channel"] = _text(channel) or entry["channel"]
            entry["plays"] += 1
            entry["last_played"] = int(time.time())
            videos[video_id] = entry
            _write(videos)
    except OSError as e:
        logger.warning(f"Could not write down that show video {video_id} was sung to: {e}")


def mark(
    video_id: str, mark: str | None, title: str = "", channel: str = ""
) -> dict[str, Any] | None:
    """Likes or dislikes the video for this studio, or takes its mark off (None). Answers
    what is now remembered of it, None when that is nothing. Raises MarksFull for one mark
    too many, ValueError for a mark that is neither, and OSError when the disk refuses."""
    if mark is not None and mark not in MARKS:
        raise ValueError(f"not a mark: {mark!r}")
    with _lock:
        videos = _read()
        entry = videos.get(video_id)
        if entry is None:
            if mark is None:
                return None
            entry = {"title": "", "channel": "", "plays": 0, "last_played": None, "mark": None}
        marked = sum(1 for other in videos.values() if other["mark"])
        if mark and not entry["mark"] and marked >= MAX_MARKS:
            raise MarksFull()
        entry["mark"] = mark
        entry["title"] = _text(title) or entry["title"]
        entry["channel"] = _text(channel) or entry["channel"]
        if entry["plays"] or entry["mark"]:
            videos[video_id] = entry
        else:
            videos.pop(video_id, None)
        _write(videos)
        return _known(entry) if video_id in videos else None
