"""One gate for what the server downloads from YouTube: how fast, and when to stop.

Every download goes out from one address, the server's own, and YouTube answers an address
that asks too much too fast with "Sign in to confirm you're not a bot" or HTTP 429, for
every song, for hours. Nothing spaced the downloads out: a pasted playlist of house music
was fetched back to back, and a download YouTube had just refused was asked for again with
each of the other clients, which is three more requests into the refusal.

Two rules, used by every download from YouTube (a song, an album, a karaoke video's copy,
house music):

``wait_turn`` before a download starts: downloads begin at least ``gap_seconds`` apart
(YOUTUBE_DOWNLOAD_GAP_SEC, 2 by default, 0 for none), whichever part of the studio asks.
The wait is short and is taken once for a song, not once for each client tried.

``refused`` on an error: whether it is YouTube turning this server away (the bot check, a
429, a session it has rate-limited). Another client is refused the same way, so the caller
stops there instead of trying the rest. ``note_refused`` remembers when, and
``refused_lately`` says so for ``REFUSED_FOR_SEC`` afterwards: work that can wait (the house
music's queue) waits. A song somebody asked for is still tried: one refusal may be over by
the next song, and only trying tells.

In memory, like ``youtube_health``. Nothing here asks YouTube anything.
"""

from __future__ import annotations

import logging
import os
import re
import threading
import time

logger = logging.getLogger("karaoke_backend")

DEFAULT_GAP_SEC = 2.0
# After YouTube refused a download, work that can wait is left for this long
REFUSED_FOR_SEC = 900.0

# What yt-dlp says when YouTube turns the address away, not the video
_REFUSED = re.compile(
    r"not a bot|http error 429|too many requests|rate[- ]limited by youtube", re.IGNORECASE
)

_lock = threading.Lock()
_next_turn = 0.0
_refused_at: float | None = None


def gap_seconds() -> float:
    """The least time between the starts of two downloads from YouTube
    (YOUTUBE_DOWNLOAD_GAP_SEC; 0 for none)."""
    raw = os.getenv("YOUTUBE_DOWNLOAD_GAP_SEC", "").strip()
    if not raw:
        return DEFAULT_GAP_SEC
    try:
        return max(0.0, float(raw))
    except ValueError:
        logger.warning(f"Ignoring invalid YOUTUBE_DOWNLOAD_GAP_SEC={raw!r}")
        return DEFAULT_GAP_SEC


def wait_turn() -> float:
    """Waits until this download may start, ``gap_seconds`` after the one before it, and
    returns how long that was. Downloads asked for at the same moment start in the order
    they asked."""
    global _next_turn
    gap = gap_seconds()
    if gap <= 0:
        return 0.0
    with _lock:
        now = time.monotonic()
        turn = max(now, _next_turn)
        _next_turn = turn + gap
    wait = turn - now
    if wait > 0:
        time.sleep(wait)
    return max(0.0, wait)


def refused(error: BaseException | str | None) -> bool:
    """Whether ``error`` is YouTube turning this server away (its bot check, a 429, a
    rate-limited session), which another client or another upload meets the same way."""
    return bool(error) and bool(_REFUSED.search(str(error)))


def note_refused() -> None:
    """YouTube has just refused a download."""
    global _refused_at
    with _lock:
        _refused_at = time.monotonic()
    logger.warning("YouTube refused a download from this server; not trying its other clients")


def note_worked() -> None:
    """A download from YouTube has just worked: it is not refusing this server."""
    global _refused_at
    with _lock:
        _refused_at = None


def refused_lately() -> float:
    """How many seconds are left of the wait after YouTube's last refusal, 0 when it has
    not refused lately or something has worked since."""
    with _lock:
        if _refused_at is None:
            return 0.0
        return max(0.0, REFUSED_FOR_SEC - (time.monotonic() - _refused_at))


def forget() -> None:
    """Forgets the last download and the last refusal (between tests)."""
    global _next_turn, _refused_at
    with _lock:
        _next_turn = 0.0
        _refused_at = None
