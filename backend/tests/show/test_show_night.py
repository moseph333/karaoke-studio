"""The night a show is running, kept on the server: the host screen's copy of the queue,
one host across devices, and what the update drain is told about a show that is on."""

import errno
import json
import threading

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend import config, project_store
from backend.main import app
from backend.services import show_files, show_night

SHOW = "the-venue-passphrase"


def _entry(entry_id: str, singer: str, status: str = "waiting", **source) -> dict:
    song = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "Ch"}
    return {"id": entry_id, "singer": singer, "status": status, "source": {**song, **source}}


def _save(client, host: str, rev: int, queue: list[dict], **extra):
    body = {"host": host, "rev": rev, "title": "Friday", "turns": True, "queue": queue, **extra}
    return client.put("/api/show/night", json=body)


def _stored(room: str = "main") -> dict:
    return json.loads(show_night.state_file().read_text(encoding="utf-8"))["rooms"][room]


# --- The copy of the queue ----------------------------------------------------------------


def test_a_night_nobody_has_saved_is_empty_and_closed(client):
    night = client.get("/api/show/night?host=bar").json()

    assert (night["rev"], night["queue"], night["title"]) == (0, [], "Karaoke night")
    assert night["turns"] is True
    assert night["signup"] == {
        "open": False,
        "auto": True,
        "on_stage": True,
        "code": "",
        "limit": 3,
        "first_timers": False,
        "last_call": None,
    }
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


def test_a_host_that_goes_quiet_in_mid_song_keeps_the_show(client, monkeypatch):
    """A wifi stall or a covered window, with the song still playing in the room: a screen
    that is merely waiting must not become the host, since the song stops when its host is
    told to step aside."""
    client.post("/api/show/host", json={"host": "bar", "playing": True})
    later = show_night.time.time() + show_night.HOST_FRESH_SEC + 2
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    waiting = client.post("/api/show/host", json={"host": "phone"}).json()

    assert waiting["host_here"] is False
    # It is told what taking the show would stop, and how long the host has been quiet
    assert waiting["host_playing"] is True
    assert waiting["host_quiet"] == int(show_night.HOST_FRESH_SEC + 2)
    assert client.post("/api/show/host", json={"host": "bar", "playing": True}).json()["host_here"]


def test_a_show_whose_host_went_quiet_in_mid_song_can_still_be_taken(client, monkeypatch):
    # The karaoke computer died: a replacement must not wait ten minutes
    client.post("/api/show/host", json={"host": "bar", "playing": True})
    later = show_night.time.time() + show_night.HOST_FRESH_SEC + 2
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    taken = client.post("/api/show/host", json={"host": "laptop", "take": True}).json()

    assert taken["host_here"] is True
    assert "host_playing" not in taken
    assert client.post("/api/show/host", json={"host": "bar"}).json()["host_here"] is False


def test_a_host_gone_in_mid_song_gives_the_show_up_in_the_end(client, monkeypatch):
    client.post("/api/show/host", json={"host": "bar", "playing": True})
    later = show_night.time.time() + show_night.HOST_AWAY_SEC + 1
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    assert client.post("/api/show/host", json={"host": "laptop"}).json()["host_here"] is True


def test_a_screen_told_the_show_is_elsewhere_hears_whether_a_song_is_on(client):
    client.post("/api/show/host", json={"host": "bar"})

    waiting = client.post("/api/show/host", json={"host": "laptop"}).json()

    assert (waiting["host_playing"], waiting["host_quiet"]) == (False, 0)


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
    clock = [now + show_night.ACTIVE_AFTER_SEC + 5]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    client.post("/api/show/host", json={"host": "bar", "playing": False})
    assert show_night.active() is False


def test_a_show_is_on_once_the_host_sets_the_night_up(client, monkeypatch):
    """The doors are open: house music, sign-up, nobody singing yet. An update then would
    take the room's sign-ups and its music away."""
    clock = [1_000_000.0]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    show_night.heartbeat("bar")
    assert show_night.active() is False

    show_night.save("bar", 0, title="Friday", turns=True, queue=[], signup={"open": True})
    assert show_night.active() is True

    # Still on most of an hour later, with the host screen there and nothing else done
    clock[0] += show_night.ACTIVE_AFTER_SEC - 60
    show_night.heartbeat("bar")
    assert show_night.active() is True

    # A screen nobody has touched for an hour holds nothing back
    clock[0] += 120
    show_night.heartbeat("bar")
    assert show_night.active() is False


def test_a_guest_signing_up_keeps_the_show_on(client, monkeypatch):
    """A long break: nobody sings and the host touches nothing, but the room still signs up."""
    clock = [1_000_000.0]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    show_night.heartbeat("bar")
    show_night.save("bar", 0, title="Friday", turns=True, queue=[], signup={"open": True})
    clock[0] += show_night.ACTIVE_AFTER_SEC + 60
    show_night.heartbeat("bar")
    assert show_night.active() is False

    show_night.sign_up("Ana", {"kind": "youtube", "videoId": "abc", "title": "Dreams"}, "phone-1")

    assert show_night.active() is True


def test_a_night_nobody_hosts_is_not_on_whatever_guests_do(client, monkeypatch):
    clock = [1_000_000.0]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    show_night.heartbeat("bar")
    show_night.save("bar", 0, title="Friday", turns=True, queue=[], signup={"open": True})

    # The host screen was closed: a sign-up from a phone that still has the page open
    clock[0] += show_night.HOST_AWAY_SEC + 1
    show_night.sign_up("Ana", {"kind": "youtube", "videoId": "abc", "title": "Dreams"}, "phone-1")

    assert show_night.active() is False


def test_a_host_screen_the_browser_slowed_down_keeps_the_show_on(client, monkeypatch):
    """The host screen's window is hidden behind the stage window or minimised, and the
    browser wakes it about once a minute: it is no longer heard from every few seconds, and
    the room is still singing to the video on the TV."""
    clock = [1_000_000.0]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    show_night.heartbeat("bar", playing=True)
    assert show_night.active() is True

    for _ in range(5):
        clock[0] += 61
        assert show_night.active() is True
        show_night.heartbeat("bar", playing=True)

    # Not heard from at all for longer than a slowed screen takes: the screen was closed
    clock[0] += show_night.HOST_AWAY_SEC + 1
    assert show_night.active() is False


def test_another_rooms_night_does_not_keep_a_quiet_room_on(client, monkeypatch):
    clock = [1_000_000.0]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    show_night.heartbeat("bar")
    show_night.save("bar", 0, title="Friday", turns=True, queue=[])
    clock[0] += show_night.ACTIVE_AFTER_SEC + 60
    show_night.heartbeat("bar")

    # Somebody saved a night at home and closed the screen: neither room is on
    show_night.heartbeat("home", room="den")
    show_night.save("home", 0, title="Den", turns=True, queue=[], room="den")
    clock[0] += show_night.HOST_AWAY_SEC + 1
    show_night.heartbeat("bar")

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


# --- Rooms: more than one show on a server ------------------------------------------------


def test_a_second_show_has_a_room_of_its_own(client):
    client.post("/api/show/host", json={"host": "bar"})
    _save(client, "bar", 0, [_entry("a", "Dana")])

    # Somebody trying a song out at home, while the venue is open
    home = client.post("/api/show/host", json={"host": "laptop", "room": "home"}).json()
    assert home["host_here"] is True
    saved = _save(client, "laptop", 0, [_entry("z", "Zed")], room="home")
    assert saved.status_code == 200, saved.text
    assert saved.json()["room"] == "home"

    # Neither sees the other's night, and each has its host
    venue = client.get("/api/show/night?host=bar").json()
    assert ([e["singer"] for e in venue["queue"]], venue["host_here"]) == (["Dana"], True)
    theirs = client.get("/api/show/night?host=laptop&room=home").json()
    assert ([e["singer"] for e in theirs["queue"]], theirs["host_here"]) == (["Zed"], True)
    assert client.post("/api/show/host", json={"host": "bar"}).json()["host_here"] is True
    assert _stored("home")["queue"][0]["singer"] == "Zed"
    assert _stored("main")["queue"][0]["singer"] == "Dana"


def test_a_room_nobody_has_saved_is_not_kept(client):
    client.get("/api/show/night?room=passing-by")
    client.post("/api/show/host", json={"host": "x", "room": "passing-by"})

    _save(client, "bar", 0, [])

    assert list(json.loads(show_night.state_file().read_text())["rooms"]) == ["main"]


@pytest.mark.parametrize("room", ["Home", "a room", "../etc", "x" * 33, ""])
def test_a_room_has_a_plain_short_name(client, room):
    assert _save(client, "bar", 0, [], room=room).status_code == 422
    assert client.post("/api/show/host", json={"host": "bar", "room": room}).status_code == 422


def test_each_rooms_code_leads_to_its_own_line(client):
    def open_signup(room: str, title: str) -> str:
        body = {
            "host": room,
            "rev": 0,
            "room": room,
            "title": title,
            "queue": [_entry(room, f"Singer in {room}")],
            "signup": {"open": True},
        }
        return client.put("/api/show/night", json=body).json()["signup"]["code"]

    venue_code = open_signup("main", "Friday at the bar")
    home_code = open_signup("home", "At home")
    assert venue_code != home_code

    phone = TestClient(app)
    phone.headers["X-Join-Code"] = home_code
    line = phone.get("/api/show/line").json()
    assert (line["title"], line["waiting"][0]["singer"]) == ("At home", "Singer in home")

    # A sign-up made with a room's code lands in that room and no other
    video = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Halo", "artist": "x"}
    assert (
        phone.post(
            "/api/show/signups", json={"singer": "Guest", "device": "phone-0001", "source": video}
        ).status_code
        == 200
    )
    assert len(client.get("/api/show/night?room=home").json()["inbox"]) == 1
    assert client.get("/api/show/night").json()["inbox"] == []


def test_rooms_are_few_and_the_one_left_alone_longest_makes_way(client, monkeypatch):
    monkeypatch.setattr(show_night, "MAX_ROOMS", 3)
    clock = [1_000_000.0]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    for room in ("main", "one", "two"):
        clock[0] += 100
        assert _save(client, f"host-{room}", 0, [], room=room).status_code == 200

    # Their hosts have gone quiet: a fourth show takes the place of the oldest, never main's
    clock[0] += 3600
    assert _save(client, "host-three", 0, [], room="three").status_code == 200
    assert sorted(json.loads(show_night.state_file().read_text())["rooms"]) == [
        "main",
        "three",
        "two",
    ]

    # While every room has a host there is no room for another show
    for room in ("two", "three"):
        client.post("/api/show/host", json={"host": f"host-{room}", "room": room})
    refused = _save(client, "host-four", 0, [], room="four")
    assert refused.status_code == 409
    assert "as many shows as it can" in refused.json()["detail"]


def test_a_show_in_any_room_holds_an_update_back(client):
    client.post("/api/show/host", json={"host": "bar"})
    assert show_night.active() is False

    client.post("/api/show/host", json={"host": "laptop", "room": "home", "playing": True})

    assert show_night.active() is True


def test_a_save_being_written_does_not_keep_readers_waiting(client, monkeypatch):
    """GET /api/health and a guest's passphrase check read the nights on the event loop: a
    disk that is slow to take a save must not hold them."""
    show_night.heartbeat("host-a")
    opened = show_night.save(
        "host-a", 0, title="Friday", turns=True, queue=[], signup={"open": True}
    )
    code = opened["signup"]["code"]
    writing = threading.Event()
    written = threading.Event()
    real_write = show_files.write_text_atomically

    def slow_write(path, text, **kept):
        writing.set()
        assert written.wait(5)
        real_write(path, text, **kept)

    monkeypatch.setattr(show_files, "write_text_atomically", slow_write)
    saver = threading.Thread(
        target=lambda: show_night.save("host-a", 1, title="Saturday", turns=True, queue=[])
    )
    saver.start()
    assert writing.wait(5)
    answers: list = []
    reader = threading.Thread(
        target=lambda: answers.extend(
            [show_night.active(), show_night.room_of_code(code), show_night.snapshot()["title"]]
        )
    )
    reader.start()
    reader.join(2)
    stuck = reader.is_alive()
    written.set()
    saver.join(5)
    reader.join(5)

    assert not stuck
    # Answered from the night as it was until the write was done (a show is on: its host
    # has just opened sign-up)
    assert answers == [True, "main", "Friday"]
    assert show_night.snapshot()["title"] == "Saturday"


def test_hosts_long_gone_are_forgotten_once_there_are_many(client, monkeypatch):
    clock = [1_000_000.0]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    for n in range(show_night.MAX_ROOMS):
        show_night.heartbeat(f"host-{n}", room=f"room-{n}")
    assert len(show_night._hosts) == show_night.MAX_ROOMS

    # A host that sang a moment ago is still asked about; the rest left long ago
    clock[0] += show_night.ACTIVE_AFTER_SEC - 60
    show_night.heartbeat("host-0", playing=True, room="room-0")
    clock[0] += 120
    show_night.heartbeat("newcomer", room="another-room")

    assert {room for _file, room in show_night._hosts} == {"room-0", "another-room"}
    # The song it sang still counts when it is heard from again
    show_night.heartbeat("host-0", room="room-0")
    assert show_night.active()


def test_a_restart_does_not_hand_the_room_to_the_first_screen_that_asks(client):
    client.post("/api/show/host", json={"host": "bar", "playing": True})
    _save(client, "bar", 0, [_entry("a", "Dana", "playing")])

    show_night.forget_hosts()

    waiting = client.post("/api/show/host", json={"host": "laptop"}).json()
    assert waiting["host_here"] is False
    assert client.get("/api/show/night?host=laptop").json()["host_here"] is False
    assert client.post("/api/show/host", json={"host": "bar", "playing": True}).json()["host_here"]
    taken = client.post("/api/show/host", json={"host": "laptop", "take": True}).json()
    assert taken["host_here"] is True
