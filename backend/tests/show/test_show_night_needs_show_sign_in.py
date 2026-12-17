"""On a server with a show passphrase, a night is the show sign-in's: becoming its host,
saving its queue, collecting its sign-ups and cheers and steering it from the remote need a
show token, whatever else the request carries. The studio passphrase still opens the library
and still reads the night, and on a server with no show passphrase it runs the show as before.
"""

import pytest
from fastapi.testclient import TestClient

from backend import config, show_auth
from backend.main import app

SHOW = "host-of-the-night"


def _entry(entry_id: str, singer: str) -> dict:
    song = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "Ch"}
    return {"id": entry_id, "singer": singer, "status": "waiting", "source": song}


def _night(host: str, rev: int, queue: list[dict]) -> dict:
    return {"host": host, "rev": rev, "title": "Friday", "turns": True, "queue": queue}


# What only a host screen or its remote asks, each with a body its route would take
NIGHT_WRITES = [
    ("POST", "/api/show/host", {"host": "laptop", "take": True}),
    ("PUT", "/api/show/night", _night("laptop", 1, [])),
    ("POST", "/api/show/signups/taken", {"host": "laptop", "ids": []}),
    ("POST", "/api/show/remote/commands", {"id": "cmd-0001", "kind": "pause"}),
    ("POST", "/api/show/cheers/collect", {"host": "laptop"}),
]


@pytest.fixture
def show_on(monkeypatch):
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)


@pytest.fixture
def venue(show_on):
    """The venue's host screen, signed in with the show passphrase, running a night."""
    browser = TestClient(app)
    token = browser.post("/api/auth/show-login", json={"password": SHOW}).json()["token"]
    browser.cookies.clear()
    browser.headers["X-Show-Token"] = token
    assert browser.post("/api/show/host", json={"host": "bar"}).json()["host_here"] is True
    assert browser.put("/api/show/night", json=_night("bar", 0, [_entry("a", "Dana")])).is_success
    return browser


@pytest.mark.parametrize(("method", "path", "body"), NIGHT_WRITES)
def test_the_studio_sign_in_cannot_write_to_a_night(venue, client, method, path, body):
    refused = client.request(method, path, json=body)

    assert refused.status_code == 403
    assert refused.json()["detail"] == show_auth.NEEDS_SHOW_DETAIL
    # What the page goes by to ask for the show passphrase
    assert refused.headers["x-show-sign-in"] == "needed"


def test_a_page_on_another_origin_can_read_why_it_was_refused(venue, client):
    """The studio served by Vite, or from another address: a script reads a response header
    of another origin only when the server names it."""
    refused = client.post(
        "/api/show/host", json={"host": "laptop"}, headers={"Origin": "http://localhost:5173"}
    )

    assert refused.status_code == 403
    assert "x-show-sign-in" in refused.headers["access-control-expose-headers"].lower()


def test_the_night_is_as_the_venue_left_it(venue, client):
    client.post("/api/show/host", json={"host": "laptop", "take": True})
    client.put("/api/show/night", json=_night("laptop", 1, []))

    assert venue.post("/api/show/host", json={"host": "bar"}).json()["host_here"] is True
    night = venue.get("/api/show/night?host=bar").json()
    assert [entry["singer"] for entry in night["queue"]] == ["Dana"]


def test_the_studio_passphrase_itself_is_no_show_sign_in(venue):
    # A script, or a page that sends the passphrase and not a session token
    script = TestClient(app, headers={"X-App-Password": config.APP_PASSWORD})

    refused = script.put("/api/show/night", json=_night("laptop", 1, []))

    assert refused.status_code == 403
    assert refused.json()["detail"] == show_auth.NEEDS_SHOW_DETAIL


def test_the_refusal_is_never_a_401_which_would_sign_the_studio_out(venue, client):
    for method, path, body in NIGHT_WRITES:
        assert client.request(method, path, json=body).status_code != 401


def test_the_studio_still_reads_the_night_and_the_library(venue, client):
    assert client.get("/api/show/night").json()["queue"][0]["singer"] == "Dana"
    assert client.get("/api/show/remote").status_code == 200
    assert client.get("/api/projects").status_code == 200


def test_a_host_signed_in_to_both_runs_the_show_and_keeps_the_studio(venue, client):
    """The owner at the host screen: a studio session, and the show token beside it."""
    client.headers["X-Show-Token"] = venue.headers["X-Show-Token"]

    saved = client.put("/api/show/night", json=_night("bar", 1, [_entry("b", "Sam")]))

    assert saved.status_code == 200, saved.text
    assert client.get("/api/projects").status_code == 200


def test_a_forged_show_token_beside_a_studio_session_writes_nothing(venue, client):
    client.headers["X-Show-Token"] = "forged"

    refused = client.put("/api/show/night", json=_night("laptop", 1, []))

    assert refused.status_code == 403
    assert venue.get("/api/show/night?host=bar").json()["rev"] == 1


def test_a_show_token_from_before_the_passphrase_changed_writes_nothing(venue, client, monkeypatch):
    client.headers["X-Show-Token"] = venue.headers["X-Show-Token"]
    monkeypatch.setattr(config, "SHOW_PASSWORD", "another-night")

    assert client.put("/api/show/night", json=_night("bar", 1, [])).status_code == 403


def test_without_a_show_passphrase_the_studio_runs_the_show_as_before(client):
    assert client.post("/api/show/host", json={"host": "bar"}).json()["host_here"] is True
    assert client.put("/api/show/night", json=_night("bar", 0, [_entry("a", "Dana")])).is_success
    assert client.post("/api/show/signups/taken", json={"host": "bar", "ids": []}).is_success


def test_on_an_open_server_anybody_runs_the_show_as_before(monkeypatch):
    monkeypatch.setattr(config, "APP_PASSWORD", "")
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)
    anybody = TestClient(app)

    assert anybody.post("/api/show/host", json={"host": "bar"}).json()["host_here"] is True
    assert anybody.put("/api/show/night", json=_night("bar", 0, [])).is_success


@pytest.mark.parametrize(
    ("method", "path", "locked"),
    [
        ("POST", "/api/show/host", True),
        ("PUT", "/api/show/night", True),
        ("GET", "/api/show/night", False),
        ("POST", "/api/show/signups/taken", True),
        ("POST", "/api/show/remote/commands", True),
        ("GET", "/api/show/remote", False),
        ("POST", "/api/show/cheers/collect", True),
        # A guest's cheer and sign-up are the phones', not a host's
        ("POST", "/api/show/cheers", False),
        ("POST", "/api/show/signups", False),
        # The venue's lists and the searches stay as they were
        ("POST", "/api/show/blocklist", False),
        ("POST", "/api/show/music", False),
        ("POST", "/api/show/videos/search", False),
        # A route that only starts like a locked one
        ("PUT", "/api/show/night/extra", False),
        ("POST", "/api/show/hosts", False),
        ("DELETE", "/api/project/song-1", False),
    ],
)
def test_what_needs_the_show_sign_in(method, path, locked):
    assert show_auth.needs_show_sign_in(method, path) is locked


def test_everything_that_needs_the_show_sign_in_is_something_a_show_may_do():
    """A route locked to the show sign-in that a show token may not reach would be shut to
    everybody."""
    for methods, pattern in show_auth.HOSTS_ONLY:
        path = pattern.pattern
        for method in methods:
            assert show_auth.allows(method, path), f"{method} {path}"
