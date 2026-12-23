"""Says that a long step which reports nothing of its own is still going.

A song's heartbeat is written with its progress, and some steps have none to give for a
minute or more: a cloud job waiting for a GPU, its audio being sent up and its stems coming
back, a model being loaded before it listens. The song's screen read that silence as "No
update from the server", on nearly every song made on the cloud.

``ticking(tick)`` calls ``tick`` every few seconds for as long as its block runs, on a
thread of its own, because those steps block the job's thread inside one call. The step
decides what a tick is: the callers here send their last progress again, which moves the
heartbeat and nothing else. A tick that raises is dropped: the step's own loop is what
notices a cancel.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager

logger = logging.getLogger(__name__)

# Well under the 15 seconds after which the song's screen says the server is quiet
EVERY_SECONDS = 5.0


@contextmanager
def ticking(tick: Callable[[], None] | None, every: float | None = None) -> Iterator[None]:
    """Calls ``tick`` every ``every`` seconds (EVERY_SECONDS) while the block runs."""
    if tick is None:
        yield
        return
    stop = threading.Event()
    interval = EVERY_SECONDS if every is None else every

    def run() -> None:
        while not stop.wait(interval):
            try:
                tick()
            except Exception:
                logger.debug("A still-going tick failed", exc_info=True)

    thread = threading.Thread(target=run, name="still-going", daemon=True)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join(timeout=1)
