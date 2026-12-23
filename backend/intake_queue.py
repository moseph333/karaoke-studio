"""A new song's wait for one of the server's job slots (``WORKER_SEMAPHORE``).

The server makes ``MAX_CONCURRENT_JOBS`` things at a time, and a song started while the
slots are taken waits here, with status ``queued``.

It waits in short steps and looks between them whether it is still wanted. It used to block
until a slot was free: a queued song that was cancelled or deleted showed as such at once,
but its job and its cancel event stayed until a running song ended, so the server went on
counting it as work in progress and an update waited for it.
"""

from __future__ import annotations

import threading

from backend.project_store import find_project

# How often a waiting song looks whether it was cancelled, as the other jobs do
POLL_SECONDS = 0.25


def _unwanted(project_id: str, cancel_event: threading.Event) -> bool:
    """Whether the song waiting was cancelled or deleted meanwhile."""
    if cancel_event.is_set():
        return True
    proj = find_project(project_id)
    return proj is None or proj.get("status") == "cancelled"


def wait_for_slot(project_id: str, cancel_event: threading.Event) -> bool:
    """Waits until the song holds a job slot. False, without one, once the song is
    cancelled or deleted: the caller then ends the job, which lets go of its cancel event."""
    import backend.main as main_mod

    while not main_mod.WORKER_SEMAPHORE.acquire(timeout=POLL_SECONDS):
        if _unwanted(project_id, cancel_event):
            return False
    return True
