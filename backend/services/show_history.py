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
- ``phone_songs``: what was sung from one phone's sign-ups, for that phone's own page: a
  guest finds the songs they sang here before and signs up for one again.
- ``most_sung``: the songs the room sings most, for the host to look at and for a guest
  who does not know what to sing.
- ``setlist``: what one singer sang tonight, in the order they sang it, for the picture a
  guest's phone makes of it to keep or share.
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

**Whose phone.** A song that came from a phone's sign-up keeps ``phone``, which tells that
phone's songs from other phones' (``phone_key``: a hash, not the name the phone gives
itself, which is what takes a sign-up back). A song the host typed in has none. Of other
nights that is all a guest is ever shown: their own phone's songs, and the room's most sung
with nobody's name on them.

**Tonight's setlist** (``setlist``). Tonight is the night songs are joining now: the latest
one, while the host screen's night is still the one it was sung in and its last song is less
than ``NIGHT_GAP_SEC`` old. A singer's songs of it are the ones sung from their phone's
sign-ups and, where they give the name the host called, the ones sung under that name: a
venue that takes paper slips has singers no phone signed up. A name finds tonight's songs
only, which the room heard and the line showed every phone as they waited; it finds nothing
of another night.

**What is one song** (``most_sung``). The room sings "Dancing Queen" to three different
karaoke videos and to the venue's own song, and that is one song sung, not four. Songs are
told apart by the names in their titles (``show_blocklist.names_in``: "ABBA - Dancing Queen
(Karaoke Version)" is "abba" and "dancing queen", in any order), with a video's channel
left out of them and a library song's artist added. A title that names its song another way
("Dancing Queen karaoke lower key") is counted on its own.

The file (``<data dir>/show_history.json``) is read on every call and written atomically;
nothing is kept in memory. A room keeps its latest ``MAX_NIGHTS`` nights, a night
``MAX_SONGS`` songs, and the file ``MAX_ROOMS`` rooms: past that the room sung in longest
ago makes way, never ``main``.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
import uuid
from collections.abc import Callable, Iterable
from functools import lru_cache
from pathlib import Path
from typing import Any

from backend import config
from backend.services import show_blocklist, show_files
from backend.services.show_requests import clean
from backend.services.show_singers import billed, clean_partners

logger = logging.getLogger("karaoke_backend")

HISTORY_FILE_NAME = "show_history.json"
MAIN_ROOM = "main"
ROOM_PATTERN = r"^[a-z0-9-]{1,32}$"
NIGHT_ID_PATTERN = r"^[0-9a-f]{1,32}$"
PHONE_PATTERN = r"^[0-9a-f]{16}$"
MAX_ROOMS = 50
MAX_NIGHTS = 200
MAX_SONGS = 500
# A song joins the latest night only while that night's last song is younger than this
NIGHT_GAP_SEC = 12 * 3600
# A song ended and put back within this long was ended by mistake, when the save does not
# name the entries the host put back (a host screen from before that). The host screen
# offers Undo until the next song starts, so a named put-back is taken out however late
UNDO_SEC = 60
# How many names the host screen is given to offer, and how many of one singer's songs
SINGERS_LISTED = 500
SONGS_LISTED = 30
# The room's most sung: a song is on the list once it has been sung this often
MOST_SUNG_TIMES = 2
MOST_SUNG_LISTED = 20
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


def phone_key(device: Any) -> str:
    """What a phone's songs are kept under: a hash of the name the phone gives itself
    (``show_night`` knows it as ``device``), so the history can tell its songs from other
    phones' and holds nothing that acts for it. "" for no phone."""
    if not isinstance(device, str) or not device:
        return ""
    return hashlib.sha256(device.encode("utf-8")).hexdigest()[:16]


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
    phone = raw.get("phone")
    partners = clean_partners(raw.get("partners"), singer)
    return {
        "entry": raw["entry"] if isinstance(raw.get("entry"), str) else "",
        "phone": phone if isinstance(phone, str) and re.fullmatch(PHONE_PATTERN, phone) else "",
        "singer": singer,
        # Who else sang it, for a duet or a group: a song sung alone has no such field
        **({"partners": partners} if partners else {}),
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
    """Every room's nights, the earliest first. A file that cannot be read is read from its
    backup, and is no history when that cannot be read either (``show_files.read``)."""
    path = history_file()
    stored: Any = show_files.read(path)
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
    show_files.write(history_file(), text)


# --- Writing a song down --------------------------------------------------------------------


def _as_song(entry: dict[str, Any], at: int, phones: dict[str, str]) -> dict[str, Any] | None:
    """A queue entry as a song sung at ``at``, or None for one that names no song.
    ``phones`` says whose phone an entry was signed up from, by the entry's id."""
    source = entry.get("source") if isinstance(entry, dict) else None
    if not isinstance(source, dict):
        return None
    kind = source.get("kind")
    return _song(
        {
            "entry": entry.get("id"),
            "phone": phone_key(phones.get(entry.get("id") or "")),
            "singer": entry.get("singer"),
            "partners": entry.get("partners"),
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
    phones: dict[str, str] | None = None,
    undo_any_time: bool = False,
) -> None:
    """Writes down what a save of the room's night says of its songs: the queue entries
    ``sung`` since the save before, the ones ``found`` already sung (kept only when the room
    has no song of that entry yet), and the ids of the ones ``undone``, put back in the line
    a moment after they ended. ``phones`` names the phone each entry was signed up from, by
    the entry's id, for the entries that came from one. Never raises: a night's queue is
    saved whether or not its history can be."""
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
                if at is not None and (undo_any_time or now - songs[at]["at"] <= UNDO_SEC):
                    del songs[at]
                    changed = True
            if latest is not None and not latest["songs"]:
                nights.pop()

            known = {song["entry"] for night in nights for song in night["songs"]}
            whose = phones or {}
            new = [song for song in (_as_song(entry, now, whose) for entry in sung or ()) if song]
            new += [
                song
                for song in (_as_song(entry, now, whose) for entry in found or ())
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


def _names(song: dict[str, Any]) -> list[str]:
    """Everybody who sang a song: its singer, and the partners of a duet or a group."""
    return [song["singer"], *song.get("partners", ())]


def _called(song: dict[str, Any], key: str) -> str | None:
    """The name a song has for the singer with that key, or None when they did not sing it."""
    return next((name for name in _names(song) if key and singer_key(name) == key), None)


def _summary(night: dict[str, Any]) -> dict[str, Any]:
    songs = night["songs"]
    return {
        "id": night["id"],
        "title": night["title"],
        "started_at": songs[0]["at"],
        "ended_at": songs[-1]["at"],
        "songs": len(songs),
        "singers": len({singer_key(name) for song in songs for name in _names(song)}),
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
    """One night with its songs in the order they were sung: each a ``singer`` (with the
    ``partners`` of a duet or a group), the song's ``title`` and ``artist``, its ``kind`` and
    when it ended (``at``). None for a night the room does not have."""
    with _lock:
        kept = _read().get(room, [])
    for found in kept:
        if found["id"] == night_id:
            return {
                **_summary(found),
                "songs": [
                    {
                        "singer": song["singer"],
                        **({"partners": song["partners"]} if song.get("partners") else {}),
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
    (``last_at``). A duet or a group is a song of each of its singers. At most
    SINGERS_LISTED of them."""
    with _lock:
        kept = _read().get(room, [])
    found: dict[str, dict[str, Any]] = {}
    for one in kept:
        for song in one["songs"]:
            for name in _names(song):
                entry = found.setdefault(singer_key(name), {"name": name, "songs": 0, "last_at": 0})
                entry["songs"] += 1
                if song["at"] >= entry["last_at"]:
                    entry["name"] = name
                    entry["last_at"] = song["at"]
    return _latest_first(found.values())[:SINGERS_LISTED]


def _source(song: dict[str, Any]) -> dict[str, Any]:
    """A song of the history as a queue entry holds it."""
    return {
        "kind": song["kind"],
        "projectId" if song["kind"] == "library" else "videoId": song["song"],
        "title": song["title"],
        "artist": song["artist"],
        **({"duration": song["duration"]} if song["duration"] else {}),
    }


def _each_once(sung: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Songs in the order they were sung, as each song once, the one sung last first: its
    ``source``, how many ``times`` it was sung and when last (``last_at``)."""
    found: dict[tuple[str, str], dict[str, Any]] = {}
    for song in sung:
        key = (song["kind"], song["song"])
        # Taken out and put back, so songs stay in the order each was last sung: that
        # decides between two sung in the same second
        entry = found.pop(key, {"times": 0})
        # The latest telling of the song is the one kept
        entry.update(source=_source(song), times=entry["times"] + 1, last_at=song["at"])
        found[key] = entry
    return _latest_first(found.values())


def _sung_by(room: str, theirs: Callable[[dict[str, Any]], bool]) -> list[dict[str, Any]]:
    """The room's songs that ``theirs`` picks, in the order they were sung."""
    with _lock:
        kept = _read().get(room, [])
    return [song for one in kept for song in one["songs"] if theirs(song)]


def singer_songs(name: str, room: str = MAIN_ROOM) -> dict[str, Any]:
    """What a singer has sung in the room, each song once, the one sung last first: the
    ``singer`` as last written ("" for somebody who has not sung here) and ``songs``, each
    the song as a queue entry holds it (``source``), how many ``times`` they sang it and when
    last (``last_at``), the duets and group songs they were part of included. At most
    SONGS_LISTED songs."""
    wanted = singer_key(name)
    sung = _sung_by(room, lambda song: _called(song, wanted) is not None)
    return {
        "singer": (_called(sung[-1], wanted) or "") if sung else "",
        "songs": _each_once(sung)[:SONGS_LISTED],
    }


def sung_entries(room: str, entries: Iterable[str]) -> dict[str, dict[str, Any]]:
    """The latest singing of each of these queue entries in the room, by entry id, for the
    ones that were sung: its ``singer`` (a duet or a group by all its names), ``title``,
    ``artist``, ``kind``, when it ended (``at``) and the name of the ``night`` it was sung on
    (``services/show_loves`` lists a phone's loved songs by it)."""
    wanted = {entry for entry in entries if entry}
    if not wanted:
        return {}
    with _lock:
        kept = _read().get(room, [])
    found: dict[str, dict[str, Any]] = {}
    for night in kept:
        for song in night["songs"]:
            if song["entry"] in wanted:
                found[song["entry"]] = {
                    "singer": billed(song),
                    "title": song["title"],
                    "artist": song["artist"],
                    "kind": song["kind"],
                    "at": song["at"],
                    "night": night["title"],
                }
    return found


def phone_songs(device: str, room: str = MAIN_ROOM) -> list[dict[str, Any]]:
    """What was sung in the room from this phone's sign-ups, each song once, the one sung
    last first, as ``singer_songs`` tells a singer's: ``source``, ``times`` and ``last_at``.
    Whatever names the phone signed up under; nothing for a phone that has not sung here,
    and nothing of what the host typed in. At most SONGS_LISTED songs."""
    wanted = phone_key(device)
    if not wanted:
        return []
    return _each_once(_sung_by(room, lambda song: song["phone"] == wanted))[:SONGS_LISTED]


NO_SETLIST: dict[str, Any] = {"night": None, "singer": "", "by_name": 0, "songs": []}


def _tonight(night_id: str, room: str) -> dict[str, Any] | None:
    """The room's latest night while it is ``night_id`` (the host screen's night as
    ``show_night`` has it now) and its last song is less than NIGHT_GAP_SEC old, else None."""
    with _lock:
        kept = _read().get(room, [])
    latest = kept[-1] if kept else None
    if (
        latest is None
        or latest["night"] != night_id
        or int(time.time()) - latest["songs"][-1]["at"] >= NIGHT_GAP_SEC
    ):
        return None
    return latest


def tonight_names(night_id: str, room: str = MAIN_ROOM) -> list[tuple[str, str]]:
    """Every singer and partner of tonight's songs as ``(name as written, phone_key or "")``,
    the phone being the one whose sign-up the song was. Empty when the history has no tonight
    (the rule ``setlist`` goes by)."""
    latest = _tonight(night_id, room)
    if latest is None:
        return []
    return [(name, song["phone"]) for song in latest["songs"] for name in _names(song)]


def setlist(
    night_id: str,
    *,
    device: str = "",
    name: str = "",
    room: str = MAIN_ROOM,
    loves: dict[str, int] | None = None,
) -> dict[str, Any]:
    """What one singer sang tonight, in the order they sang it. ``night_id`` is the host
    screen's night as ``show_night`` has it now; tonight is the room's latest night while it
    is that one and its last song is less than NIGHT_GAP_SEC old.

    ``night`` is None when nothing has been sung tonight, else its ``title`` and when its
    first and last songs ended (``started_at``, ``ended_at``). ``songs`` are the ones sung
    from this phone's sign-ups (``device``) and the ones sung under ``name`` (capitals and
    spacing do not count; a duet or a group is each of its singers'), each a ``title``, an ``artist``, its ``kind`` and when it ended
    (``at``), and with ``loves`` (how many phones love each entry, by its id:
    ``services/show_loves``) how many people loved it (``loves``); a song sung twice is there
    twice. ``singer`` is the name the last of them was
    sung under, "" when there are none, and ``by_name`` how many of tonight's songs were
    sung under ``name``: 0 tells a phone that nobody was called that."""
    latest = _tonight(night_id, room)
    if latest is None:
        return dict(NO_SETLIST)
    phone = phone_key(device)
    called = singer_key(name)
    named = [song for song in latest["songs"] if _called(song, called) is not None]
    theirs = [
        song
        for song in latest["songs"]
        if (phone and song["phone"] == phone) or _called(song, called) is not None
    ]
    return {
        "night": {
            "title": latest["title"],
            "started_at": latest["songs"][0]["at"],
            "ended_at": latest["songs"][-1]["at"],
        },
        # The name they were last called by: in a duet somebody else signed up for, theirs
        "singer": (_called(theirs[-1], called) or theirs[-1]["singer"]) if theirs else "",
        "by_name": len(named),
        "songs": [
            {
                "title": song["title"],
                "artist": song["artist"],
                "kind": song["kind"],
                "at": song["at"],
                **({} if loves is None else {"loves": loves.get(song["entry"], 0)}),
            }
            for song in theirs
        ],
    }


# What "Dancing Queen in the Style of ABBA" leaves on the song's name once it is cut at
# "style of"
_STYLE_OF = re.compile(r" in the$")
# Words a part of a title is made of when it says which version the video is
_WHICH_VERSION = frozenset(
    re.findall(
        r"\S+",
        "lower higher low high original key male female song songs piano acoustic duet guide "
        "melody vocal vocals no without instrumental",
    )
)


@lru_cache(maxsize=8192)
def _song_key(kind: str, song_id: str, title: str, artist: str) -> tuple[str, ...]:
    """What makes two songs of the history one song: the names in the title, in any order.
    A video's "artist" is its channel, which is not part of the song and is often in the
    title too; a library song's is the act, and belongs with it. A title that names
    nothing is its own song."""
    names = {_STYLE_OF.sub("", name) for name in show_blocklist.names_in(title)}
    beside = show_blocklist.names_in(artist)
    names = names | beside if kind == "library" else names - beside
    # "(Lower Key)", "(Original Key)": which version, once the title has named the song
    # and the act. With less than that named, such words may be the song itself ("Smooth")
    named = {name for name in names if not all(word in _WHICH_VERSION for word in name.split())}
    if len(named) >= 2:
        names = named
    return ("names", *sorted(names)) if names else (kind, song_id)


def most_sung(room: str = MAIN_ROOM) -> list[dict[str, Any]]:
    """The songs the room has sung most, the most sung first: each how many ``times`` it
    was sung, by how many ``singers``, when last (``last_at``) and the ``sources`` it was
    sung to (each as ``singer_songs`` tells a song, the one used most first), since one song
    is sung to several karaoke videos. Only songs sung MOST_SUNG_TIMES times or more, at
    most MOST_SUNG_LISTED of them; of two sung as often, the one more people sang, then the
    one sung last."""
    groups: dict[tuple[str, ...], list[dict[str, Any]]] = {}
    for song in _sung_by(room, lambda song: True):
        key = _song_key(song["kind"], song["song"], song["title"], song["artist"])
        groups.setdefault(key, []).append(song)
    listed = []
    for sung in groups.values():
        if len(sung) < MOST_SUNG_TIMES:
            continue
        sources = _each_once(sung)
        # A sort keeps the order of equals: of two used as often, the one used last
        sources.sort(key=lambda source: source["times"], reverse=True)
        listed.append(
            {
                "times": len(sung),
                "singers": len({singer_key(name) for song in sung for name in _names(song)}),
                "last_at": sung[-1]["at"],
                "sources": sources,
            }
        )
    listed.sort(key=lambda song: (song["times"], song["singers"], song["last_at"]), reverse=True)
    return listed[:MOST_SUNG_LISTED]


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
