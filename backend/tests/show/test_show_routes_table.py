"""Every show route is in exactly one row of the callers table."""

import re

from backend import show_auth, show_join
from backend.main import app
from backend.show_routes import ROUTES, callers_of


def _show_routes() -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for path, ops in app.openapi()["paths"].items():
        if not path.startswith("/api/show"):
            continue
        for method in ops:
            if method.upper() in {"HEAD", "OPTIONS"}:
                continue
            found.append((method.upper(), path))
    return found


def _sample(path: str) -> str:
    sample = path
    replacements = {
        "{video_id}": "dQw4w9WgXcQ",
        "{request_id}": "abc",
        "{entry_id}": "0a1b2c3d4e5f",
        "{track_id}": "0a1b2c3d4e5f",
        "{night_id}": "0a1b2c3d4e5f",
        "{signup_id}": "signup-1",
        "{love_id}": "0123456789abcdef",
    }
    for key, value in replacements.items():
        sample = sample.replace(key, value)
    return sample


def test_every_show_route_is_in_exactly_one_table_row():
    missing = []
    doubled = []
    for method, path in _show_routes():
        sample = _sample(path)
        hits = [
            pattern
            for methods, pattern, _callers, _hosts in ROUTES
            if method in methods and re.compile(pattern).fullmatch(sample)
        ]
        if not hits:
            missing.append((method, path))
        elif len(hits) > 1:
            doubled.append((method, path, hits))
    assert missing == []
    assert doubled == []


def test_a_guest_route_is_not_a_show_route():
    assert callers_of("GET", "/api/show/line") == frozenset({"guest"})
    assert callers_of("POST", "/api/show/host") == frozenset({"show"})
    assert callers_of("DELETE", "/api/show/history/nights/0a1b2c3d4e5f") == frozenset({"studio"})


def test_the_allow_lists_are_the_table():
    for method, path in _show_routes():
        sample = _sample(path)
        callers = callers_of(method, sample)
        assert callers is not None
        assert show_auth.allows(method, sample) is ("show" in callers)
        assert show_join.allows(method, sample) is ("guest" in callers)
