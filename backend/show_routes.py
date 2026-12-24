"""Who may call each show route: one declaration, read by the allow-lists and a test.

A route is in exactly one row. ``show`` is a venue's show token, ``guest`` is the sign-up
code, ``studio`` is the studio session alone (a show token is refused). ``hosts`` marks
the rows that also need a show token on a server with a show passphrase.
"""

from __future__ import annotations

import re
from typing import Literal

Caller = Literal["show", "guest", "studio"]

# (methods, path pattern, callers, hosts_only)
ROUTES: tuple[tuple[frozenset[str], str, frozenset[Caller], bool], ...] = (
    (frozenset({"GET", "HEAD"}), r"/api/show/ready", frozenset({"show"}), False),
    (frozenset({"POST"}), r"/api/show/videos/search", frozenset({"show"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/videos/[^/]+", frozenset({"show"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/videos/[^/]+/file", frozenset({"show"}), False),
    (frozenset({"POST"}), r"/api/show/videos/[^/]+/fetch", frozenset({"show"}), False),
    (frozenset({"PUT"}), r"/api/show/videos/[^/]+/mark", frozenset({"show"}), False),
    (frozenset({"POST"}), r"/api/show/roulette", frozenset({"show"}), False),
    (frozenset({"GET", "HEAD", "POST"}), r"/api/show/requests", frozenset({"show"}), False),
    (frozenset({"DELETE"}), r"/api/show/requests/[^/]+", frozenset({"studio"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/night", frozenset({"show"}), False),
    (frozenset({"PUT"}), r"/api/show/night", frozenset({"show"}), True),
    (frozenset({"POST"}), r"/api/show/host", frozenset({"show"}), True),
    (frozenset({"POST"}), r"/api/show/signups/taken", frozenset({"show"}), True),
    (frozenset({"GET", "HEAD"}), r"/api/show/remote", frozenset({"show"}), False),
    (frozenset({"POST"}), r"/api/show/remote/commands", frozenset({"show"}), True),
    (frozenset({"POST"}), r"/api/show/cheers/collect", frozenset({"show"}), True),
    (frozenset({"GET", "HEAD", "POST"}), r"/api/show/blocklist", frozenset({"show"}), False),
    (frozenset({"DELETE"}), r"/api/show/blocklist/[0-9a-f]{1,32}", frozenset({"show"}), False),
    (frozenset({"GET", "HEAD", "POST"}), r"/api/show/music", frozenset({"show"}), False),
    (frozenset({"POST"}), r"/api/show/music/search", frozenset({"show"}), False),
    (frozenset({"POST"}), r"/api/show/music/all", frozenset({"show"}), False),
    (frozenset({"PUT"}), r"/api/show/music/(?:closing|walkups)", frozenset({"show"}), False),
    (frozenset({"DELETE"}), r"/api/show/music/walkups/[0-9a-f]{1,32}", frozenset({"show"}), False),
    (frozenset({"DELETE"}), r"/api/show/music/[0-9a-f]{1,32}", frozenset({"show"}), False),
    (
        frozenset({"POST"}),
        r"/api/show/music/[0-9a-f]{1,32}/(?:fetch|another)",
        frozenset({"show"}),
        False,
    ),
    (frozenset({"GET", "HEAD"}), r"/api/show/music/audio/[^/]+", frozenset({"show"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/history", frozenset({"show"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/history/singer", frozenset({"show"}), False),
    (
        frozenset({"GET", "HEAD"}),
        r"/api/show/history/nights/[0-9a-f]{1,32}",
        frozenset({"show"}),
        False,
    ),
    (
        frozenset({"DELETE"}),
        r"/api/show/history/nights/[0-9a-f]{1,32}",
        frozenset({"studio"}),
        False,
    ),
    (frozenset({"GET", "HEAD"}), r"/api/show/stats", frozenset({"show"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/line", frozenset({"guest"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/songs", frozenset({"guest"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/sung-here", frozenset({"guest"}), False),
    (frozenset({"GET", "HEAD"}), r"/api/show/setlist", frozenset({"guest"}), False),
    (frozenset({"POST"}), r"/api/show/search", frozenset({"guest"}), False),
    (frozenset({"POST"}), r"/api/show/signups", frozenset({"guest"}), False),
    (frozenset({"DELETE"}), r"/api/show/signups/[A-Za-z0-9_-]{1,64}", frozenset({"guest"}), False),
    (frozenset({"PUT"}), r"/api/show/signups/[A-Za-z0-9_-]{1,64}", frozenset({"guest"}), False),
    (
        frozenset({"POST"}),
        r"/api/show/signups/[A-Za-z0-9_-]{1,64}/later",
        frozenset({"guest"}),
        False,
    ),
    (frozenset({"POST"}), r"/api/show/guest-requests", frozenset({"guest"}), False),
    (frozenset({"POST"}), r"/api/show/cheers", frozenset({"guest"}), False),
    (frozenset({"POST", "GET", "HEAD"}), r"/api/show/loves", frozenset({"guest"}), False),
    (frozenset({"DELETE"}), r"/api/show/loves/[0-9a-f]{16}", frozenset({"guest"}), False),
)


def compiled() -> list[tuple[frozenset[str], re.Pattern[str], frozenset[Caller], bool]]:
    return [
        (methods, re.compile(pattern), callers, hosts)
        for methods, pattern, callers, hosts in ROUTES
    ]


def rows_for(caller: Caller) -> tuple[tuple[frozenset[str], re.Pattern[str]], ...]:
    """The rows a show token or a guest's code may call."""
    return tuple(
        (methods, pattern) for methods, pattern, callers, _hosts in compiled() if caller in callers
    )


def hosts_only_rows() -> tuple[tuple[frozenset[str], re.Pattern[str]], ...]:
    """The rows that need a show token on a server with a show passphrase."""
    return tuple((methods, pattern) for methods, pattern, _callers, hosts in compiled() if hosts)


def callers_of(method: str, path: str) -> frozenset[Caller] | None:
    """The callers of this request, or None when no row matches."""
    for methods, pattern, callers, _hosts in compiled():
        if method in methods and pattern.fullmatch(path):
            return callers
    return None
