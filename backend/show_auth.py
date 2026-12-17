"""A sign-in that only runs a show: whoever knows SHOW_PASSWORD.

A show (the host screen of a karaoke night, ``/?show=1``) may be run by somebody who should
not have the studio: a venue's host needs the queue, the library's songs and the karaoke
videos, not the means to edit or delete anything. SHOW_PASSWORD is a second passphrase for
them. The host screen trades it for a show token (signed like a session token, with a key of
its own, good for seven days), sent in ``X-Show-Token`` and, for the media a page loads by
itself (the song's audio, a video's copy, the cover art), in the ``show_token`` cookie.

A show token opens only what a show reads (``ALLOWED``): the list of songs, one song, its
cover art (as the stage and as lists draw it), the capabilities, the YouTube search, the
show's video routes, the roulette's draw, the night and the phone that runs it
(``services/show_remote``), the request list (to read and to add to, never to remove from), the
venue's own do-not-play list (to read, add to and remove from: ``services/show_blocklist``),
its house music (to read, look for songs for, add to, remove from and play:
``services/show_music``),
what the room's shows have sung (to read, never to remove a night from:
``services/show_history``; and its numbers, ``services/show_stats``) and the media under
``/static``. Anything else answers 403, never 401: the studio takes a
401 from any route to mean its session ended. With SHOW_PASSWORD unset there are no show tokens and the show is run
with the studio passphrase; on a server with no studio passphrase everything is open anyway.

On such a server (both passphrases set) a night is the show sign-in's alone: what only a
host screen or its remote asks (``HOSTS_ONLY``: becoming a room's host, saving its night,
collecting its sign-ups and cheers, a remote's commands) needs a show token even from a
request with a studio session, and answers 403 with ``NEEDS_SHOW_HEADER`` without one. The
studio and a show share the server, and whoever holds the studio passphrase is not thereby
the host of somebody's night: the owner knows both and types the show's at the host screen.
The studio still reads a night, and the venue's lists are left as they were.

Wrong show passphrases are limited per address like wrong studio ones (the same counts and
window), but counted apart from them, as the admin passphrase's are. The limit holds guesses
back, never a show token that is still good: see ``holds_token``.
"""

import hmac
import re

from fastapi import HTTPException, Request

from backend import config
from backend.auth import (
    _token_status,
    check_login_rate_limit,
    create_session_token,
    get_client_ip,
    holds_good_token,
    record_credential_failure,
    token_seconds_left,
)

TOKEN_HEADER = "x-show-token"
COOKIE_NAME = "show_token"
TOKEN_MAX_AGE_SEC = 60 * 60 * 24 * 7

SHOW_OFF_DETAIL = "This server has no show passphrase. Sign in with the studio passphrase."
WRONG_PASSPHRASE_DETAIL = "Incorrect show passphrase"
# A host who was given only the show passphrase types it where the site's address lands them:
# at the studio's gate. It is not a guess, so it is said where it works
AT_THE_STUDIO_DETAIL = (
    "That is the show passphrase: it runs a karaoke night, not the studio. "
    "Open the host screen (this address ending in /?show=1) and type it there."
)
SHOW_ONLY_DETAIL = (
    "This sign-in only runs the show. Sign in with the studio passphrase to do anything else."
)

NEEDS_SHOW_DETAIL = (
    "Running a show on this server needs the show passphrase. "
    "Open the host screen (this address ending in /?show=1) and type it there."
)
# On that refusal, for the page: it asks for the show passphrase and signs nobody out
NEEDS_SHOW_HEADER = "X-Show-Sign-In"

_READ = frozenset({"GET", "HEAD"})
_POST = frozenset({"POST"})
# What a show token may ask for: (methods, the whole path)
ALLOWED: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = (
    (_READ, re.compile(r"/static/.+")),
    (_READ, re.compile(r"/api/projects")),
    (_READ, re.compile(r"/api/project/[^/]+")),
    (_READ, re.compile(r"/api/project/[^/]+/backdrop")),
    (_READ, re.compile(r"/api/project/[^/]+/cover")),
    (_READ, re.compile(r"/api/capabilities")),
    (_POST, re.compile(r"/api/search")),
    (_POST, re.compile(r"/api/show/videos/search")),
    (_READ, re.compile(r"/api/show/videos/[^/]+")),
    (_READ, re.compile(r"/api/show/videos/[^/]+/file")),
    (_POST, re.compile(r"/api/show/videos/[^/]+/fetch")),
    # The host's like or dislike of a video: the show's own memory, nothing of the library
    (frozenset({"PUT"}), re.compile(r"/api/show/videos/[^/]+/mark")),
    # The roulette: a song drawn for a singer who lets the wheel pick. It changes nothing
    (_POST, re.compile(r"/api/show/roulette")),
    # The songs it could not find: it reads the list and adds to it, and removes nothing
    (_READ | _POST, re.compile(r"/api/show/requests")),
    # The night itself: the queue it runs, that it is the host, the sign-ups it collects
    (_READ | frozenset({"PUT"}), re.compile(r"/api/show/night")),
    (_POST, re.compile(r"/api/show/host")),
    (_POST, re.compile(r"/api/show/signups/taken")),
    # The host's phone: it reads the night and its player, and leaves commands for the host
    # screen, which is the only one that carries them out
    (_READ, re.compile(r"/api/show/remote")),
    (_POST, re.compile(r"/api/show/remote/commands")),
    # The cheers guests tap on their phones while somebody sings: the host screen collects
    # them for the stage window
    (_POST, re.compile(r"/api/show/cheers/collect")),
    # The venue's own do-not-play list: it reads it, adds to it and takes entries off it
    (_READ | _POST, re.compile(r"/api/show/blocklist")),
    (frozenset({"DELETE"}), re.compile(r"/api/show/blocklist/[0-9a-f]{1,32}")),
    # The venue's own house music: it reads the list, looks for songs, adds and removes them,
    # asks for a copy again, chooses the closing song and plays the copies
    (_READ | _POST, re.compile(r"/api/show/music")),
    (_POST, re.compile(r"/api/show/music/search")),
    (_POST, re.compile(r"/api/show/music/all")),
    (frozenset({"PUT"}), re.compile(r"/api/show/music/(?:closing|walkups)")),
    (frozenset({"DELETE"}), re.compile(r"/api/show/music/walkups/[0-9a-f]{1,32}")),
    (frozenset({"DELETE"}), re.compile(r"/api/show/music/[0-9a-f]{1,32}")),
    (_POST, re.compile(r"/api/show/music/[0-9a-f]{1,32}/(?:fetch|another)")),
    (_READ, re.compile(r"/api/show/music/audio/[^/]+")),
    # What the room's shows have sung: it reads the nights and a singer's songs, and removes
    # no night
    (_READ, re.compile(r"/api/show/history")),
    (_READ, re.compile(r"/api/show/history/singer")),
    (_READ, re.compile(r"/api/show/history/nights/[0-9a-f]{1,32}")),
    # The venue's own numbers: what its shows have sung
    (_READ, re.compile(r"/api/show/stats")),
)

# What needs a show token on a server that has a show passphrase, even from a studio session:
# the requests by which a screen becomes a night's host, changes it or takes from it. Each
# is also in ALLOWED, or nobody could make it
HOSTS_ONLY: tuple[tuple[frozenset[str], re.Pattern[str]], ...] = (
    (_POST, re.compile(r"/api/show/host")),
    (frozenset({"PUT"}), re.compile(r"/api/show/night")),
    (_POST, re.compile(r"/api/show/signups/taken")),
    (_POST, re.compile(r"/api/show/remote/commands")),
    (_POST, re.compile(r"/api/show/cheers/collect")),
)


def enabled() -> bool:
    """Whether a venue can sign in to run a show only: both passphrases are set (without a
    studio passphrase nothing needs a sign-in)."""
    return bool(config.SHOW_PASSWORD and config.APP_PASSWORD)


def _signing_secret(show_pwd: str) -> str:
    """What show tokens are signed with. The prefix keeps them apart from session and admin
    tokens even on a server where two passphrases are the same."""
    return "show\0" + show_pwd


def create_show_token() -> str:
    """A token for the host's browser, or "" when the server has no show passphrase."""
    if not enabled():
        return ""
    return create_session_token(_signing_secret(config.SHOW_PASSWORD), client_id="show")


def passphrase_matches(candidate: str) -> bool:
    show_pwd = config.SHOW_PASSWORD
    if not show_pwd or not candidate:
        return False
    return hmac.compare_digest(candidate.encode("utf-8"), show_pwd.encode("utf-8"))


def limit_key(request: Request) -> str:
    """The name an address's show guesses are counted under, apart from its studio ones."""
    return "show|" + get_client_ip(request)


def _presented(request: Request) -> list[str]:
    """The show tokens a request carries: the header's, else the cookie's."""
    header = (request.headers.get(TOKEN_HEADER) or "").strip()
    if header:
        return [header]
    cookie = (request.cookies.get(COOKIE_NAME) or "").strip()
    return [cookie] if cookie else []


def holds_token(request: Request) -> bool:
    """Whether the request carries a valid show token. A good one gets through whatever its
    address has used up: the host screen shares the bar's address with every phone in the
    room, and a token is signed with the server's own secret, so it is no guess
    (``auth.authenticate_request``). A forged one counts against the address's show limit,
    and an address over it gets the 429 (an HTTPException); a token that has only expired is
    no guess."""
    if not enabled():
        return False
    tokens = _presented(request)
    if not tokens:
        return False
    secret = _signing_secret(config.SHOW_PASSWORD)
    if holds_good_token(tokens, secret, TOKEN_MAX_AGE_SEC):
        return True
    key = limit_key(request)
    check_login_rate_limit(key)
    for token in tokens:
        if _token_status(token, secret, TOKEN_MAX_AGE_SEC) == "invalid":
            record_credential_failure(key, token)
    return False


def seconds_left(request: Request) -> int | None:
    """How long the show token a request carries still has, or None when it carries none that
    is valid. Counts nothing: ask `holds_token` first."""
    if not enabled():
        return None
    secret = _signing_secret(config.SHOW_PASSWORD)
    left = [token_seconds_left(token, secret, TOKEN_MAX_AGE_SEC) for token in _presented(request)]
    return max((seconds for seconds in left if seconds is not None), default=None)


def holds_token_within_limit(request: Request) -> bool:
    """``holds_token`` for routes that answer either way: False while the address is over
    the limit."""
    try:
        return holds_token(request)
    except HTTPException:
        return False


def allows(method: str, path: str) -> bool:
    """Whether a show token may make this request."""
    return any(method in methods and pattern.fullmatch(path) for methods, pattern in ALLOWED)


def needs_show_sign_in(method: str, path: str) -> bool:
    """Whether this request is one only a show sign-in makes, on a server that has one
    (``HOSTS_ONLY``): ask ``enabled`` as well."""
    return any(method in methods and pattern.fullmatch(path) for methods, pattern in HOSTS_ONLY)
