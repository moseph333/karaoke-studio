"""Loved songs: a guest's heart for somebody else's song at a show, kept for good.

A cheer (``services/show_cheers``) is for the moment and is gone once the stage window has
drawn it. A love is kept: a guest taps **Love this song** on their phone while somebody else
sings, and

- **the singer** is told how many people loved it: on their phone while it is on, and beside
  each song of their setlist afterwards. Never who: a love carries no name;
- **the guest** finds the songs they loved on their phone, tonight's and other nights', with
  who sang them (they heard it, and the line showed it to them);
- **the host** reads the songs loved most in the show's stats (``services/show_stats``).

A love is for one singing of one queue entry: the room it was in and the entry's id, which
the host screen makes unique (``utils/showQueue.newEntryId``) and the history keeps
(``services/show_history``). An encore reuses the entry's id, so its loves add to the first
singing's, as the crowd's cheers and applause do on the host screen. Only the song on stage
can be loved, and not by the phone that signed it up: its singer is not asked to love their
own song. A phone loves a song once; it can take its love back, then and later.

A phone is kept as a hash of the name it gives itself (``show_history.phone_key``), the way
the history keeps whose sign-up a song was. A phone names itself, so one person can love a
song from many made-up names: what holds them is the address limits in ``routers/show.py``.
The counts are for fun, not for prizes.

The file (``<data dir>/show_loves.json``, through ``services/show_files``) is read on every
call and written atomically; nothing is kept in memory. A room keeps the MAX_SONGS songs loved
most lately, a song MAX_PHONES phones, and the file MAX_ROOMS rooms: past that the room loved
in longest ago makes way, never ``main``.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
from pathlib import Path
from typing import Any

from backend import config
from backend.services import show_files, show_history

logger = logging.getLogger("karaoke_backend")

LOVES_FILE_NAME = "show_loves.json"
MAIN_ROOM = "main"
ROOM_PATTERN = r"^[a-z0-9-]{1,32}$"
ENTRY_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"
PHONE_PATTERN = r"^[0-9a-f]{16}$"
LOVE_ID_PATTERN = r"^[0-9a-f]{16}$"
MAX_ROOMS = 50
MAX_SONGS = 5000
MAX_PHONES = 1000
# How many of a phone's loved songs it is shown, the latest sung first
PHONE_LISTED = 50

_lock = threading.RLock()


def loves_file() -> Path:
    return Path(config.DATA_DIR) / LOVES_FILE_NAME


def love_id(entry: str) -> str:
    """What a phone's list names a loved song by, to take the love back: a hash of the entry,
    so the list hands out no queue entry's id (those are what a phone's own songs are taken
    back and changed by)."""
    return hashlib.sha256(entry.encode("utf-8")).hexdigest()[:16]


# --- The file -----------------------------------------------------------------------------


def _song(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    phones = raw.get("phones")
    kept = list(
        dict.fromkeys(
            phone
            for phone in (phones if isinstance(phones, list) else ())
            if isinstance(phone, str) and re.fullmatch(PHONE_PATTERN, phone)
        )
    )[-MAX_PHONES:]
    at = raw.get("at")
    if not kept or isinstance(at, bool) or not isinstance(at, int | float) or at <= 0:
        return None
    return {"phones": kept, "at": int(at)}


def _read() -> dict[str, dict[str, dict[str, Any]]]:
    """Every room's loved songs, by entry id. A file that cannot be read is read from its
    backup, and holds no loves when that cannot be read either (``show_files.read``)."""
    stored: Any = show_files.read(loves_file())
    rooms = stored.get("rooms") if isinstance(stored, dict) else None
    kept: dict[str, dict[str, dict[str, Any]]] = {}
    for name, raw in rooms.items() if isinstance(rooms, dict) else ():
        if not isinstance(name, str) or not re.fullmatch(ROOM_PATTERN, name):
            continue
        songs = raw.get("songs") if isinstance(raw, dict) else None
        room: dict[str, dict[str, Any]] = {}
        for entry, value in songs.items() if isinstance(songs, dict) else ():
            song = _song(value)
            if isinstance(entry, str) and re.fullmatch(ENTRY_PATTERN, entry) and song:
                room[entry] = song
        if room:
            kept[name] = room
    return kept


def _last_at(songs: dict[str, dict[str, Any]]) -> int:
    return max((song["at"] for song in songs.values()), default=0)


def _write(rooms: dict[str, dict[str, dict[str, Any]]]) -> None:
    kept: dict[str, dict[str, dict[str, Any]]] = {}
    for name, songs in rooms.items():
        if not songs:
            continue
        if len(songs) > MAX_SONGS:
            # The songs loved longest ago make way
            latest = sorted(songs.items(), key=lambda item: item[1]["at"])[-MAX_SONGS:]
            songs = dict(latest)
        kept[name] = songs
    while len(kept) > MAX_ROOMS:
        idle = [name for name in kept if name != MAIN_ROOM]
        del kept[min(idle, key=lambda name: _last_at(kept[name]))]
    text = json.dumps(
        {"version": 1, "rooms": {name: {"songs": songs} for name, songs in kept.items()}},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    show_files.write(loves_file(), text)


# --- Loving a song ------------------------------------------------------------------------


def love(room: str, entry: str, device: str, loved: bool = True) -> int:
    """This phone loves the queue entry (``loved``), or takes its love back. Answers how many
    phones love it now. Raises OSError when the file could not be written."""
    phone = show_history.phone_key(device)
    if not phone or not re.fullmatch(ENTRY_PATTERN, entry or ""):
        return count(room, entry)
    with _lock:
        rooms = _read()
        songs = rooms.setdefault(room, {})
        song = songs.get(entry)
        phones = list(song["phones"]) if song else []
        if loved == (phone in phones):
            return len(phones)
        if loved:
            phones = [*phones, phone][-MAX_PHONES:]
        else:
            phones.remove(phone)
        if phones:
            songs[entry] = {"phones": phones, "at": int(time.time())}
        else:
            songs.pop(entry, None)
        _write(rooms)
        return len(phones)


def count(room: str, entry: str) -> int:
    """How many phones love the queue entry."""
    with _lock:
        song = _read().get(room, {}).get(entry or "")
    return len(song["phones"]) if song else 0


def loves(room: str, entry: str, device: str) -> tuple[int, bool]:
    """How many phones love the queue entry, and whether this phone is one of them."""
    phone = show_history.phone_key(device)
    with _lock:
        song = _read().get(room, {}).get(entry or "")
    phones = song["phones"] if song else []
    return len(phones), bool(phone) and phone in phones


def counts(room: str | None = None) -> dict[tuple[str, str], int]:
    """How many phones love each loved entry, by room and entry id: the room's, or every
    room's when None."""
    with _lock:
        rooms = _read()
    return {
        (name, entry): len(song["phones"])
        for name, songs in rooms.items()
        if room is None or name == room
        for entry, song in songs.items()
    }


# --- A phone's loved songs ----------------------------------------------------------------


def phone_loves(device: str, room: str = MAIN_ROOM) -> list[dict[str, Any]]:
    """The songs this phone loved in the room once they were sung, the one sung last first,
    PHONE_LISTED at most: each its ``id`` (what the love is taken back by), the ``singer``
    (a duet or a group by all its names), the song's ``title``, ``artist`` and ``kind``
    (``library`` or ``youtube``), when it was
    sung (``at``) and the ``night`` it was sung on (its name). A song still on stage, or one
    put back in the line, is not listed until it has been sung."""
    phone = show_history.phone_key(device)
    if not phone:
        return []
    with _lock:
        songs = _read().get(room, {})
    loved = {entry for entry, song in songs.items() if phone in song["phones"]}
    found = show_history.sung_entries(room, loved)
    listed = sorted(found.items(), key=lambda item: item[1]["at"], reverse=True)
    return [
        {
            "id": love_id(entry),
            "singer": song["singer"],
            "title": song["title"],
            "artist": song["artist"],
            "kind": song["kind"],
            "at": song["at"],
            "night": song["night"],
        }
        for entry, song in listed[:PHONE_LISTED]
    ]


def take_back(which: str, device: str, room: str = MAIN_ROOM) -> bool:
    """Takes back this phone's love of the song its list names ``which``. Answers whether it
    had one. Raises OSError when the file could not be written."""
    phone = show_history.phone_key(device)
    if not phone or not re.fullmatch(LOVE_ID_PATTERN, which or ""):
        return False
    with _lock:
        rooms = _read()
        songs = rooms.get(room, {})
        entry = next(
            (
                entry
                for entry, song in songs.items()
                if phone in song["phones"] and love_id(entry) == which
            ),
            None,
        )
        if entry is None:
            return False
        phones = [kept for kept in songs[entry]["phones"] if kept != phone]
        if phones:
            songs[entry] = {"phones": phones, "at": songs[entry]["at"]}
        else:
            del songs[entry]
        _write(rooms)
        return True
