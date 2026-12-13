"""A guest's way in to a show: the venue's sign-up code.

Somebody in the room scans the QR the host shows (on the TV between singers, or printed on
the venue's paper slips) and signs up from their phone. The QR carries a short code, sent in
``X-Join-Code``. It opens only what a guest does (``ALLOWED``): reading the line, looking for
a song among the karaoke videos and the venue's own songs, the songs this phone signed up
for before and the room's most sung, the songs they sang tonight (their setlist), leaving a
sign-up for the host to collect, taking one of their own back, asking for a song that
could not be found, cheering the singer who is on (``services/show_cheers``), and loving
the song on stage and finding it again (``services/show_loves``). It
opens nothing of the studio and nothing of the host screen, and it only works
while the host has sign-up open. The code also says which show it is for: each room has its
own (``show_night.room_of_code``).

A guest also has a say over the place they hold in the line: a song of their own is sung
to another song in it, or goes one place later (``show_night.change_song``, ``go_later``).

The code is short, so wrong ones are counted per address and refused past a limit. The
limit is far more generous than the passphrases', and it never refuses the right code: a
bar's phones often share one address, and a few of them holding last month's slip must not
lock the room out (``holds_code``).

``throttle`` bounds what one phone and one address may ask for: every search is a search of
YouTube made by the server.
"""

import re
import threading
import time

from fastapi import HTTPException, Request

from backend.auth import get_client_ip
from backend.services import show_night

CODE_HEADER = "x-join-code"
ENDED_DETAIL = "This sign-up code is not in use. Scan the code on the screen again."
BUSY_DETAIL = "Too many tries from here. Wait a minute and try again."
WRONG_CODES_PER_WINDOW = 30
WINDOW_SEC = 60.0
MAX_TRACKED = 10_000

_READ = frozenset({"GET", "HEAD"})
_POST = frozenset({"POST"})
_DELETE = frozenset({"DELETE"})
_PUT = frozenset({"PUT"})
# What the sign-up code may ask for: (methods, the whole path)
ALLOWED: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = (
    (_READ, re.compile(r"/api/show/line")),
    (_READ, re.compile(r"/api/show/songs")),
    (_READ, re.compile(r"/api/show/sung-here")),
    (_READ, re.compile(r"/api/show/setlist")),
    (_POST, re.compile(r"/api/show/search")),
    (_POST, re.compile(r"/api/show/signups")),
    (_DELETE, re.compile(r"/api/show/signups/[A-Za-z0-9_-]{1,64}")),
    # A song of their own in the line: sung to another song, or one place later
    (_PUT, re.compile(r"/api/show/signups/[A-Za-z0-9_-]{1,64}")),
    (_POST, re.compile(r"/api/show/signups/[A-Za-z0-9_-]{1,64}/later")),
    (_POST, re.compile(r"/api/show/guest-requests")),
    (_POST, re.compile(r"/api/show/cheers")),
    # Loving the song on stage, the songs this phone loved, and a love taken back
    (_POST, re.compile(r"/api/show/loves")),
    (_READ, re.compile(r"/api/show/loves")),
    (_DELETE, re.compile(r"/api/show/loves/[0-9a-f]{16}")),
)

_lock = threading.Lock()
_hits: dict[str, list[float]] = {}


def allows(method: str, path: str) -> bool:
    """Whether a guest may make this request."""
    return any(method in methods and pattern.fullmatch(path) for methods, pattern in ALLOWED)


def presented(request: Request) -> str:
    """The sign-up code a request carries, or ""."""
    return (request.headers.get(CODE_HEADER) or "").strip()


def _recent(key: str, now: float, window: float) -> list[float]:
    hits = [t for t in _hits.get(key, []) if now - t < window]
    if hits:
        _hits[key] = hits
    else:
        _hits.pop(key, None)
    return hits


def throttle(key: str, limit: int, window: float = WINDOW_SEC) -> None:
    """Counts one more of whatever ``key`` names and raises HTTP 429 once there have been
    ``limit`` of them in the window."""
    now = time.time()
    with _lock:
        hits = _recent(key, now, window)
        if len(hits) >= limit:
            retry_after = max(1, int(hits[0] + window - now) + 1)
            raise HTTPException(
                status_code=429, detail=BUSY_DETAIL, headers={"Retry-After": str(retry_after)}
            )
        if len(_hits) >= MAX_TRACKED and key not in _hits:
            _hits.pop(next(iter(_hits)))
        _hits.setdefault(key, []).append(now)


def holds_code(request: Request) -> bool:
    """Whether the request carries the venue's sign-up code while sign-up is open. A wrong
    code counts against its address, and past the limit the address's wrong codes get the
    429 (an HTTPException).

    The right code gets through whatever its address has used up. A bar's phones share one
    address, and the count is theirs together: a few pages left open on a code that is no
    longer in use, or one phone trying codes, would otherwise shut every guest in the room
    out. The limit therefore slows nothing down for a phone that ignores the 429; what keeps
    the code from being guessed is its length (``show_night.CODE_LENGTH`` characters of
    ``CODE_ALPHABET``, about 8.5e11 codes), and all it opens is a guest's sign-up."""
    code = presented(request)
    if not code:
        return False
    if show_night.room_of_code(code) is not None:
        return True
    throttle("join-code|" + get_client_ip(request), WRONG_CODES_PER_WINDOW)
    return False


def guest_room(request: Request) -> str:
    """For a guest's routes: the room the request's code belongs to, and 403 without one.
    The passphrase middleware has let the request through already where there is a
    passphrase; on a studio without one this is the only check, so a sign-up still needs
    the QR."""
    room = show_night.room_of_code(presented(request)) if holds_code(request) else None
    if room is None:
        raise HTTPException(status_code=403, detail=ENDED_DETAIL)
    return room


def forget() -> None:
    """Forgets every count (tests start each case with none)."""
    with _lock:
        _hits.clear()
