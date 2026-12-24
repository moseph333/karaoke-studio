"""The night a show is running: its queue, kept on the server.

A karaoke night is run from one host screen (``/?show=1``), which orders the queue and plays
the songs. That screen stays the one that decides: the server does not order singers or know
how a song is going. What the server adds is a copy of the night that outlasts the browser,
and a way in for people who are not the host:

- **The night** (``<data dir>/show_night.json``): the queue, the night's name, its
  theme and whether singers take turns, as the host screen last saved them, with a revision
  that goes up on every save. Another computer opens the host screen and finds the night
  there.
- **One host across devices.** The host screen says it is there every few seconds
  (``heartbeat``). While one does, a second screen is told the show is run elsewhere and can
  take it over; the first then learns it no longer is the host. A save is taken only from
  the host, and only on top of the revision it was made from, so two screens never write
  over each other. Who the host is lives in memory and is written on the night: a restart
  forgets the heartbeat, and the screen that last held the room still holds it until
  ``HOST_AWAY_SEC`` has passed or somebody takes the show.
- **Sign-ups from phones.** A guest does not change the queue. Their name and song go to an
  inbox the host screen collects with its heartbeat. The host adds each to the queue by its
  own rule (singers take turns), by itself (``signup.auto``, which a room nobody has saved
  starts with) or by hand where the venue adds each singer as they come up, and
  acknowledges it (``take``). The host opens and closes sign-up; a guest needs the venue's code
  (``code_matches``), which is in the QR the host shows. The code stays the same from night
  to night, so it can be printed on the venue's paper slips and photocopied; the host asks
  for a new one when the old one has got about.
- **Taking a song back.** A guest takes back a sign-up of their own (``take_back``). One the
  host has not collected leaves the inbox there and then. One that is in the queue is the
  host's to take off: its id waits in ``cancels``, the host screen collects it with its
  heartbeat, sets the singer aside (the host can undo that) and says it has heard
  (``take(heard=...)``). Every one is told to the host, also the ones that only left the
  inbox: a host that added a sign-up in the seconds before it learned it was gone then takes
  it off again.
- **Another song, or a place later.** A guest sings another song in the place they hold
  (``change_song``) or lets the singer behind them go first (``go_later``). Neither changes
  the queue here: what was asked waits in ``changes``, the host screen collects it with its
  heartbeat, does it to its own queue (the host can undo it) and says it has heard, as with
  a song taken back. A sign-up still in the inbox gets its new song there and then, and the
  host is told all the same.
- **How long the wait is.** A guest's own songs in the line come with a rough guess of the
  seconds until they are called (``services/show_wait``), while the show is moving.
- **Duets and groups.** An entry, and a sign-up, may name who else sings the song
  (``partners``, ``services/show_singers``). The host screen counts it as a turn for each of
  them; the server bills it by all their names where a phone reads the line, and writes the
  song down for each of them.
- **On hold.** A waiting entry the host screen saved with ``hold`` is a singer who was called
  and was not there. The server only passes that on: the line a phone reads says so, and
  the wait of the singers behind does not count them.
- **Whether a show is on** (``active``), for an update that should not restart the server
  under a song, or under a room that is signing up for one.
- **A phone as a remote.** The host at the bar asks the host screen to start a song or add
  a singer from a phone. That is not a second host and writes no queue: its commands wait
  for the host screen's heartbeat (``services/show_remote``).
- **What was sung.** A save that says a song was sung has it written down for good
  (``services/show_history``): the queue is emptied for the next night, the history is not.
  A song that came from a phone's sign-up is written down with whose phone it was
  (``taken``), so that phone finds it again another night.

A server can run more than one show: each is a **room** with a night of its own (its queue,
its host, its sign-up code). A venue's host screen is in the room ``main``; a second show,
somebody trying a song out at home while the venue is open, opens a room of its own and
touches nothing of the venue's. All rooms are kept in the one file. Rooms are few: past
``MAX_ROOMS`` the one left alone longest makes way for a new one, never ``main`` and never
one whose host is there.
"""

from __future__ import annotations

import copy
import hmac
import json
import logging
import math
import re
import secrets
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from backend import config
from backend.services import show_files, show_history, show_stats, show_video_memory, show_wait
from backend.services.show_requests import clean
from backend.services.show_singers import billed, clean_partners, singers_of
from backend.shared_assets import load

logger = logging.getLogger("karaoke_backend")

STATE_FILE_NAME = "show_night.json"
DEFAULT_TITLE = "Karaoke night"
TITLE_MAX = 60
# The themes a night can wear (backend/assets/shared/show_themes.json, which the
# host screen, the stage window and a guest's page draw from); "" is a night without one
THEMES = frozenset(theme["id"] for theme in load("show_themes")["themes"])
# What a karaoke roulette's wheel may hold, and what it holds until the host says otherwise
# (backend/assets/shared/show_roulette.json; ``services/show_roulette`` draws by it)
WHEELS = frozenset(load("show_roulette")["wheels"])
DEFAULT_WHEEL: str = load("show_roulette")["default"]
SINGER_MAX = 40
# A host that has not been heard from for this long is gone (its screen says it is there
# every few seconds)
HOST_FRESH_SEC = 15.0
# A show counts as on while a song plays and for this long after anything last happened in
# its room: a song, a change the host made to the night, a guest's sign-up. That covers the
# doors being open before the first singer and a break between two, and not a host screen
# left open overnight
ACTIVE_AFTER_SEC = 60 * 60
# A guest's phone is told that no host screen is running only once none has been heard from
# for this long: a wifi blip, or a covered host window whose browser lets it speak about
# once a minute, must not flash "the host's screen is not running" across the room
GUEST_HOST_AWAY_SEC = 90.0
# Whether a show is on, for an update, asks less of the host screen than being the host does.
# A browser slows a page's timers once its window is hidden for a few minutes (Chrome wakes
# a hidden page about once a minute), so a host screen behind the stage window or minimised
# says it is there far less often than every few seconds while the room is still singing.
# A host heard from within this long still holds an update back
HOST_AWAY_SEC = 10 * 60
QUEUE_MAX = 500
# Sign-ups the host has not collected yet. A host screen collects them within seconds, so
# this many waiting means nobody is collecting
INBOX_MAX = 100
# How many of those may have come from one address. A phone names itself (``device``), so one
# that makes up a new name for every sign-up is not held by WAITING_PER_DEVICE; its address
# is the one thing it cannot make up. A bar's phones share the bar's address, so this is
# sized for a whole room of forty whose host has fallen behind, and still leaves the rest of
# the inbox to everybody who is not at that address
INBOX_PER_ADDRESS = 50
# How many songs one phone may have waiting at once, counting the ones already in the queue,
# until the host says otherwise: a night's ``signup.limit``, from PHONE_SONGS_MIN to
# PHONE_SONGS_MAX (backend/assets/shared/show_line.json, which the host screen reads too)
_LINE_RULES = load("show_line")
WAITING_PER_DEVICE: int = _LINE_RULES["phone_songs_default"]
PHONE_SONGS_MIN: int = _LINE_RULES["phone_songs_min"]
PHONE_SONGS_MAX: int = _LINE_RULES["phone_songs_max"]
# The longest a last call may be set ahead: a night is not longer
LAST_CALL_MAX_SEC = 6 * 60 * 60
# Whose phone each collected sign-up came from, for the night: the latest this many
TAKEN_KEPT = 500
# Sign-ups taken back that the host has not heard of yet: the latest this many
CANCELS_KEPT = 200
# What singers asked to change about their own songs that the host has not heard of yet
CHANGES_KEPT = 200
# Songs of phones that the host did not keep, until each phone signs up again: why it is
# no longer in the line (``_gone``). A night's worth, the newest
GONE_KEPT = 200
GONE_WHYS = ("away", "off", "skipped", "new-night")
# A show is moving while a song plays and for this long after the last one did. A guest is
# told how long their wait is only then: a line nobody is singing through has no pace
MOVING_AFTER_SONG_SEC = 10 * 60
# The code in the QR: letters and digits that are not mistaken for each other when typed
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 8

MAIN_ROOM = "main"
# What a guest is told in place of a roulette's song until the wheel has been spun
ROULETTE_NAME = "Karaoke roulette"
ROOM_PATTERN = r"^[a-z0-9-]{1,32}$"
MAX_ROOMS = 200

# Guards what is in memory. Never held while the file is written: the passphrase check for a
# guest's request and GET /api/health ask it on the event loop (room_of_code, active), where
# waiting for a disk would stop the whole server answering
# A night's queue holds on to its videos' copies this long after it was last saved
QUEUED_VIDEOS_SEC = 18 * 3600.0

_lock = threading.RLock()
# One change at a time, from reading a night to having it on the disk and in memory: taken
# before _lock by everything that calls _commit
_write_lock = threading.Lock()
# Every room's night, by the file they are kept in (tests give every case a data folder of
# its own)
_rooms: dict[str, dict[str, dict[str, Any]]] = {}
# Who hosts each room's night: (file, room) -> host. The id is also written on the night
_hosts: dict[tuple[str, str], dict[str, Any]] = {}
# When this process started, or when tests last simulated a restart: a persisted host holds
# the room from then until HOST_AWAY_SEC, so a second screen cannot take it by being first
_boot_at = time.time()
# When each room's night was last written, in memory only: (file, room) -> time.time(). Every
# write is somebody doing something (the host screen saves when its night changes, never by
# the clock), which is what tells a night that is under way from a screen left open
_stirred: dict[tuple[str, str], float] = {}
# The address each waiting sign-up came from, in memory only: sign-up id -> address. Never
# written down and never sent to anybody; a restart forgets it, and the count starts again
_filed_from: dict[str, str] = {}
# The sign-up each request made, in memory only: (file, room, phone, the request's own id)
# -> the sign-up. A phone names each sign-up it asks for, so one asked for twice (the answer
# was lost on the way back, and the guest pressed again) is one sign-up
_asked_for: dict[tuple[str, str, str, str], dict[str, Any]] = {}
ASKED_FOR_MAX = 4 * INBOX_MAX


class NotHost(Exception):
    """Another screen runs the show."""


class StaleRevision(Exception):
    """The save was made from a revision that is no longer the latest."""


class SignUpClosed(Exception):
    """The host is not taking sign-ups."""


class LastCallPassed(Exception):
    """The host called last call and its time is up: no new songs tonight."""


class InboxFull(Exception):
    """Too many sign-ups are waiting to be collected."""


class NameTaken(Exception):
    """Somebody else sings under this name tonight: ``name`` is how tonight writes it."""

    def __init__(self, name: str):
        super().__init__(name)
        self.name = name


class TooManyWaiting(Exception):
    """This phone already has its share of songs waiting."""


class NotTheirs(Exception):
    """This phone has no such song waiting."""


class OnStage(Exception):
    """The song is being sung."""


class NobodyBehind(Exception):
    """The song is the last in the line: there is nobody to let go first."""


class TooManyRooms(Exception):
    """Every room is in use by a host: there is no room for another show."""


def state_file() -> Path:
    return Path(config.DATA_DIR) / STATE_FILE_NAME


def _new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def _new_night_id() -> str:
    return uuid.uuid4().hex[:12]


def clean_theme(value: Any) -> str:
    """A theme's id, or "" for no theme and for anything that is not one."""
    return value if isinstance(value, str) and value in THEMES else ""


def clean_wheel(value: Any) -> str:
    """What the roulette's wheel holds (``WHEELS``), or what it holds until a host says
    otherwise for anything that is not one."""
    return value if isinstance(value, str) and value in WHEELS else DEFAULT_WHEEL


def _empty() -> dict[str, Any]:
    return {
        "version": 1,
        "night": _new_night_id(),
        "rev": 0,
        "title": DEFAULT_TITLE,
        "theme": "",
        "turns": True,
        "wheel": DEFAULT_WHEEL,
        "queue": [],
        "saved_at": 0,
        # Closed until the host opens it; sign-ups join the line by themselves unless the
        # venue adds each singer itself (``auto`` off); the code is made when first needed.
        # ``limit`` is how many songs one phone may have waiting; ``closes_at`` is when last
        # call ends by this server's clock, 0 while the host has called none.
        # ``first_timers`` is a first-timers night: a phone may say it is its singer's first
        # time singing here
        "signup": {
            "open": False,
            "auto": True,
            "on_stage": True,
            "code": "",
            "limit": WAITING_PER_DEVICE,
            "first_timers": False,
            "closes_at": 0,
        },
        "inbox": [],
        "taken": {},
        "cancels": [],
        "changes": [],
        "gone": [],
        # The screen that last held the room. Kept so a restart does not hand the night to
        # whichever screen heartbeats first
        "host": "",
    }


# The sign-up settings that are a yes or a no. A save that leaves one out keeps it: a host
# screen from before ``first_timers`` sends three
SIGNUP_SWITCHES = ("open", "auto", "on_stage", "first_timers")


def clean_limit(value: Any) -> int | None:
    """How many songs one phone may have waiting, among whatever was sent or stored: a
    whole number, held to PHONE_SONGS_MIN..PHONE_SONGS_MAX. None for anything else."""
    if not isinstance(value, int) or isinstance(value, bool):
        return None
    return max(PHONE_SONGS_MIN, min(PHONE_SONGS_MAX, value))


def _last_call(night: dict[str, Any]) -> int | None:
    """How many seconds of the night's last call are left: None while the host has called
    none, 0 once its time is up."""
    closes_at = night["signup"]["closes_at"]
    return max(0, closes_at - int(time.time())) if closes_at else None


def _signup_told(night: dict[str, Any]) -> dict[str, Any]:
    """The night's sign-up settings as a host screen and the remote read them: with
    ``last_call``, the seconds left of it (``_last_call``), in place of the server's own
    time, which another computer's clock cannot be held to."""
    told = {key: value for key, value in night["signup"].items() if key != "closes_at"}
    told["last_call"] = _last_call(night)
    return told


def _as_night(stored: Any) -> dict[str, Any]:
    """What a stored file holds, as a night: anything missing or of the wrong kind is the
    empty night's."""
    night = _empty()
    if not isinstance(stored, dict):
        return night
    if isinstance(stored.get("night"), str) and stored["night"]:
        night["night"] = stored["night"]
    rev = stored.get("rev")
    if isinstance(rev, int) and not isinstance(rev, bool) and rev >= 0:
        night["rev"] = rev
    night["title"] = clean(stored.get("title"), TITLE_MAX) or DEFAULT_TITLE
    night["theme"] = clean_theme(stored.get("theme"))
    if isinstance(stored.get("turns"), bool):
        night["turns"] = stored["turns"]
    night["wheel"] = clean_wheel(stored.get("wheel"))
    if isinstance(stored.get("queue"), list):
        night["queue"] = [e for e in stored["queue"] if _is_entry(e)][:QUEUE_MAX]
    saved_at = stored.get("saved_at")
    if isinstance(saved_at, int) and not isinstance(saved_at, bool):
        night["saved_at"] = saved_at
    signup = stored.get("signup")
    if isinstance(signup, dict):
        # A room saved before new rooms added sign-ups by themselves held them for the
        # host, and so does one whose file does not say: only a room nobody has saved
        # starts with the empty night's
        night["signup"]["auto"] = False
        for key in SIGNUP_SWITCHES:
            if isinstance(signup.get(key), bool):
                night["signup"][key] = signup[key]
        if isinstance(signup.get("code"), str):
            night["signup"]["code"] = signup["code"]
        night["signup"]["limit"] = clean_limit(signup.get("limit")) or WAITING_PER_DEVICE
        closes_at = signup.get("closes_at")
        if isinstance(closes_at, int) and not isinstance(closes_at, bool) and closes_at > 0:
            night["signup"]["closes_at"] = closes_at
    if isinstance(stored.get("inbox"), list):
        night["inbox"] = [s for s in stored["inbox"] if _is_signup(s)][:INBOX_MAX]
    if isinstance(stored.get("taken"), dict):
        night["taken"] = {
            str(entry): str(device) for entry, device in list(stored["taken"].items())[-TAKEN_KEPT:]
        }
    if isinstance(stored.get("cancels"), list):
        night["cancels"] = [c for c in stored["cancels"] if isinstance(c, str)][-CANCELS_KEPT:]
    if isinstance(stored.get("changes"), list):
        night["changes"] = [c for c in stored["changes"] if _is_change(c)][-CHANGES_KEPT:]
    if isinstance(stored.get("gone"), list):
        night["gone"] = [g for g in stored["gone"] if _is_gone(g)][-GONE_KEPT:]
    host = stored.get("host")
    if isinstance(host, str) and host:
        night["host"] = host[:64]
    return night


def _is_source(source: Any) -> bool:
    if not isinstance(source, dict) or not isinstance(source.get("title"), str):
        return False
    if source.get("kind") == "library":
        return isinstance(source.get("projectId"), str)
    if source.get("kind") == "youtube":
        return isinstance(source.get("videoId"), str)
    return False


def _is_entry(entry: Any) -> bool:
    return (
        isinstance(entry, dict)
        and isinstance(entry.get("id"), str)
        and isinstance(entry.get("singer"), str)
        and entry.get("status") in ("waiting", "playing", "done", "skipped")
        and _is_source(entry.get("source"))
    )


def _is_signup(signup: Any) -> bool:
    return (
        isinstance(signup, dict)
        and isinstance(signup.get("id"), str)
        and isinstance(signup.get("singer"), str)
        and isinstance(signup.get("device"), str)
        and _is_source(signup.get("source"))
    )


def _is_gone(gone: Any) -> bool:
    return (
        isinstance(gone, dict)
        and all(isinstance(gone.get(key), str) for key in ("device", "title", "entry"))
        and bool(gone["device"])
        and gone.get("why") in GONE_WHYS
    )


def _gone(device: str, title: str, why: str, entry: str) -> dict[str, str]:
    """A song of a phone's that the host did not keep, as the phone is told of it
    (``line``): the host turned the sign-up ``away``, took the song ``off`` the line,
    ``skipped`` it when its turn came, or started a ``new-night``. A song that only
    vanishes from a phone reads as a fault of the page, and its singer waits for a turn that
    is not coming or signs up again. ``entry`` is the sign-up's id, by which a song the host
    puts back stops being gone."""
    return {"device": device, "title": title, "why": why, "entry": entry}


def _gone_by_save(
    current: dict[str, Any], queue: list[dict[str, Any]], new_night: bool
) -> list[dict[str, str]]:
    """What a save makes of ``gone``: the songs of phones that were waiting or on stage and
    are now set aside or off the queue, added; the ones the host put back, dropped. A song
    its own singer took back (``cancels``) is not the host's doing and is never one. A new
    night keeps only its own: everything phones had waiting, in the queue or the inbox."""
    taken = current["taken"]
    after = {entry["id"]: entry for entry in queue}
    gone = [] if new_night else list(current["gone"])
    for entry in current["queue"]:
        device = taken.get(entry["id"])
        now = after.get(entry["id"])
        if not device:
            continue
        if entry["status"] == "skipped" and now and now["status"] in ("waiting", "playing"):
            gone = [g for g in gone if g["entry"] != entry["id"]]
        if entry["status"] not in ("waiting", "playing") or entry["id"] in current["cancels"]:
            continue
        if new_night:
            why = "new-night"
        elif now is None:
            why = "off"
        elif now["status"] == "skipped":
            why = "skipped" if entry["status"] == "playing" else "off"
        else:
            continue
        gone.append(_gone(device, song_told(entry), why, entry["id"]))
    if new_night:
        gone += [
            _gone(signup["device"], signup["source"]["title"], "new-night", signup["id"])
            for signup in current["inbox"]
        ]
    return gone[-GONE_KEPT:]


def _is_change(change: Any) -> bool:
    """What a singer asked to change about a song of their own: another ``song`` (with its
    ``source``) or a place ``later``, for the queue ``entry`` it names."""
    return (
        isinstance(change, dict)
        and isinstance(change.get("id"), str)
        and isinstance(change.get("entry"), str)
        and (
            change.get("kind") == "later"
            or (change.get("kind") == "song" and _is_source(change.get("source")))
        )
    )


def _all_rooms() -> dict[str, dict[str, Any]]:
    """Every room's night as kept in memory, read from the file the first time
    (``show_files.read``: a damaged file is read from its backup). A file that holds nothing
    that can be read starts with no rooms: a host screen still has its own copy, and saves
    it. A file the disk would not hand over is another matter: it may hold every room and
    the code on the venue's slips, so nothing is kept in memory and it is read again on the
    next call, with no room to be found and no save taken until then."""
    path = state_file()
    key = str(path)
    rooms = _rooms.get(key)
    if rooms is None:
        stored: Any = show_files.read(path)
        kept = stored.get("rooms") if isinstance(stored, dict) else None
        rooms = {}
        if isinstance(kept, dict):
            for name, night in list(kept.items())[:MAX_ROOMS]:
                if isinstance(name, str) and re.fullmatch(ROOM_PATTERN, name):
                    rooms[name] = _as_night(night)
        if not show_files.unread(path):
            _rooms[key] = rooms
    return rooms


def _night(room: str) -> dict[str, Any]:
    """The room's night. A room nobody has saved yet is an empty night, and is not a room
    until it is saved."""
    return _all_rooms().get(room) or _empty()


def _make_way(rooms: dict[str, dict[str, Any]]) -> None:
    """Past MAX_ROOMS, the room left alone longest goes: never ``main``, never one whose host
    is there. Raises TooManyRooms when every room has a host."""
    path = str(state_file())
    idle = [
        name for name in rooms if name != MAIN_ROOM and _fresh(_hosts.get((path, name))) is None
    ]
    if not idle:
        raise TooManyRooms()
    del rooms[min(idle, key=lambda name: rooms[name]["saved_at"])]


def _commit(room: str, night: dict[str, Any]) -> None:
    """Writes the room's night with the others and makes it the one in memory. Raises what
    the disk raised (OSError on a full one), leaving both as they were.

    Call it with _write_lock and then _lock held. _lock is let go of for the write itself,
    so readers are answered from the nights as they were; no other change can come between,
    since _write_lock is kept. Who hosts may have changed by the time it returns."""
    rooms = dict(_all_rooms())
    if room not in rooms and len(rooms) >= MAX_ROOMS:
        _make_way(rooms)
    rooms[room] = night
    path = state_file()
    text = json.dumps({"version": 2, "rooms": rooms}, ensure_ascii=False, indent=1)
    _lock.release()
    try:
        show_files.write(path, text)
    finally:
        _lock.acquire()
    _rooms[str(path)] = rooms
    _stirred[(str(path), room)] = time.time()
    if len(_stirred) > 2 * MAX_ROOMS:
        # Rooms that made way for others long ago
        for gone in [key for key in _stirred if key[0] != str(path) or key[1] not in rooms]:
            del _stirred[gone]


def _fresh(host: dict[str, Any] | None) -> dict[str, Any] | None:
    return host if host and time.time() - host["seen_at"] < HOST_FRESH_SEC else None


def _host(room: str) -> dict[str, Any] | None:
    """The room's host that is there now, or None when none has been heard from lately."""
    return _fresh(_hosts.get((str(state_file()), room)))


def _saved_host(room: str) -> str:
    host = _night(room).get("host")
    return host if isinstance(host, str) else ""


def _after_restart(room: str) -> dict[str, Any] | None:
    """The host written on the night, while this process is still within HOST_AWAY_SEC of
    starting and nobody has heartbeated yet. A second screen that opens first must not
    become the host: the karaoke computer's screen is the one that had the room."""
    saved = _saved_host(room)
    if not saved:
        return None
    quiet = time.time() - _boot_at
    if quiet >= HOST_AWAY_SEC:
        return None
    playing = any(entry.get("status") == "playing" for entry in _night(room).get("queue") or [])
    return {"id": saved, "seen_at": _boot_at, "playing": playing, "sang_at": 0.0}


def _holder(room: str) -> dict[str, Any] | None:
    """The screen the room's night belongs to: the host that is there now, or one that went
    quiet with a song on stage, for ``HOST_AWAY_SEC``. A song lasts minutes and a host
    screen's word seconds: a wifi stall, a lid closed for a moment or a browser that slowed
    a covered window must not hand the room to a screen that happens to be waiting, because
    the song stops in front of the room when its host is told to step aside. Such a room is
    taken only by a screen that says so (``take``); a host that went quiet between songs
    gives the show up after ``HOST_FRESH_SEC`` as it always did. After a restart the screen
    written on the night still holds it for ``HOST_AWAY_SEC``."""
    host = _hosts.get((str(state_file()), room))
    if host is None:
        return _after_restart(room)
    quiet = time.time() - host["seen_at"]
    if quiet < HOST_FRESH_SEC or (host["playing"] and quiet < HOST_AWAY_SEC):
        return host
    return None


def _is_host(room: str, host_id: str) -> bool:
    """Whether this screen may write the room's night: it is the host, or nobody is."""
    holder = _holder(room)
    return holder is None or holder["id"] == host_id


def _held_by(room: str) -> dict[str, Any]:
    """What a screen that is not the host is told of the one that is: whether a song was on
    stage when it last said so (``host_playing``) and how many seconds ago that was
    (``host_quiet``), so the screen can say what taking the show would stop."""
    holder = _holder(room)
    if holder is None:
        return {"host_playing": False, "host_quiet": 0}
    return {
        "host_playing": bool(holder["playing"]),
        "host_quiet": max(0, int(time.time() - holder["seen_at"])),
    }


def _touch(room: str, host_id: str, playing: bool | None = None) -> None:
    key = (str(state_file()), room)
    now = time.time()
    previous = _hosts.get(key)
    same = previous is not None and previous["id"] == host_id
    host = {
        "id": host_id,
        "seen_at": now,
        "playing": previous["playing"] if same and playing is None else bool(playing),
        "sang_at": previous["sang_at"] if same else 0.0,
    }
    if host["playing"]:
        host["sang_at"] = now
    _hosts[key] = host
    if len(_hosts) > MAX_ROOMS:
        # Screens long gone, in rooms nobody may ever have saved: nothing asks about a host
        # not heard from for longer than a show counts as on after its last song
        for gone in [k for k, h in _hosts.items() if now - h["seen_at"] > ACTIVE_AFTER_SEC]:
            del _hosts[gone]


def _public(room: str, night: dict[str, Any], host_id: str | None) -> dict[str, Any]:
    host = _host(room)
    holder = _holder(room)
    return {
        "room": room,
        "night": night["night"],
        "rev": night["rev"],
        "title": night["title"],
        "theme": night["theme"],
        "turns": night["turns"],
        "wheel": night["wheel"],
        "queue": copy.deepcopy(night["queue"]),
        "saved_at": night["saved_at"],
        "signup": _signup_told(night),
        "inbox": copy.deepcopy(night["inbox"]),
        # Whether a host is there, and whether it is the one asking. After a restart the
        # last host still holds the room, even before its next heartbeat
        "host_on": host is not None,
        "host_here": holder is None or holder["id"] == host_id,
    }


def snapshot(host_id: str | None = None, room: str = MAIN_ROOM) -> dict[str, Any]:
    """The room's night as a host screen reads it."""
    with _lock:
        return _public(room, _night(room), host_id)


def _keep_host(room: str, host_id: str) -> None:
    """Writes the host id on a night that has already been saved, when it changed.

    A heartbeat must not create a room nobody saved, and must not count as the night
    stirring: an open host screen with nobody singing does not hold an update back.
    Call with _write_lock and _lock."""
    night = _night(room)
    if night.get("host") == host_id:
        return
    night["host"] = host_id
    if night["rev"] == 0:
        return
    kept = copy.deepcopy(night)
    rooms = dict(_all_rooms())
    rooms[room] = kept
    path = state_file()
    text = json.dumps({"version": 2, "rooms": rooms}, ensure_ascii=False, indent=1)
    _lock.release()
    try:
        show_files.write(path, text)
    except OSError:
        logger.warning("Could not write which screen hosts the show", exc_info=True)
    finally:
        _lock.acquire()
    _rooms[str(path)] = rooms


def heartbeat(
    host_id: str, *, playing: bool = False, take: bool = False, room: str = MAIN_ROOM
) -> dict[str, Any]:
    """A host screen says it is there, and whether a song is on. It becomes the host when
    nobody is (``_holder``: a host that went quiet in mid-song still is, for a while), or
    when it takes the show (``take``) from the screen that has it. Answers whether it is
    the host (``host_here``; a screen that is not is also told ``host_playing`` and
    ``host_quiet``, ``_held_by``), the night's revision, the sign-ups waiting to be
    collected (``inbox``), the ids of the ones their singers took back (``cancels``) and
    what singers asked to change about their own songs (``changes``: each an ``id``, the
    queue ``entry`` it is for and its ``kind``, ``song`` with the new ``source`` or
    ``later``)."""
    with _write_lock, _lock:
        if take or _is_host(room, host_id):
            _touch(room, host_id, playing)
            _keep_host(room, host_id)
        night = _night(room)
        here = _is_host(room, host_id)
        return {
            "host_here": here,
            **({} if here else _held_by(room)),
            "night": night["night"],
            "rev": night["rev"],
            "signup": _signup_told(night),
            "inbox": copy.deepcopy(night["inbox"]),
            "cancels": list(night["cancels"]),
            "changes": copy.deepcopy(night["changes"]),
        }


def save(
    host_id: str,
    rev: int,
    *,
    title: str,
    turns: bool,
    queue: list[dict[str, Any]],
    theme: str | None = None,
    wheel: str | None = None,
    signup: dict[str, Any] | None = None,
    new_night: bool = False,
    new_code: bool = False,
    put_back: list[str] | None = None,
    room: str = MAIN_ROOM,
) -> dict[str, Any]:
    """Saves the night as the host screen has it, on top of revision ``rev``.

    Raises NotHost when another screen runs the show, StaleRevision when ``rev`` is not the
    latest (the caller reads the night again), TooManyRooms when this would be one room too
    many, and OSError when the disk refuses the write.
    ``theme`` is the night's theme ("" for none); None, which is what a host screen
    from before the themes sends, keeps the one it has. ``wheel`` is what the roulette's
    wheel holds (``clean_wheel``), and None keeps that the same way.
    ``signup`` holds the settings that changed: the switches (``SIGNUP_SWITCHES``), ``limit`` (how many
    songs one phone may have waiting, ``clean_limit``) and ``last_call``, the seconds until
    sign-up takes no new songs, as the host screen counts them (0 for now, a negative number
    for no last call; without it the last call stands, unless this save opens or closes
    sign-up, which ends it).
    ``put_back`` names the entries the host put back with Undo: those are taken out of
    what was counted as sung, however long ago they ended. A singer who goes again is not
    named there, and counts twice. A save from before ``put_back`` still uses the time
    window in the history and the stats.
    ``new_night`` starts another night with it: sign-ups waiting are dropped, and a last
    call is over. ``new_code`` replaces the code in the QR, so slips and screens showing
    the old one stop working."""
    with _write_lock, _lock:
        if not _is_host(room, host_id):
            raise NotHost()
        current = _night(room)
        if rev != current["rev"]:
            raise StaleRevision()
        night = copy.deepcopy(current)
        night["title"] = clean(title, TITLE_MAX) or DEFAULT_TITLE
        if theme is not None:
            night["theme"] = clean_theme(theme)
        night["turns"] = bool(turns)
        if wheel is not None:
            night["wheel"] = clean_wheel(wheel)
        night["queue"] = [entry for entry in queue if _is_entry(entry)][:QUEUE_MAX]
        sung = _newly_sung(current["queue"], night["queue"])
        # A room nobody has saved is being given a browser's own queue, old songs and all:
        # only a night the server has followed says what was sung while it was away
        found = _found_sung(current["queue"], night["queue"]) if current["rev"] > 0 else []
        undone = _sung_undone(current["queue"], night["queue"])
        if put_back is not None:
            named = {entry_id for entry_id in put_back if isinstance(entry_id, str)}
            undone = [entry_id for entry_id in undone if entry_id in named]
        # Whose phone each of those was signed up from: read here, since a save that starts
        # a new night forgets it
        phones = {
            entry["id"]: current["taken"][entry["id"]]
            for entry in (*sung, *found)
            if entry["id"] in current["taken"]
        }
        night["rev"] = current["rev"] + 1
        night["saved_at"] = int(time.time())
        night["gone"] = _gone_by_save(current, night["queue"], new_night)
        if signup is not None:
            for key in SIGNUP_SWITCHES:
                if isinstance(signup.get(key), bool):
                    night["signup"][key] = signup[key]
            night["signup"]["limit"] = clean_limit(signup.get("limit")) or night["signup"]["limit"]
            left = signup.get("last_call")
            if isinstance(left, int | float) and not isinstance(left, bool):
                # Counted from now by this server's clock: the host screen's may be another
                night["signup"]["closes_at"] = (
                    0 if left < 0 else night["saved_at"] + min(LAST_CALL_MAX_SEC, math.ceil(left))
                )
            elif night["signup"]["open"] != current["signup"]["open"]:
                # A host screen from before last call opens or closes sign-up: a fresh start
                night["signup"]["closes_at"] = 0
        if new_night:
            night["signup"]["closes_at"] = 0
            night["night"] = _new_night_id()
            night["inbox"] = []
            night["taken"] = {}
            night["cancels"] = []
            night["changes"] = []
        if new_code or (night["signup"]["open"] and not night["signup"]["code"]):
            night["signup"]["code"] = _new_code()
        night["host"] = host_id
        _commit(room, night)
        _touch(room, host_id)
        saved = _public(room, night, host_id)
    # Outside the locks: they are files of their own, and the night is saved whatever they do
    for entry_id in undone:
        show_stats.unsung(room, entry_id, always=put_back is not None)
    for entry in sung:
        show_stats.sung(room, entry, saved["title"], entry["id"] in phones)
        source = entry["source"]
        if source.get("kind") == "youtube":
            show_video_memory.played(
                source["videoId"], str(source.get("title") or ""), str(source.get("artist") or "")
            )
    # Under the night the songs were sung in: a save that starts a new one ends that one
    show_history.record(
        room,
        current["night"],
        night["title"],
        sung=sung,
        found=found,
        undone=undone,
        phones=phones,
        undo_any_time=put_back is not None,
    )
    return saved


def _newly_sung(before: list[dict[str, Any]], after: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The entries this save says were sung and the last one did not: they were waiting or on
    stage and are done. An entry first seen already done is not one (another screen's old
    queue, saved into a room, would count a night twice), nor is one that was skipped."""
    was = {entry["id"]: entry["status"] for entry in before}
    return [
        entry
        for entry in after
        if entry["status"] == "done" and was.get(entry["id"]) in ("waiting", "playing")
    ]


def _found_sung(before: list[dict[str, Any]], after: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The entries this save shows for the first time, already done: added and sung while the
    server could not be reached. The history takes each once (``show_history.record``); the
    videos' memory does not count them."""
    was = {entry["id"] for entry in before}
    return [entry for entry in after if entry["status"] == "done" and entry["id"] not in was]


def _sung_undone(before: list[dict[str, Any]], after: list[dict[str, Any]]) -> list[str]:
    """The ids of the entries that were done and wait or play again: a song ended by mistake
    and put back, or a singer going again (the history and the stats each tell them apart by
    how long ago the song ended)."""
    was = {entry["id"]: entry["status"] for entry in before}
    return [
        entry["id"]
        for entry in after
        if entry["status"] in ("waiting", "playing") and was.get(entry["id"]) == "done"
    ]


def take(
    host_id: str,
    ids: list[str],
    room: str = MAIN_ROOM,
    heard: list[str] | None = None,
    away: list[str] | None = None,
) -> list[dict[str, Any]]:
    """The host has put these sign-ups in its queue (or turned them away): they leave the
    inbox. Whose phone each came from is remembered for the night, so the phone can be shown
    its place. ``heard`` names the ones the host has learned were taken back by their singer:
    they leave ``cancels``. The two are told apart because a host may collect a sign-up that
    was taken back a moment before, and must still hear of that. ``heard`` also names, by
    their own ids, the changes singers asked for that the host has dealt with: they leave
    ``changes``. ``away`` names the ones of ``ids`` the host turned away, which their phones
    are then told (``_gone``): the server cannot tell a sign-up that was turned away from one
    that was added and has yet to be saved with the queue. Answers the inbox that is left.
    Raises NotHost and OSError as ``save`` does."""
    with _write_lock, _lock:
        if not _is_host(room, host_id):
            raise NotHost()
        current = _night(room)
        wanted = set(ids)
        known = set(heard or ())
        gone = [s for s in current["inbox"] if s["id"] in wanted]
        told = known.intersection(current["cancels"]) or any(
            change["id"] in known for change in current["changes"]
        )
        if not gone and not told:
            return copy.deepcopy(current["inbox"])
        night = copy.deepcopy(current)
        night["inbox"] = [s for s in night["inbox"] if s["id"] not in wanted]
        night["cancels"] = [c for c in night["cancels"] if c not in known]
        night["changes"] = [c for c in night["changes"] if c["id"] not in known]
        taken = {**night["taken"], **{s["id"]: s["device"] for s in gone}}
        night["taken"] = dict(list(taken.items())[-TAKEN_KEPT:])
        turned_away = set(away or ())
        night["gone"] = [
            *night["gone"],
            *(
                _gone(s["device"], s["source"]["title"], "away", s["id"])
                for s in gone
                if s["id"] in turned_away
            ),
        ][-GONE_KEPT:]
        _commit(room, night)
        return copy.deepcopy(night["inbox"])


# --- Guests -------------------------------------------------------------------------------


def room_of_code(candidate: str) -> str | None:
    """The room whose sign-up code this is, or None. Never a room whose sign-up is closed: a
    code is the same every week, and between nights it opens nothing."""
    typed = (candidate or "").strip().upper().encode("utf-8")
    if not typed:
        return None
    with _lock:
        codes = [
            (name, night["signup"]["code"])
            for name, night in _all_rooms().items()
            if night["signup"]["open"] and night["signup"]["code"]
        ]
    found = None
    # Every room is compared, whichever matches: how long this takes says nothing
    for name, code in codes:
        if hmac.compare_digest(typed, code.encode("utf-8")):
            found = name
    return found


def code_matches(candidate: str) -> bool:
    """Whether this is the sign-up code of a room that has sign-up open."""
    return room_of_code(candidate) is not None


def _waiting_of(night: dict[str, Any], device: str) -> int:
    """How many songs this phone has waiting: not collected yet, or in the queue and not
    sung. One it has taken back does not count, though the host has yet to take it off."""
    inbox = sum(1 for s in night["inbox"] if s["device"] == device)
    theirs = {entry for entry, owner in night["taken"].items() if owner == device}
    theirs.difference_update(night["cancels"])
    queued = sum(1 for e in night["queue"] if e["id"] in theirs and e["status"] == "waiting")
    return inbox + queued


def _still_signed_up(night: dict[str, Any], signup_id: str, device: str) -> bool:
    """Whether a sign-up this phone left still stands: the host has yet to collect it, or
    collected it and the phone has not taken it back since."""
    if any(s["id"] == signup_id and s["device"] == device for s in night["inbox"]):
        return True
    return night["taken"].get(signup_id) == device and signup_id not in night["cancels"]


def _filed_by(night: dict[str, Any], address: str) -> int:
    """How many of the sign-ups waiting to be collected came from this address."""
    return sum(1 for s in night["inbox"] if _filed_from.get(s["id"]) == address)


def _held_for_another(
    night: dict[str, Any], name: str, device: str, sung: list[tuple[str, str]]
) -> str | None:
    """The name as tonight writes it when somebody else sings under ``name`` tonight, None
    when nobody does or this phone already does. Held by: every singer and partner
    (``show_singers.singers_of``) of a queue entry of any status, of a sign-up in the inbox,
    and of tonight's sung songs (``sung``). This phone's own: an entry whose
    ``night["taken"]`` owner is ``device``, an inbox sign-up of ``device``, a sung song whose
    phone is ``show_history.phone_key(device)``."""
    key = show_history.singer_key(name)
    mine = show_history.phone_key(device)
    held: str | None = None
    holders: list[tuple[list[str], bool]] = [
        (singers_of(e), bool(device) and night["taken"].get(e["id"]) == device)
        for e in night["queue"]
    ]
    holders += [(singers_of(s), bool(device) and s.get("device") == device) for s in night["inbox"]]
    holders += [([written], bool(mine) and phone == mine) for written, phone in sung]
    for names, theirs in holders:
        for written in names:
            if show_history.singer_key(written) != key:
                continue
            if theirs:
                return None
            held = held or written
    return held


def sign_up(
    singer: str,
    source: dict[str, Any],
    device: str,
    room: str = MAIN_ROOM,
    *,
    address: str = "",
    partners: Any = None,
    first: bool = False,
    request: str = "",
    same: bool = False,
) -> dict[str, Any]:
    """A guest's name and song, left for the host screen to collect. Returns the sign-up.
    ``request`` is the phone's own name for this sign-up: asked for again under the same one
    while that sign-up still stands (waiting for the host, or collected and not taken back),
    nothing is added and the same sign-up is returned, so a guest whose answer was lost on
    bad wifi and who presses again is in the line once. It is remembered in memory only.
    ``partners`` are who sings it with them, for a duet or a group (``clean_partners``).
    ``first`` is the guest's word that it is their first time singing here: kept on a
    first-timers night (``signup.first_timers``), when the phone asks, and on no other.
    ``address`` is where the request came from: one address may have INBOX_PER_ADDRESS
    sign-ups waiting to be collected and no more (without one, only the whole inbox counts).
    ``same`` is the guest's word that the singer tonight under this name is them; without
    it, a name somebody else sings under tonight (the queue, the inbox, the songs sung
    tonight; capitals and spacing do not count) is refused, after every other refusal.
    Raises SignUpClosed, LastCallPassed, TooManyWaiting (the phone has the night's
    ``signup.limit`` of songs waiting), InboxFull, NameTaken, ValueError for a name that is empty, and
    OSError when the disk refuses the write."""
    name = clean(singer, SINGER_MAX)
    if not name:
        raise ValueError("a sign-up needs a name")
    # Read before the locks are taken: the history has a lock and a file of its own
    sung = [] if same else show_history.tonight_names(night_id(room), room)
    with _write_lock, _lock:
        current = _night(room)
        if not current["signup"]["open"]:
            raise SignUpClosed()
        # Before anything is counted: the song this request left is one of the phone's share
        asked = (str(state_file()), room, device, request) if request else None
        before = _asked_for.get(asked) if asked else None
        if before and _still_signed_up(current, before["id"], device):
            return copy.deepcopy(before)
        if _last_call(current) == 0:
            raise LastCallPassed()
        if _waiting_of(current, device) >= current["signup"]["limit"]:
            raise TooManyWaiting()
        if len(current["inbox"]) >= INBOX_MAX:
            raise InboxFull()
        if address and _filed_by(current, address) >= INBOX_PER_ADDRESS:
            raise InboxFull()
        if not same:
            held = _held_for_another(current, name, device, sung)
            if held:
                raise NameTaken(held)
        others = clean_partners(partners, name)
        signup = {
            "id": f"g{uuid.uuid4().hex[:12]}",
            "singer": name,
            **({"partners": others} if others else {}),
            **({"first": True} if first is True and current["signup"]["first_timers"] else {}),
            "source": source,
            "device": device,
            "at": int(time.time()),
        }
        night = copy.deepcopy(current)
        night["inbox"].append(signup)
        # Signing up again is the phone's answer to a song the host did not keep
        night["gone"] = [g for g in night["gone"] if g["device"] != device]
        _commit(room, night)
        if address:
            # Written down only once the sign-up is saved. The oldest go first: a sign-up
            # that old was collected long ago
            while len(_filed_from) >= 4 * INBOX_MAX:
                _filed_from.pop(next(iter(_filed_from)))
            _filed_from[signup["id"]] = address
        if asked:
            while len(_asked_for) >= ASKED_FOR_MAX:
                _asked_for.pop(next(iter(_asked_for)))
            _asked_for[asked] = copy.deepcopy(signup)
        return copy.deepcopy(signup)


def take_back(signup_id: str, device: str, room: str = MAIN_ROOM) -> None:
    """A guest takes back a sign-up of their own. One the host has not collected leaves the
    inbox; one in the queue stays there until the host screen has taken it off. Either way
    the host is told (``cancels``). Asked twice, it is taken back once.

    Raises NotTheirs for a song this phone has not got waiting (another phone's, one that
    was sung or taken off, one that never was), OnStage for the one being sung, and OSError
    when the disk refuses the write."""
    with _write_lock, _lock:
        current = _night(room)
        pending = any(s["id"] == signup_id and s["device"] == device for s in current["inbox"])
        if not pending:
            if not device or current["taken"].get(signup_id) != device:
                raise NotTheirs()
            # Collected a moment ago and not saved with the queue yet: the host is told all
            # the same, and takes it off when it gets there
            entry = next((e for e in current["queue"] if e["id"] == signup_id), None)
            if entry and entry["status"] == "playing":
                raise OnStage()
            if entry and entry["status"] != "waiting":
                raise NotTheirs()
            if signup_id in current["cancels"]:
                return
        night = copy.deepcopy(current)
        night["inbox"] = [s for s in night["inbox"] if s["id"] != signup_id]
        told = [c for c in night["cancels"] if c != signup_id]
        night["cancels"] = [*told, signup_id][-CANCELS_KEPT:]
        _commit(room, night)


def _their_waiting(night: dict[str, Any], signup_id: str, device: str) -> dict[str, Any] | None:
    """The queue entry of a song this phone has waiting in the line, or None for one the
    host collected a moment ago and has not saved with the queue yet. Raises NotTheirs for a
    song that is not this phone's to change (another phone's, one that was sung or taken
    off, one it has taken back, one that never was) and OnStage for the one being sung."""
    if not device or night["taken"].get(signup_id) != device or signup_id in night["cancels"]:
        raise NotTheirs()
    entry = next((e for e in night["queue"] if e["id"] == signup_id), None)
    if entry and entry["status"] == "playing":
        raise OnStage()
    if entry and entry["status"] != "waiting":
        raise NotTheirs()
    return entry


def _same_song(one: dict[str, Any], other: dict[str, Any]) -> bool:
    """Whether two sources are the same library song or the same video."""
    return (
        one.get("kind") == other.get("kind")
        and one.get("projectId") == other.get("projectId")
        and one.get("videoId") == other.get("videoId")
    )


def change_song(signup_id: str, source: dict[str, Any], device: str, room: str = MAIN_ROOM) -> None:
    """A guest sings another song in the place a sign-up of their own holds. One the host
    has not collected gets the song there and then; one in the queue keeps its song until
    the host screen has changed it. Either way the host is told (``changes``): a host that
    added the sign-up in the seconds before it learned of the new song then changes it. A
    song asked for after another replaces that one.

    Raises NotTheirs and OnStage as ``_their_waiting`` does, and OSError when the disk
    refuses the write."""
    with _write_lock, _lock:
        current = _night(room)
        night = copy.deepcopy(current)
        pending = next(
            (s for s in night["inbox"] if s["id"] == signup_id and s["device"] == device), None
        )
        if pending:
            pending["source"] = source
        else:
            _their_waiting(current, signup_id, device)
        asked = [
            c for c in night["changes"] if not (c["entry"] == signup_id and c["kind"] == "song")
        ]
        change = {
            "id": f"c{uuid.uuid4().hex[:12]}",
            "entry": signup_id,
            "kind": "song",
            "source": source,
        }
        night["changes"] = [*asked, change][-CHANGES_KEPT:]
        _commit(room, night)


def go_later(signup_id: str, device: str, room: str = MAIN_ROOM) -> None:
    """A guest lets the singer behind them go first: their song moves one place back, once
    the host screen has moved it (``changes``). Asked again before the host has, it is moved
    once.

    Raises NotTheirs and OnStage as ``_their_waiting`` does (a sign-up the host has not
    collected holds no place yet: NotTheirs), NobodyBehind for the last song in the line,
    and OSError when the disk refuses the write."""
    with _write_lock, _lock:
        current = _night(room)
        entry = _their_waiting(current, signup_id, device)
        if entry is not None:
            waiting = [e["id"] for e in current["queue"] if e["status"] == "waiting"]
            if waiting[-1] == signup_id:
                raise NobodyBehind()
        if any(c["entry"] == signup_id and c["kind"] == "later" for c in current["changes"]):
            return
        night = copy.deepcopy(current)
        change = {"id": f"c{uuid.uuid4().hex[:12]}", "entry": signup_id, "kind": "later"}
        night["changes"] = [*night["changes"], change][-CHANGES_KEPT:]
        _commit(room, night)


def song_told(entry: dict[str, Any]) -> str:
    """The song of a queue entry as a guest is told it. A song the roulette drew
    (``services/show_roulette``) is not told before the host has spun the wheel for the
    room: until then it is "Karaoke roulette". Once spun it is the song's own name, not the
    title of the video it is sung to."""
    roulette = entry.get("roulette")
    if isinstance(roulette, dict):
        if roulette.get("shown") is not True:
            return ROULETTE_NAME
        song = roulette.get("song")
        if isinstance(song, dict) and isinstance(song.get("title"), str) and song["title"]:
            return song["title"]
    return entry["source"]["title"]


def line(device: str = "", room: str = MAIN_ROOM) -> dict[str, Any]:
    """The night as a guest sees it: its name and theme, who is on, who is waiting in order (names and
    songs, a duet or a group by all its names, with this phone's own marked), this phone's sign-ups the host has not collected
    yet, and whether a sign-up waits for the host to add it (``held``). This phone's own
    songs carry the ``id`` they are taken back by; one it has taken back is ``leaving`` until
    the host screen has taken it off the queue. The song on stage is marked ``yours`` for
    the phone that signed up for it, and for nobody else. ``sung`` is how many songs of the queue
    have been sung: when it moves a song has ended, and a phone reads its setlist again.
    A roulette's song is told as ``song_told`` tells it.

    While the host screen has yet to do what this phone asked of a song of its own, the
    song says so: ``changing`` is the title of the song it will be sung to instead, and
    ``later`` that it moves one place back. While the show is moving (a song is on, or one
    was within ``MOVING_AFTER_SONG_SEC``), each of the phone's own songs in the line has a
    rough ``wait`` in seconds until it is called (``show_wait.waits``), guessed from what
    the host screen last said is left of the song on stage. A singer the host has put on
    ``hold`` (called, and not there) says so: they keep their place, and the ones behind
    them are called meanwhile. ``gone`` lists this phone's songs that the host did not
    keep, each with ``why`` (``_gone``), until the phone signs up again; it is left out
    while there are none. ``moving`` is there, and true, while the singing has begun: a
    song is on, or one was within ``MOVING_AFTER_SONG_SEC``. ``host_away`` is there, and
    true, once no host screen has been heard from for ``GUEST_HOST_AWAY_SEC``: unlike
    ``host_on``, which a few missed heartbeats turn off, it is for telling a guest."""
    # Here, not at the top: show_remote reads this module. And before the lock is taken:
    # it has a lock of its own
    from backend.services import show_remote

    left = show_remote.song_left(room, host_id(room))
    with _lock:
        night = _night(room)
        theirs = {entry for entry, owner in night["taken"].items() if owner == device and device}
        cancels = set(night["cancels"])
        on_stage = next((e for e in night["queue"] if e["status"] == "playing"), None)
        songs = {c["entry"]: c["source"] for c in night["changes"] if c["kind"] == "song"}
        later = {c["entry"] for c in night["changes"] if c["kind"] == "later"}
        host = _host(room)
        moving = host is not None and (
            host["playing"] or time.time() - host["sang_at"] < MOVING_AFTER_SONG_SEC
        )
        ahead = show_wait.waits(night["queue"], left) if moving and theirs else {}
        # Whether the singing has begun, as steadily as it can be said: a host screen that
        # misses a few heartbeats has not stopped the night. A phone first in a line nobody
        # is singing through is "first", not "up": the doors may have opened half an hour
        # before the first song
        seen = _hosts.get((str(state_file()), room))
        singing = seen is not None and (
            (seen["playing"] and time.time() - seen["seen_at"] < HOST_AWAY_SEC)
            or time.time() - seen["sang_at"] < MOVING_AFTER_SONG_SEC
        )

        def own(entry: dict[str, Any]) -> dict[str, Any]:
            # Only the phone's own: an id is what a song is taken back or changed by
            told: dict[str, Any] = {"id": entry["id"], "leaving": entry["id"] in cancels}
            song = songs.get(entry["id"])
            # Changed on the host screen already, though it has yet to say so: no longer news
            if song and not _same_song(song, entry["source"]):
                told["changing"] = song["title"]
            if entry["id"] in later:
                told["later"] = True
            if entry["id"] in ahead and entry["id"] not in cancels:
                told["wait"] = ahead[entry["id"]]
            return told

        return {
            "title": night["title"],
            "theme": night["theme"],
            "open": night["signup"]["open"],
            # Whether a sign-up waits for the host to add it (a ticket is handed over)
            "held": not night["signup"]["auto"],
            "host_on": _host(room) is not None,
            "now": (
                {
                    "singer": billed(on_stage),
                    "title": song_told(on_stage),
                    # This phone's own song is the one on: its singer is not asked to cheer
                    **({"yours": True} if on_stage["id"] in theirs else {}),
                }
                if on_stage
                else None
            ),
            "waiting": [
                {
                    "singer": billed(e),
                    "title": song_told(e),
                    "yours": e["id"] in theirs,
                    **({"hold": True} if e.get("hold") is True else {}),
                    **(own(e) if e["id"] in theirs else {}),
                }
                for e in night["queue"]
                if e["status"] == "waiting"
            ],
            "pending": [
                {"id": s["id"], "singer": billed(s), "title": s["source"]["title"]}
                for s in night["inbox"]
                if device and s["device"] == device
            ],
            "limit": night["signup"]["limit"],
            # A first-timers night: the phone asks whether it is its singer's first time
            "first_timers": night["signup"]["first_timers"],
            # Seconds left of the host's last call, 0 once it is over: no new songs then
            **({} if (last_call := _last_call(night)) is None else {"last_call": last_call}),
            # No host screen has been heard from for a while (or since the server started):
            # a sign-up is kept, and nobody is there to add it yet
            **(
                {"host_away": True}
                if seen is None or time.time() - seen["seen_at"] > GUEST_HOST_AWAY_SEC
                else {}
            ),
            # The singing has begun (a song is on, or one was within the last minutes)
            **({"moving": True} if singing else {}),
            # This phone's songs the host did not keep, and why, until it signs up again
            **(
                {"gone": [{"title": g["title"], "why": g["why"]} for g in mine_gone]}
                if (mine_gone := [g for g in night["gone"] if device and g["device"] == device])
                else {}
            ),
            "sung": sum(1 for e in night["queue"] if e["status"] == "done"),
        }


def own_videos(device: str, room: str = MAIN_ROOM) -> dict[str, str]:
    """The YouTube videos this phone has waiting in the queue, by the id of each entry: for
    the route to say which of them cannot be played (``show_videos`` knows; this module
    must not ask it). Reads memory only."""
    if not device:
        return {}
    with _lock:
        night = _night(room)
        return {
            entry["id"]: entry["source"]["videoId"]
            for entry in night["queue"]
            if entry["status"] == "waiting"
            and night["taken"].get(entry["id"]) == device
            and entry["source"].get("kind") == "youtube"
        }


def host_id(room: str = MAIN_ROOM) -> str | None:
    """The screen that is the room's host now, or None when none has been heard from lately:
    whom a remote's commands are for (``services/show_remote``)."""
    with _lock:
        host = _host(room)
        return str(host["id"]) if host else None


def on_stage(room: str = MAIN_ROOM) -> tuple[str, str] | None:
    """The queue entry on stage in the room, as its id and the phone that signed it up ("" for
    one the host added), or None while nobody is singing: what a guest's love is for
    (``services/show_loves``). Reads memory only."""
    with _lock:
        night = _night(room)
        entry = next((e for e in night["queue"] if e["status"] == "playing"), None)
        if entry is None:
            return None
        return str(entry["id"]), str(night["taken"].get(entry["id"]) or "")


def night_id(room: str = MAIN_ROOM) -> str:
    """Which night the room's host screen is running: what "Start a new night" replaces, and
    what the history keeps a night's songs under."""
    with _lock:
        return str(_night(room)["night"])


# --- For the copies of videos ---------------------------------------------------------------


def queued_videos() -> set[str]:
    """The YouTube videos somebody is still to sing to, in any room: waiting in a queue, on
    stage, or signed up for and not yet collected by the host. Only of nights saved within
    QUEUED_VIDEOS_SEC: a queue nobody came back to stops holding on to anything. Their
    copies are the ones the size limit must not remove (``show_videos.evict``)."""
    since = time.time() - QUEUED_VIDEOS_SEC
    videos: set[str] = set()
    with _lock:
        for night in _all_rooms().values():
            if night["saved_at"] < since:
                continue
            sources = [e["source"] for e in night["queue"] if e["status"] in ("waiting", "playing")]
            sources += [signup["source"] for signup in night["inbox"]]
            videos.update(s["videoId"] for s in sources if s.get("kind") == "youtube")
    return videos


def videos_by_need() -> list[str]:
    """The YouTube videos of every room's queue in the order their singers need them: the
    ones on stage, then the waiting ones as they stand in line, each room's next singer
    before any room's second. What the copies are fetched in the order of
    (``show_videos``): a singer at the microphone must not wait for the copies of people
    who sing in half an hour. Reads memory only."""
    since = time.time() - QUEUED_VIDEOS_SEC
    on_stage: list[str] = []
    waiting: list[tuple[int, str]] = []
    with _lock:
        for night in _all_rooms().values():
            if night["saved_at"] < since:
                continue
            place = 0
            for entry in night["queue"]:
                source = entry["source"]
                if entry["status"] not in ("waiting", "playing"):
                    continue
                if entry["status"] == "waiting":
                    place += 1
                if source.get("kind") != "youtube":
                    continue
                if entry["status"] == "playing":
                    on_stage.append(source["videoId"])
                else:
                    waiting.append((place, source["videoId"]))
    ordered = on_stage + [video for _, video in sorted(waiting, key=lambda item: item[0])]
    return list(dict.fromkeys(ordered))


# --- For the library ------------------------------------------------------------------------


def holds_song(*ids: str) -> str | None:
    """Whether a show that is on still needs a song of the library, named by any of ``ids``
    (its id, its track id): "stage" while it is being sung in some room, "queue" while a
    singer waits for it or a guest signed up for it and the host has not collected them,
    None otherwise. What the studio may not delete or re-make the stems of meanwhile
    (``services/show_hold``): either takes the file a host screen is playing, or is about to.

    Only of rooms whose show is on (``_on``, the rule that holds an update back): a queue
    whose host screen was closed, or was left open with its last singers still listed, holds
    on to nothing. A song that was sung or skipped is not needed either."""
    wanted = {song for song in ids if song}
    if not wanted:
        return None
    now = time.time()
    path = str(state_file())
    held: str | None = None
    with _lock:
        rooms = _all_rooms()
        for file, room in list(_hosts):
            night = rooms.get(room)
            if file != path or night is None or not _on(path, room, now):
                continue
            for entry in night["queue"]:
                if entry["status"] not in ("waiting", "playing"):
                    continue
                if entry["source"].get("projectId") not in wanted:
                    continue
                if entry["status"] == "playing":
                    return "stage"
                held = "queue"
            if any(signup["source"].get("projectId") in wanted for signup in night["inbox"]):
                held = "queue"
    return held


# --- For the updater ----------------------------------------------------------------------


def _on(path: str, room: str, now: float) -> bool:
    """Whether the room's show is on (``active`` says what that takes). Call it with _lock
    held."""
    host = _hosts.get((path, room))
    if host is None or now - host["seen_at"] >= HOST_AWAY_SEC:
        return False
    stirred = max(host["sang_at"], _stirred.get((path, room), 0.0))
    return bool(host["playing"]) or now - stirred < ACTIVE_AFTER_SEC


def active() -> bool:
    """Whether a show is on in any room: a host screen is there, and a song is playing or
    something happened in the room within the last hour (``ACTIVE_AFTER_SEC``): a song
    played, the host changed the night (its queue, its name, whether sign-up is open), a
    guest signed up, changed their song or took it back.

    So the doors being open counts, with people signing up and house music on before
    anybody sings, and so does a break. A host screen nobody has touched for an hour does
    not, whatever it still shows. "There" is looser here than for being the host
    (``HOST_AWAY_SEC``, not ``HOST_FRESH_SEC``): a browser that hides the host screen's
    window slows its heartbeat to about once a minute, and the room is still singing."""
    now = time.time()
    path = str(state_file())
    with _lock:
        return any(_on(path, room, now) for (file, room) in _hosts if file == path)


def forget_hosts() -> None:
    """Forgets who hosts and what is in memory (tests start each case from the files)."""
    global _boot_at
    with _lock:
        _hosts.clear()
        _rooms.clear()
        _stirred.clear()
        _filed_from.clear()
        _asked_for.clear()
        _boot_at = time.time()
