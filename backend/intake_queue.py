"""A new song's wait for one of the server's job slots (``WORKER_SEMAPHORE``).

The server makes ``MAX_CONCURRENT_JOBS`` things at a time, and a song started while the
slots are taken waits here, with status ``queued``.

It waits in short steps and looks between them whether it is still wanted. It used to block
until a slot was free: a queued song that was cancelled or deleted showed as such at once,
but its job and its cancel event stayed until a running song ended, so the server went on
counting it as work in progress and an update waited for it.

While it waits the song says so (``status_detail``): how many songs are ahead of it and
about when it starts, where that can be told. It used to say nothing at all, "Waiting to
start" on a server that looked idle. The time is worked out from what is known: the time
left of each song being made, and the usual time of each song ahead in the line. Songs
start in the order they began to wait, so "2 songs ahead" stays true (songs started
together, an album's, in the order they were picked: line_up). A slot held by
other work (a video being made, stems being re-made) has no time to give; if the wait
hangs on one, no time is said.
"""

from __future__ import annotations

import logging
import math
import threading
import time
from collections.abc import Callable

from backend.background_jobs import BUSY_PIPELINE_STATES
from backend.project_store import PROJECTS_LOCK, find_project, save_projects_throttled

logger = logging.getLogger(__name__)

# How often a waiting song looks whether it was cancelled, as the other jobs do
POLL_SECONDS = 0.25
# How often a waiting song says where it stands: under the 15 s after which its screen
# takes the server for quiet
SAY_EVERY_SECONDS = 5.0


# How long a place kept for a song whose job has not begun yet is held (line_up)
HELD_SECONDS = 10.0


class _Waiter:
    """A song in the line: its id, and how long it usually takes once it starts.
    ``held_until`` is set on a place kept for a song whose job has not begun yet."""

    def __init__(
        self,
        project_id: str,
        usual: Callable[[], float | None] | None,
        held_until: float | None = None,
    ):
        self.project_id = project_id
        self._usual = usual
        self._seconds: float | None = None
        self._asked = False
        self.held_until = held_until

    def arrive(self, usual: Callable[[], float | None] | None) -> None:
        """The song's job has begun and takes the place that was kept for it."""
        self._usual = usual
        self.held_until = None

    def usual_seconds(self) -> float | None:
        if not self._asked:
            self._asked = True
            try:
                value = self._usual() if self._usual else None
                self._seconds = float(value) if value and value > 0 else None
            except Exception:
                logger.debug("No usual time for a waiting song", exc_info=True)
        return self._seconds


# The songs waiting for a slot, first come first
_line: list[_Waiter] = []
_line_lock = threading.Lock()


def line_up(project_ids: list[str]) -> None:
    """Keeps places in the line, in this order, for songs whose jobs are about to begin:
    the songs picked from an album, started together, are then made in the album's order
    whichever of their threads runs first. A place nobody takes within HELD_SECONDS is
    given up, so a job that never begins holds nobody back."""
    until = time.monotonic() + HELD_SECONDS
    with _line_lock:
        _line.extend(_Waiter(project_id, None, until) for project_id in project_ids)


def _take_place(project_id: str, usual: Callable[[], float | None] | None) -> _Waiter:
    """The song's place in the line: the one kept for it, else a new one at the end."""
    with _line_lock:
        for waiter in _line:
            if waiter.project_id == project_id and waiter.held_until is not None:
                waiter.arrive(usual)
                return waiter
        waiter = _Waiter(project_id, usual)
        _line.append(waiter)
        return waiter


def _first_in_line(waiter: _Waiter) -> bool:
    """Whether the song is at the head of the line, past the places nobody came for."""
    now = time.monotonic()
    with _line_lock:
        _line[:] = [w for w in _line if w.held_until is None or w.held_until > now]
        return bool(_line) and _line[0] is waiter


def _unwanted(project_id: str, cancel_event: threading.Event) -> bool:
    """Whether the song waiting was cancelled or deleted meanwhile."""
    if cancel_event.is_set():
        return True
    proj = find_project(project_id)
    return proj is None or proj.get("status") == "cancelled"


def wait_seconds(
    slots: int, running: list[float | None], ahead: list[float | None]
) -> float | None:
    """Seconds until a slot is free for a song with ``ahead`` songs before it in the line.

    ``running`` holds the seconds left of each job that has a slot and ``ahead`` the usual
    time of each song before this one; None where it is not known. None when the answer
    hangs on a time that is not known."""
    free_at = [math.inf if left is None else max(0.0, float(left)) for left in running]
    free_at += [0.0] * max(0, slots - len(free_at))
    for usual in ahead:
        free_at.sort()
        free_at[0] = math.inf if usual is None else free_at[0] + max(0.0, float(usual))
    wait = min(free_at) if free_at else math.inf
    return None if math.isinf(wait) else wait


def waiting_words(ahead: int, seconds: float | None) -> str:
    """What a waiting song says: how many songs are before it and about when it starts."""
    if ahead <= 0:
        first = "Waiting for the server to finish other work."
    elif ahead == 1:
        first = "Waiting behind 1 other song."
    else:
        first = f"Waiting behind {ahead} other songs."
    if seconds is None:
        return first
    if seconds < 60:
        return f"{first} Less than a minute until this song starts."
    minutes = math.ceil(seconds / 60)
    return f"{first} About {minutes} minutes until this song starts."


def _running_left(main_mod, waiting: set[str]) -> list[float | None]:
    """The seconds left of each job that holds a slot: a song being made says its own
    (``eta_seconds``, as of its heartbeat); any other job has none to give."""
    now_ms = time.time() * 1000
    left: list[float | None] = []
    seen: set[int] = set()
    with PROJECTS_LOCK:
        for proj in list(main_mod.projects.values()):
            if not isinstance(proj, dict) or id(proj) in seen:
                continue
            seen.add(id(proj))
            status = proj.get("status")
            if status not in BUSY_PIPELINE_STATES or status == "queued":
                continue
            if proj.get("id") in waiting:
                continue
            eta, beat = proj.get("eta_seconds"), proj.get("heartbeat")
            if isinstance(eta, (int, float)) and isinstance(beat, (int, float)):
                left.append(max(0.0, float(eta) - max(0.0, (now_ms - beat) / 1000)))
            else:
                left.append(None)
    total = _slots()
    held = total - int(getattr(main_mod.WORKER_SEMAPHORE, "_value", 0) or 0)
    # Slots taken by something that is not a song being made
    left += [None] * max(0, held - len(left))
    # Soonest first, and no more jobs than there are slots
    left.sort(key=lambda value: math.inf if value is None else value)
    return left[:total] if len(left) > total else left


def _slots() -> int:
    from backend import config

    return max(1, int(getattr(config, "MAX_CONCURRENT_JOBS", 2) or 2))


def _say(main_mod, waiter: _Waiter) -> None:
    """Puts on the waiting song where it stands. Never raises."""
    try:
        with _line_lock:
            before = _line[: _line.index(waiter)] if waiter in _line else []
            waiting = {entry.project_id for entry in _line}
        seconds = wait_seconds(
            _slots(),
            _running_left(main_mod, waiting),
            [entry.usual_seconds() for entry in before],
        )
        usual = waiter.usual_seconds()
        with PROJECTS_LOCK:
            proj = find_project(waiter.project_id)
            if not proj or proj.get("status") != "queued":
                return
            proj["status_detail"] = waiting_words(len(before), seconds)
            proj["heartbeat"] = int(time.time() * 1000)
            if seconds is not None and usual is not None:
                # The time left of the whole song, as at every later step
                proj["eta_seconds"] = round(seconds + usual)
            else:
                proj.pop("eta_seconds", None)
            save_projects_throttled()
    except Exception:
        logger.debug("Could not say where a waiting song stands", exc_info=True)


def wait_for_slot(
    project_id: str,
    cancel_event: threading.Event,
    usual: Callable[[], float | None] | None = None,
) -> bool:
    """Waits until the song holds a job slot, saying meanwhile where it stands in the line.
    False, without a slot, once the song is cancelled or deleted: the caller then ends the
    job, which lets go of its cancel event. ``usual`` gives the seconds the song usually
    takes once it starts; it is asked only if the song has to wait."""
    import backend.main as main_mod

    waiter = _take_place(project_id, usual)
    said_at: float | None = None
    try:
        while True:
            first = _first_in_line(waiter)
            # Only the song at the head of the line takes a slot, so songs start in order
            if first and main_mod.WORKER_SEMAPHORE.acquire(timeout=POLL_SECONDS):
                return True
            if not first:
                cancel_event.wait(POLL_SECONDS)
            if _unwanted(project_id, cancel_event):
                return False
            now = time.monotonic()
            if said_at is None or now - said_at >= SAY_EVERY_SECONDS:
                said_at = now
                _say(main_mod, waiter)
    finally:
        with _line_lock:
            if waiter in _line:
                _line.remove(waiter)


def forget() -> None:
    """Empties the line (tests)."""
    with _line_lock:
        _line.clear()
