"""Cheers from the room: what guests tap on their phones while somebody sings.

A guest's page shows a few shapes to tap (a heart, a star, fire, a note: ``KINDS``) while a
song is on. The phone counts the taps and sends them every second or so (``send``); the
room's host screen collects what has come in (``collect``, every second or two while a song
is on stage) and passes it to the stage window, where the shapes float up the edges of the
TV. Nobody's name goes with a cheer, and the server keeps no count of them: a cheer that was
collected is gone from here.

- **Only while the host screen is listening.** A host screen that collects says so by
  collecting: one that has not for ``LISTENING_SEC`` (no song is on, the host turned cheers
  off, or it is a screen from before there were any) is not listening, and cheers sent then
  are dropped. ``listening`` is what a guest's line reads, so a phone shows the shapes only
  where tapping them does something.
- **A phone's share.** One phone gets ``PHONE_CHEERS`` in any ``PHONE_WINDOW_SEC``, however
  it splits them; more are dropped, not refused, since a cheer is not worth an error.
- **A room's share.** At most ``WAITING_MAX`` wait for one collection: a stage window draws
  far fewer than that at once, and a room that sends more is only counted short.

Nothing here is written down: a cheer means nothing after a restart.
"""

from __future__ import annotations

import threading
import time
from typing import Any

from backend.services import show_night
from backend.shared_assets import load

_RULES = load("show_cheers")
# The shapes a phone offers, in the order it shows them
KINDS: tuple[str, ...] = tuple(_RULES["kinds"])
# The most one request brings
PER_SEND = int(_RULES["per_send"])
# The host screen collects every second or two while a song is on; one that has not for
# this long is not listening
LISTENING_SEC = 8.0
# What one phone may send, and in how long
PHONE_CHEERS = 15
PHONE_WINDOW_SEC = 5.0
# Cheers waiting for one collection
WAITING_MAX = 500
# Phones remembered for their share, in one room
PHONES_MAX = 2000
MAX_ROOMS = 400

_lock = threading.Lock()
# (the nights' file, room) -> the cheers waiting for that room's host screen
_rooms: dict[tuple[str, str], dict[str, Any]] = {}


def _room(room: str, now: float) -> dict[str, Any]:
    key = (str(show_night.state_file()), room)
    state = _rooms.get(key)
    if state is None:
        if len(_rooms) >= MAX_ROOMS:
            # Rooms nobody has cheered in or collected from for a while
            for idle in [k for k, s in _rooms.items() if now - s["touched_at"] > 60.0]:
                del _rooms[idle]
        state = _rooms[key] = {
            "touched_at": now,
            "collected_at": 0.0,
            "waiting": {},
            "phones": {},
        }
    state["touched_at"] = now
    return state


def listening(room: str) -> bool:
    """Whether the room's host screen is collecting cheers now."""
    now = time.time()
    with _lock:
        state = _rooms.get((str(show_night.state_file()), room))
        return state is not None and now - state["collected_at"] < LISTENING_SEC


def send(room: str, device: str, cheers: dict[str, int]) -> int:
    """A phone's cheers, by kind. Answers how many were taken: none while the host screen
    is not listening, and no more than the phone's and the room's share. A kind nobody
    offers is not counted."""
    now = time.time()
    with _lock:
        state = _room(room, now)
        if now - state["collected_at"] >= LISTENING_SEC:
            return 0
        phones = state["phones"]
        share = phones.get(device)
        if share is None or now - share[0] >= PHONE_WINDOW_SEC:
            if len(phones) >= PHONES_MAX and device not in phones:
                for old in [d for d, s in phones.items() if now - s[0] >= PHONE_WINDOW_SEC]:
                    del phones[old]
                if len(phones) >= PHONES_MAX:
                    return 0
            share = phones[device] = [now, 0]
        waiting = state["waiting"]
        left = min(PER_SEND, PHONE_CHEERS - share[1], WAITING_MAX - sum(waiting.values()))
        taken = 0
        for kind in KINDS:
            asked = cheers.get(kind, 0)
            count = min(asked if isinstance(asked, int) else 0, left - taken)
            if count <= 0:
                continue
            waiting[kind] = waiting.get(kind, 0) + count
            taken += count
        share[1] += taken
        return taken


def collect(room: str) -> dict[str, int]:
    """The room's host screen takes the cheers that have come in since it last did, by
    kind, and is listening from now on."""
    now = time.time()
    with _lock:
        state = _room(room, now)
        state["collected_at"] = now
        waiting, state["waiting"] = state["waiting"], {}
        return {kind: waiting[kind] for kind in KINDS if waiting.get(kind, 0) > 0}


def forget() -> None:
    """Forgets every room (tests start each case with nothing in memory)."""
    with _lock:
        _rooms.clear()
