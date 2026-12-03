"""What a venue's shows have sung: every song of every night, written down as it ends.

A night's queue is the host screen's, and "Start a new night" empties it. What was sung
would go with it, and a venue wants it back: a regular asks for "the one I did last week",
and the host wants to know how last Friday went. So each song is written down here the
moment the host screen's save says it was sung (``show_night.save`` calls ``record``), with
its singer and when. Songs are kept in **nights**, a list a room (``show_night`` has the
rooms): the venue's host screen is in ``main``, and a show somebody runs at home keeps a
history of its own.

What is asked of it:

- ``nights``: the room's nights, the latest first, each with when it was and how many songs
  and singers it had; ``night`` gives one night's songs in the order they were sung.
- ``singers``: everybody who has sung in the room, the latest first, for the host screen to
  offer a name as it is typed. ``singer_songs``: what one of them sang, each song once, the
  latest first, so the host adds a regular's usual without looking for it.
- ``remove_night``: a night is taken out (one that was a trial, or that somebody asks not to
  be kept).

**What counts as sung** (``show_night.save`` decides, ``record`` writes):

- An entry that was waiting or on stage and is now done is a song sung (``sung``). An entry
  can be sung more than once (a singer goes again): each time is written down.
- An entry first seen already done (``found``) was sung while the server could not be
  reached. It is written down unless the room's history already has that entry: a queue
  saved a second time counts nothing twice.
- An entry that was done and waits again within ``UNDO_SEC`` (``undone``) was ended by
  mistake and put back: what was written down a moment ago is taken out. Later than that
  the singer is going again, and the song they sang stays.

**What is a night.** Songs join the latest night while the host screen's night is the same
one (``show_night``'s ``night`` id, which "Start a new night" replaces) and its last song is
less than ``NIGHT_GAP_SEC`` old. A host who never starts a new night still gets one night an
evening.

The file (``<data dir>/show_history.json``) is read on every call and written atomically;
nothing is kept in memory. A room keeps its latest ``MAX_NIGHTS`` nights, a night
``MAX_SONGS`` songs, and the file ``MAX_ROOMS`` rooms: past that the room sung in longest
ago makes way, never ``main``.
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

from backend import config
from backend.project_store import write_text_atomically
from backend.services.show_requests import clean

logger = logging.getLogger("karaoke_backend")

HISTORY_FILE_NAME = "show_history.json"
MAIN_ROOM = "main"
ROOM_PATTERN = r"^[a-z0-9-]{1,32}$"
NIGHT_ID_PATTERN = r"^[0-9a-f]{1,32}$"
MAX_ROOMS = 50
MAX_NIGHTS = 200
MAX_SONGS = 500
# A song joins the latest night only while that night's last song is younger than this
NIGHT_GAP_SEC = 12 * 3600
# A song ended and put back within this long was ended by mistake (the host screen offers
# Undo for ten seconds, and saves a moment after)
UNDO_SEC = 20
# How many names the host screen is given to offer, and how many of one singer's songs
SINGERS_LISTED = 500
SONGS_LISTED = 30
SINGER_MAX = 40
TITLE_MAX = 60
TEXT_MAX = 300
DEFAULT_TITLE = "Karaoke night"

_lock = threading.RLock()


def history_file() -> Path:
    return Path(config.DATA_DIR) / HISTORY_FILE_NAME


def singer_key(name: Any) -> str:
    """What makes two names one singer: the name, whatever its capitals and spacing (the
    rule the queue takes turns by)."""
    return clean(name, SINGER_MAX).casefold()


# --- The file -----------------------------------------------------------------------------


def _moment(value: Any) -> int | None:
    if isinstance(value, bool) or not isinstance(value, int | float) or value <= 0:
        return None
    return int(value)


def _song(raw: Any) -> dict[str, Any] | None:
    """A stored song as this module keeps it, or None for something that is not one."""
    if not isinstance(raw, dict):
        return None
    singer = clean(raw.get("singer"), SINGER_MAX)
    title = clean(raw.get("title"), TEXT_MAX)
    at = _moment(raw.get("at"))
    kind = raw.get("kind")
    song_id = raw.get("song")
    if not singer or not title or at is None or kind not in ("library", "youtube"):
        return None
    if not isinstance(song_id, str) or not song_id:
        return None
    duration = raw.get("duration")
    return {
        "entry": raw["entry"] if isinstance(raw.get("entry"), str) else "",
        "singer": singer,
        "at": at,
        "kind": kind,
        "song": song_id,
        "title": title,
        "artist": clean(raw.get("artist"), TEXT_MAX),
        "duration": (
            duration
            if isinstance(duration, int | float) and not isinstance(duration, bool) and duration > 0
            else None
        ),
    }


def _night(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    night_id = raw.get("id")
    if not isinstance(night_id, str) or not re.fullmatch(NIGHT_ID_PATTERN, night_id):
        return None
    songs = [song for song in map(_song, raw.get("songs") or []) if song][:MAX_SONGS]
    if not songs:
        return None
    return {
        "id": night_id,
        "night": raw["night"] if isinstance(raw.get("night"), str) else "",
        "title": clean(raw.get("title"), TITLE_MAX) or DEFAULT_TITLE,
        "songs": songs,
    }


def _read() -> dict[str, list[dict[str, Any]]]:
    """Every room's nights, the earliest first. A file that cannot be read is no history."""
    path = history_file()
    try:
        stored: Any = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        logger.warning(f"Could not read {path.name}, starting the shows' history again: {e}")
        return {}
    rooms = stored.get("rooms") if isinstance(stored, dict) else None
    kept: dict[str, list[dict[str, Any]]] = {}
    for name, raw in rooms.items() if isinstance(rooms, dict) else ():
        if not isinstance(name, str) or not re.fullmatch(ROOM_PATTERN, name):
            continue
        listed = raw.get("nights") if isinstance(raw, dict) else None
        nights = [night for night in map(_night, listed or []) if night]
        if nights:
            kept[name] = nights[-MAX_NIGHTS:]
    return kept


def _last_at(nights: list[dict[str, Any]]) -> int:
    return max((night["songs"][-1]["at"] for night in nights), default=0)


def _write(rooms: dict[str, list[dict[str, Any]]]) -> None:
    rooms = {name: nights[-MAX_NIGHTS:] for name, nights in rooms.items() if nights}
    while len(rooms) > MAX_ROOMS:
        # The room sung in longest ago makes way
        idle = [name for name in rooms if name != MAIN_ROOM]
        del rooms[min(idle, key=lambda name: _last_at(rooms[name]))]
    text = json.dumps(
        {"version": 1, "rooms": {name: {"nights": nights} for name, nights in rooms.items()}},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    write_text_atomically(history_file(), text)


# --- Writing a song down --------------------------------------------------------------------


def _as_song(entry: dict[str, Any], at: int) -> dict[str, Any] | None:
    """A queue entry as a song sung at ``at``, or None for one that names no song."""
    source = entry.get("source") if isinstance(entry, dict) else None
    if not isinstance(source, dict):
        return None
    kind = source.get("kind")
    return _song(
        {
            "entry": entry.get("id"),
            "singer": entry.get("singer"),
            "at": at,
            "kind": kind,
            "song": source.get("projectId" if kind == "library" else "videoId"),
            "title": source.get("title"),
            "artist": source.get("artist"),
            "duration": source.get("duration"),
        }
    )


def record(
    room: str,
    night_id: str,
    title: str,
    *,
    sung: list[dict[str, Any]] | None = None,
    found: list[dict[str, Any]] | None = None,
    undone: list[str] | None = None,
) -> None:
    """Writes down what a save of the room's night says of its songs: the queue entries
    ``sung`` since the save before, the ones ``found`` already sung (kept only when the room
    has no song of that entry yet), and the ids of the ones ``undone``, put back in the line
    a moment after they ended. Never raises: a night's queue is saved whether or not its
    history can be."""
    if not sung and not found and not undone:
        return
    try:
        with _lock:
            rooms = _read()
            nights = rooms.get(room, [])
            now = int(time.time())
            changed = False

            latest = nights[-1] if nights else None
            for entry_id in undone or ():
                if latest is None:
                    break
                songs = latest["songs"]
                at = next(
                    (i for i in range(len(songs) - 1, -1, -1) if songs[i]["entry"] == entry_id),
                    None,
                )
                if at is not None and now - songs[at]["at"] <= UNDO_SEC:
                    del songs[at]
                    changed = True
            if latest is not None and not latest["songs"]:
                nights.pop()

            known = {song["entry"] for night in nights for song in night["songs"]}
            new = [song for song in (_as_song(entry, now) for entry in sung or ()) if song]
            new += [
                song
                for song in (_as_song(entry, now) for entry in found or ())
                if song and song["entry"] not in known
            ]
            if new:
                latest = nights[-1] if nights else None
                goes_on = (
                    latest is not None
                    and latest["night"] == night_id
                    and now - latest["songs"][-1]["at"] < NIGHT_GAP_SEC
                )
                if not goes_on:
                    latest = {"id": uuid.uuid4().hex[:12], "night": night_id, "songs": []}
                    nights.append(latest)
                latest["title"] = clean(title, TITLE_MAX) or DEFAULT_TITLE
                latest["songs"] = [*latest["songs"], *new][:MAX_SONGS]
                changed = True

            if changed:
                rooms[room] = nights
                _write(rooms)
    except OSError as e:
        logger.warning(f"Could not write down what the show in {room} sang: {e}")


# --- Reading it back ------------------------------------------------------------------------


def _summary(night: dict[str, Any]) -> dict[str, Any]:
    songs = night["songs"]
    return {
        "id": night["id"],
        "title": night["title"],
        "started_at": songs[0]["at"],
        "ended_at": songs[-1]["at"],
        "songs": len(songs),
        "singers": len({singer_key(song["singer"]) for song in songs}),
    }


def _latest_first(found: Any) -> list[dict[str, Any]]:
    """By ``last_at``, the latest first; of two written down in the same second, the one
    written down last."""
    listed = list(found)
    # A sort keeps the order of equals, so the later of two is put first beforehand
    listed.reverse()
    listed.sort(key=lambda entry: entry["last_at"], reverse=True)
    return listed


def nights(room: str = MAIN_ROOM) -> list[dict[str, Any]]:
    """The room's nights, the latest first: each has an ``id``, the night's ``title``, when
    its first and last songs ended (``started_at``, ``ended_at``, seconds since 1970) and how
    many ``songs`` and ``singers`` it had."""
    with _lock:
        kept = _read().get(room, [])
    return [_summary(night) for night in reversed(kept)]


def night(night_id: str, room: str = MAIN_ROOM) -> dict[str, Any] | None:
    """One night with its songs in the order they were sung: each a ``singer``, the song's
    ``title`` and ``artist``, its ``kind`` and when it ended (``at``). None for a night the
    room does not have."""
    with _lock:
        kept = _read().get(room, [])
    for found in kept:
        if found["id"] == night_id:
            return {
                **_summary(found),
                "songs": [
                    {
                        "singer": song["singer"],
                        "title": song["title"],
                        "artist": song["artist"],
                        "kind": song["kind"],
                        "at": song["at"],
                    }
                    for song in found["songs"]
                ],
            }
    return None


def singers(room: str = MAIN_ROOM) -> list[dict[str, Any]]:
    """Everybody who has sung in the room, whoever sang last first: the ``name`` as it was
    last written, how many ``songs`` they have sung and when the last one ended
    (``last_at``). At most SINGERS_LISTED of them."""
    with _lock:
        kept = _read().get(room, [])
    found: dict[str, dict[str, Any]] = {}
    for one in kept:
        for song in one["songs"]:
            key = singer_key(song["singer"])
            entry = found.setdefault(key, {"name": song["singer"], "songs": 0, "last_at": 0})
            entry["songs"] += 1
            if song["at"] >= entry["last_at"]:
                entry["name"] = song["singer"]
                entry["last_at"] = song["at"]
    return _latest_first(found.values())[:SINGERS_LISTED]


def singer_songs(name: str, room: str = MAIN_ROOM) -> dict[str, Any]:
    """What a singer has sung in the room, each song once, the one sung last first: the
    ``singer`` as last written ("" for somebody who has not sung here) and ``songs``, each
    the song as a queue entry holds it (``source``), how many ``times`` they sang it and when
    last (``last_at``). At most SONGS_LISTED songs."""
    wanted = singer_key(name)
    with _lock:
        kept = _read().get(room, [])
    written = ""
    found: dict[tuple[str, str], dict[str, Any]] = {}
    for one in kept:
        for song in one["songs"]:
            if not wanted or singer_key(song["singer"]) != wanted:
                continue
            written = song["singer"]
            source = {
                "kind": song["kind"],
                "projectId" if song["kind"] == "library" else "videoId": song["song"],
                "title": song["title"],
                "artist": song["artist"],
                **({"duration": song["duration"]} if song["duration"] else {}),
            }
            entry = found.setdefault((song["kind"], song["song"]), {"times": 0})
            # The latest telling of the song is the one kept
            entry.update(source=source, times=entry["times"] + 1, last_at=song["at"])
    return {"singer": written, "songs": _latest_first(found.values())[:SONGS_LISTED]}


def remove_night(night_id: str, room: str = MAIN_ROOM) -> bool:
    """Takes a night out of the room's history. False when the room has no such night.
    Raises OSError when the disk refuses the write."""
    with _lock:
        rooms = _read()
        kept = rooms.get(room, [])
        left = [one for one in kept if one["id"] != night_id]
        if len(left) == len(kept):
            return False
        rooms[room] = left
        _write(rooms)
        return True
