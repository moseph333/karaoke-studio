"""A show run from the host's phone: what passes between a remote and the host screen.

The host screen on the karaoke computer plays the songs and orders the queue, and stays the
only screen that does (``services/show_night``). A host who stands at the bar opens a
**remote** on their phone (``/?remote=1``). It is not a second host: it reads the night as
the host screen last saved it, and it asks the host screen to do things.

- **Commands.** The remote leaves a command (``send``): start this singer, pause, take that
  one off the queue, add a singer with their song. The host screen collects the commands
  with its heartbeat (``host_beat``), carries each out as if its own button had been
  pressed, and says on a later heartbeat which it has carried out (``ran``). Until then a
  command is handed over again, so one whose answer was lost is not lost; the host screen
  tells them apart by their ids and runs each once. A command nobody collected within
  ``COMMAND_FRESH_SEC`` is dropped: a pause that arrives a minute late would stop the wrong
  song.
- **What the player is doing.** The queue says who is on, not whether their song plays or
  where it is. The host screen says that with its heartbeat (``status``), and the remote
  reads it (``watch``) with how old it is.
- **Whether a remote is there.** Reading says so. The host screen is told with its
  heartbeat's answer (``remote``) and then says it is there more often, so a press on the
  phone is on stage within about a second.

Nothing here is written down: commands and a player's state mean nothing after a restart.
A remote needs the sign-in a host screen needs (``show_auth.ALLOWED``); a guest's sign-up
code opens none of it.
"""

from __future__ import annotations

import copy
import threading
import time
from collections import deque
from typing import Any

from backend.services import show_night

# A remote reads every second or two while its page is in front; one not heard from for
# this long is gone (a phone back in a pocket)
WATCH_FRESH_SEC = 12.0
# How long a command waits for the host screen to collect it
COMMAND_FRESH_SEC = 20.0
# Commands waiting for one room's host screen: this many means nobody is collecting
COMMANDS_MAX = 60
# The ids of the commands a room's host carried out lately, so one sent again is not run again
RAN_KEPT = 300
# What the host screen last said of its player counts for this long
STATUS_FRESH_SEC = 20.0
MAX_ROOMS = 400

_lock = threading.Lock()
# (the nights' file, room) -> what passes between that room's remotes and its host screen
_rooms: dict[tuple[str, str], dict[str, Any]] = {}


class TooMany(Exception):
    """As many commands wait as a room keeps: the host screen is not collecting them."""


def _room(room: str, now: float) -> dict[str, Any]:
    key = (str(show_night.state_file()), room)
    state = _rooms.get(key)
    if state is None:
        if len(_rooms) >= MAX_ROOMS:
            # Rooms nobody has watched or run for a while: nothing of theirs is worth keeping
            for idle in [k for k, s in _rooms.items() if now - s["touched_at"] > 60.0]:
                del _rooms[idle]
        state = _rooms[key] = {
            "touched_at": now,
            "watched_at": 0.0,
            "host": "",
            "status": None,
            "status_at": 0.0,
            "commands": [],
            "ran": deque(maxlen=RAN_KEPT),
        }
    state["touched_at"] = now
    state["commands"] = [c for c in state["commands"] if now - c["at"] < COMMAND_FRESH_SEC]
    return state


def _handed(command: dict[str, Any]) -> dict[str, Any]:
    """A command as the host screen is handed it: without when it was left."""
    return {key: copy.deepcopy(value) for key, value in command.items() if key != "at"}


def host_beat(
    room: str, host_id: str, status: dict[str, Any] | None, ran: list[str]
) -> dict[str, Any]:
    """The room's host screen says what its player is doing and which commands it has
    carried out. Answers whether a remote is there (``remote``) and the commands still to
    carry out (``commands``), the oldest first."""
    now = time.time()
    with _lock:
        state = _room(room, now)
        if state["host"] != host_id:
            # Another screen has the show: what the last one said of its player is not its
            state.update(host=host_id, status=None, status_at=0.0)
        if status is not None:
            state.update(status=status, status_at=now)
        done = set(ran)
        if done:
            state["ran"].extend(c["id"] for c in state["commands"] if c["id"] in done)
            state["commands"] = [c for c in state["commands"] if c["id"] not in done]
        return {
            "remote": now - state["watched_at"] < WATCH_FRESH_SEC,
            "commands": [_handed(c) for c in state["commands"]],
        }


def watch(room: str, host_id: str | None) -> dict[str, Any]:
    """A remote reads the room: what the host screen (``host_id``, None when none is there)
    last said of its player (``status``, with its ``age`` in seconds; None when it has said
    nothing lately) and the ids of this room's commands not carried out yet (``waiting``).
    Reading is how the host screen learns that a remote is there."""
    now = time.time()
    with _lock:
        state = _room(room, now)
        state["watched_at"] = now
        age = now - state["status_at"]
        fresh = (
            state["status"] is not None
            and host_id is not None
            and state["host"] == host_id
            and age < STATUS_FRESH_SEC
        )
        return {
            "status": {**copy.deepcopy(state["status"]), "age": round(age, 2)} if fresh else None,
            "waiting": [c["id"] for c in state["commands"]],
        }


def song_left(room: str, host_id: str | None) -> tuple[str, float] | None:
    """The entry on stage and how many seconds of its song are left, as the room's host
    screen (``host_id``) last said; None when it has said nothing lately, or nothing of a
    song with a length. It is what a guest's wait is guessed from (``services/show_wait``).
    Unlike ``watch``, asking does not say a remote is there."""
    now = time.time()
    with _lock:
        state = _rooms.get((str(show_night.state_file()), room))
        if not state or host_id is None or state["host"] != host_id or state["status"] is None:
            return None
        age = now - state["status_at"]
        status = state["status"]
        entry, duration = status.get("entry"), status.get("duration") or 0
        if age >= STATUS_FRESH_SEC or not entry or duration <= 0:
            return None
        # A song that plays has moved on since the screen said where it was
        at = (status.get("time") or 0) + (age if status.get("playing") else 0)
        return str(entry), max(0.0, float(duration) - at)


def send(room: str, command: dict[str, Any]) -> list[str]:
    """Leaves a command for the room's host screen. One whose id is waiting already, or was
    carried out lately, is not left again. Answers the ids waiting. Raises TooMany."""
    now = time.time()
    with _lock:
        state = _room(room, now)
        known = command["id"] in state["ran"] or any(
            c["id"] == command["id"] for c in state["commands"]
        )
        if not known:
            if len(state["commands"]) >= COMMANDS_MAX:
                raise TooMany()
            state["commands"].append({**command, "at": now})
        return [c["id"] for c in state["commands"]]


def forget() -> None:
    """Forgets every room (tests start each case with nothing in memory)."""
    with _lock:
        _rooms.clear()
