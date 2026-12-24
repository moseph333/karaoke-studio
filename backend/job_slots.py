"""Who may start heavy local work: a job slot, and enough free memory to run it.

The server makes ``MAX_CONCURRENT_JOBS`` things at a time. While a show is on, that drops
to one: a karaoke night and two Fast separations together took more of a small server's
memory than a night should. Heavy local work also waits while the machine has less than
``HEAVY_MIN_FREE_MB`` free, so a second job does not start into a swap-less box that is
already holding a separation.
"""

from __future__ import annotations

import threading
import time
from typing import Any

from backend import config

# Fast Demucs on a 12-second clip peaked at about 1.1 GB with its child process; two at
# once peaked at about 2.3 GB. Leave room for the server itself
HEAVY_MIN_FREE_MB = 1536

_gate = threading.Lock()


def available_mb() -> int | None:
    """Megabytes the machine can still give, or None when that cannot be read."""
    try:
        with open("/proc/meminfo", encoding="utf-8") as info:
            for line in info:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) // 1024
    except (OSError, ValueError, IndexError):
        return None
    return None


def memory_ready() -> bool:
    """Whether heavy local work may start. Unreadable memory is treated as enough."""
    avail = available_mb()
    return avail is None or avail >= HEAVY_MIN_FREE_MB


def slots_now() -> int:
    """How many jobs may run at once: one while a show is on, else MAX_CONCURRENT_JOBS."""
    n = max(1, int(getattr(config, "MAX_CONCURRENT_JOBS", 2) or 2))
    try:
        from backend.services import show_night

        if show_night.active():
            return 1
    except Exception:
        return n
    return n


def _held(sem: Any) -> int:
    total = max(1, int(getattr(config, "MAX_CONCURRENT_JOBS", 2) or 2))
    return total - int(getattr(sem, "_value", 0) or 0)


def acquire(sem: Any, timeout: float) -> bool:
    """Takes a job slot when memory is free and, during a show, no other job holds one."""
    deadline = time.monotonic() + timeout
    while True:
        with _gate:
            if memory_ready() and _held(sem) < slots_now() and sem.acquire(blocking=False):
                return True
        left = deadline - time.monotonic()
        if left <= 0:
            return False
        time.sleep(min(0.05, left))
