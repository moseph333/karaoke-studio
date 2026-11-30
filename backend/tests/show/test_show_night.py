"""The night a show is running, kept on the server: the host screen's copy of the queue,
one host across devices, and what the update drain is told about a show that is on."""

import errno
import json

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend import config, project_store
from backend.main import app
from backend.services import show_night

SHOW = "the-venue-passphrase"


def _entry(entry_id: str, singer: str, status: str = "waiting", **source) -> dict:
    song = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "Ch"}
    return {"id": entry_id, "singer": singer, "status": status, "source": {**song, **source}}


def _save(client, host: str, rev: int, queue: list[dict], **extra):
    body = {"host": host, "rev": rev, "title": "Friday", "turns": True, "queue": queue, **extra}
    return client.put("/api/show/night", json=body)


def _stored() -> dict:
    return json.loads(show_night.state_file().read_text(encoding="utf-8"))


# --- The copy of the queue ----------------------------------------------------------------


def test_a_night_nobody_has_saved_is_empty_and_closed(client):
    night = client.get("/api/show/night?host=bar").json()

    assert (night["rev"], night["queue"], night["title"]) == (0, [], "Karaoke night")
    assert night["turns"] is True
    assert night["signup"] == {"open": False, "auto": False, "on_stage": True, "code": ""}
    assert (night["host_on"], night["host_here"]) == (False, True)


def test_the_host_screen_saves_its_queue_and_another_computer_finds_it(client):
    queue = [
        _entry("a", "Dana", "playing"),
        _entry("b", "Sam", kind="library", projectId="song1", title="Neon Skyline"),
    ]

    saved = _save(client, "bar", 0, queue)

    assert saved.status_code == 200, saved.text
    assert saved.json()["rev"] == 1
    # Written down: a restart, or another server process, still has it
    show_night.forget_hosts()
    night = client.get("/api/show/night?host=laptop").json()
    assert [e["singer"] for e in night["queue"]] == ["Dana", "Sam"]
    assert night["queue"][1]["source"] == {
        "kind": "library",
        "projectId": "song1",
        "title": "Neon Skyline",
        "artist": "Ch",
    }
    assert (night["title"], night["rev"]) == ("Friday", 1)
    assert _stored()["queue"][0]["status"] == "playing"


def test_each_save_is_made_on_top_of_the_one_before(client):
    assert _save(client, "bar", 0, [_entry("a", "Dana")]).json()["rev"] == 1
    assert _save(client, "bar", 1, []).json()["rev"] == 2

    # A save made from an older copy is refused and handed the night as it is
    stale = _save(client, "bar", 1, [_entry("z", "Old")])

    assert stale.status_code == 409
    assert stale.json()["reason"] == "revision"
    assert stale.json()["night"]["rev"] == 2
    assert client.get("/api/show/night").json()["queue"] == []


def test_what_is_not_a_queue_entry_is_refused(client):
    bad_status = _save(client, "bar", 0, [_entry("a", "Dana", "singing")])
    no_video = _save(client, "bar", 0, [{**_entry("a", "Dana"), "source": {"kind": "youtube"}}])
    too_many = _save(client, "bar", 0, [_entry(f"e{n}", "Dana") for n in range(501)])

    assert [r.status_code for r in (bad_status, no_video, too_many)] == [422, 422, 422]
    assert client.get("/api/show/night").json()["rev"] == 0


def test_a_full_disk_answers_507_and_keeps_the_night_as_it_was(client, monkeypatch):
    _save(client, "bar", 0, [_entry("a", "Dana")])

    def no_space(_fd):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(project_store.os, "fsync", no_space)

    res = _save(client, "bar", 1, [])

    assert res.status_code == 507
    night = client.get("/api/show/night").json()
    assert (night["rev"], len(night["queue"])) == (1, 1)


def test_a_file_that_cannot_be_read_starts_an_empty_night(client):
    show_night.state_file().write_text("{not json", encoding="utf-8")

    assert client.get("/api/show/night").json()["rev"] == 0
    # And the host screen's next save is taken
    assert _save(client, "bar", 0, [_entry("a", "Dana")]).status_code == 200


# --- One host across devices --------------------------------------------------------------


def test_the_screen_that_says_it_is_there_is_the_host(client):
    first = client.post("/api/show/host", json={"host": "bar"}).json()
    second = client.post("/api/show/host", json={"host": "laptop"}).json()

    assert first["host_here"] is True
    assert second["host_here"] is False
    night = client.get("/api/show/night?host=laptop").json()
    assert (night["host_on"], night["host_here"]) == (True, False)


def test_a_screen_that_is_not_the_host_cannot_save(client):
    client.post("/api/show/host", json={"host": "bar"})
    _save(client, "bar", 0, [_entry("a", "Dana")])

    refused = _save(client, "laptop", 1, [])

    assert refused.status_code == 409
    assert refused.json()["reason"] == "host"
    assert len(client.get("/api/show/night").json()["queue"]) == 1


def test_taking_the_show_makes_the_other_screen_a_guest_of_it(client):
    client.post("/api/show/host", json={"host": "bar"})

    taken = client.post("/api/show/host", json={"host": "laptop", "take": True}).json()

    assert taken["host_here"] is True
    assert client.post("/api/show/host", json={"host": "bar"}).json()["host_here"] is False
    assert _save(client, "laptop", 0, [_entry("a", "Dana")]).status_code == 200


def test_a_host_that_goes_quiet_gives_the_show_up(client, monkeypatch):
    client.post("/api/show/host", json={"host": "bar"})
    later = show_night.time.time() + show_night.HOST_FRESH_SEC + 1
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    assert client.post("/api/show/host", json={"host": "laptop"}).json()["host_here"] is True


# --- Whether a show is on, for an update --------------------------------------------------


def test_a_show_is_on_while_a_song_plays_and_for_a_while_after(client, monkeypatch):
    assert show_night.active() is False
    client.post("/api/show/host", json={"host": "bar"})
    # A host screen that is open with nobody singing does not hold an update back
    assert show_night.active() is False

    client.post("/api/show/host", json={"host": "bar", "playing": True})
    assert show_night.active() is True

    # Between two singers the host is still there and the show is still on
    now = show_night.time.time()
    client.post("/api/show/host", json={"host": "bar", "playing": False})
    assert show_night.active() is True

    # Long after the last song it is not, though the screen is still open
    clock = [now + show_night.ACTIVE_AFTER_SONG_SEC + 5]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    client.post("/api/show/host", json={"host": "bar", "playing": False})
    assert show_night.active() is False


# --- Who may reach the night --------------------------------------------------------------


def test_the_night_needs_a_sign_in(unauth_client):
    assert unauth_client.get("/api/show/night").status_code == 401
    assert unauth_client.post("/api/show/host", json={"host": "bar"}).status_code == 401


def test_a_venues_show_sign_in_runs_the_night(monkeypatch):
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)
    venue = TestClient(app)
    token = venue.post("/api/auth/show-login", json={"password": SHOW}).json()["token"]
    venue.cookies.clear()
    venue.headers["X-Show-Token"] = token

    assert venue.post("/api/show/host", json={"host": "bar"}).json()["host_here"] is True
    assert _save(venue, "bar", 0, [_entry("a", "Dana")]).status_code == 200
    assert venue.get("/api/show/night?host=bar").json()["rev"] == 1
    assert venue.post("/api/show/signups/taken", json={"host": "bar", "ids": []}).status_code == 200
    # Still nothing of the studio
    assert venue.delete("/api/project/song1").status_code == 403
    assert main_mod.projects == {}
