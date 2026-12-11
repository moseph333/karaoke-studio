"""A show run from the host's phone (``services/show_remote``): the phone reads the night
and what the host screen says of its player, and leaves commands. The host screen collects
them with its heartbeat, carries them out and says it has. The phone never writes a queue,
and a guest's sign-up code opens none of this."""

import pytest
from fastapi.testclient import TestClient

from backend import config, show_auth, show_join
from backend.main import app
from backend.services import show_night, show_remote

SHOW = "the-venue-passphrase"
VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "Ch"}


def _entry(entry_id: str, singer: str, status: str = "waiting") -> dict:
    return {"id": entry_id, "singer": singer, "status": status, "source": dict(VIDEO)}


def _beat(client, host: str = "bar", **extra) -> dict:
    res = client.post("/api/show/host", json={"host": host, **extra})
    assert res.status_code == 200, res.text
    return res.json()


def _send(client, command_id: str, name: str, **fields):
    return client.post("/api/show/remote/commands", json={"id": command_id, "name": name, **fields})


@pytest.fixture
def clock(monkeypatch):
    """The time both the night and the remote go by, to be moved by hand."""
    now = [1_700_000_000.0]
    monkeypatch.setattr(show_night.time, "time", lambda: now[0])
    monkeypatch.setattr(show_remote.time, "time", lambda: now[0])
    return now


# --- Reading the night from a phone --------------------------------------------------------


def test_a_phone_reads_the_night_the_host_screen_saved(client):
    queue = [_entry("a", "Dana", "playing"), _entry("b", "Sam")]
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": queue, "turns": False},
    )
    assert saved.status_code == 200, saved.text

    night = client.get("/api/show/remote").json()

    assert (night["title"], night["turns"], night["rev"]) == ("Friday", False, 1)
    assert [(e["singer"], e["status"]) for e in night["queue"]] == [
        ("Dana", "playing"),
        ("Sam", "waiting"),
    ]
    assert night["host_on"] is True
    # A remote is nobody's host: it is not told that it is
    assert "host_here" not in night
    assert night["waiting"] == []


def test_without_a_host_screen_the_phone_is_told_and_nothing_is_taken(client):
    night = client.get("/api/show/remote").json()

    assert (night["host_on"], night["status"]) == (False, None)
    refused = _send(client, "cmd-0001", "pause")
    assert refused.status_code == 409
    assert "host screen" in refused.json()["detail"]


def test_reading_does_not_make_the_phone_the_host(client):
    client.get("/api/show/remote")

    assert show_night.host_id() is None
    assert _beat(client, "bar")["host_here"] is True


# --- What the player is doing --------------------------------------------------------------


def test_the_phone_is_shown_what_the_host_screen_says_of_its_player(client, clock):
    status = {
        "entry": "a",
        "playing": True,
        "time": 41.5,
        "duration": 200,
        "volume": 0.8,
        "stage": True,
        "resume": {"entry": "b", "at": 12.25},
        "shout": {"text": "Happy birthday Sam!", "confetti": True},
    }
    _beat(client, status=status)
    clock[0] += 3

    told = client.get("/api/show/remote").json()["status"]

    assert told["entry"] == "a"
    assert (told["playing"], told["loading"], told["counting"]) == (True, False, False)
    assert (told["time"], told["duration"], told["volume"], told["stage"]) == (41.5, 200, 0.8, True)
    assert told["trouble"] is None
    assert told["resume"] == {"entry": "b", "at": 12.25}
    assert told["shout"] == {"text": "Happy birthday Sam!", "confetti": True}
    # How old that is, so the phone can tell where the song is by now
    assert told["age"] == 3


def test_what_stands_in_the_songs_way_is_told(client):
    trouble = {"kind": "fetching", "progress": 40}
    _beat(client, status={"entry": "a", "trouble": trouble})

    told = client.get("/api/show/remote").json()["status"]

    assert told["trouble"] == {"kind": "fetching", "message": "", "progress": 40}


def test_the_phone_is_told_of_the_house_music_and_the_next_singers_walk_up_song(client):
    """The host screen writes the walk-up song as `walkUp`; a phone reads `walkup`."""
    status = {
        "entry": None,
        "house": {"on": True, "volume": 0.4, "playing": "Africa by Toto"},
        "walkUp": {"entry": "b", "song": "Eye of the Tiger by Survivor", "ready": True},
    }
    _beat(client, status=status)

    told = client.get("/api/show/remote").json()["status"]

    assert told["house"] == {"on": True, "volume": 0.4, "playing": "Africa by Toto"}
    assert told["walkup"] == {
        "entry": "b",
        "song": "Eye of the Tiger by Survivor",
        "ready": True,
        "playing": False,
    }


def test_a_host_screen_that_says_nothing_of_the_house_music_has_none_for_the_phone(client):
    """A host screen on a version from before the remote had it, or a server without copies."""
    _beat(client, status={"entry": "a", "playing": True})

    told = client.get("/api/show/remote").json()["status"]

    assert told["house"] is None
    assert told["walkup"] is None


def test_a_status_that_is_not_one_does_not_fail_the_heartbeat(client):
    """The heartbeat is how the screen stays the host and collects its sign-ups."""
    beat = _beat(client, status={"entry": "a", "time": "soon", "volume": 9})

    assert beat["host_here"] is True
    assert client.get("/api/show/remote").json()["status"] is None


def test_a_host_screen_that_has_gone_quiet_says_nothing_of_the_player(client, clock):
    _beat(client, status={"entry": "a", "playing": True})
    clock[0] += show_night.HOST_FRESH_SEC + 1

    night = client.get("/api/show/remote").json()

    assert (night["host_on"], night["status"]) == (False, None)


def test_a_screen_that_takes_the_show_over_does_not_inherit_the_last_ones_player(client):
    _beat(client, "bar", status={"entry": "a", "playing": True})

    _beat(client, "laptop", take=True)

    assert client.get("/api/show/remote").json()["status"] is None


# --- Whether a remote is there -------------------------------------------------------------


def test_the_host_screen_learns_that_a_phone_is_there_and_that_it_has_gone(client, clock):
    assert _beat(client)["remote"] is False

    client.get("/api/show/remote")
    assert _beat(client)["remote"] is True

    clock[0] += show_remote.WATCH_FRESH_SEC + 1
    assert _beat(client)["remote"] is False


def test_a_phone_in_one_room_is_not_there_in_another(client):
    client.get("/api/show/remote?room=patio")

    assert _beat(client)["remote"] is False
    assert _beat(client, room="patio")["remote"] is True


# --- Commands ------------------------------------------------------------------------------


def test_a_command_waits_for_the_host_screen_which_carries_it_out_once(client):
    _beat(client)

    sent = _send(client, "cmd-0001", "start", entry="b", resume=True)

    assert sent.status_code == 200, sent.text
    assert sent.json() == {"id": "cmd-0001", "waiting": ["cmd-0001"]}
    assert client.get("/api/show/remote").json()["waiting"] == ["cmd-0001"]
    # Handed over with the heartbeat, and again until the screen says it has run it: an
    # answer that was lost on the way loses nothing
    handed = {"id": "cmd-0001", "name": "start", "entry": "b", "resume": True}
    assert _beat(client)["commands"] == [handed]
    assert _beat(client)["commands"] == [handed]
    assert _beat(client, ran=["cmd-0001"])["commands"] == []
    assert client.get("/api/show/remote").json()["waiting"] == []


def test_commands_are_handed_over_in_the_order_they_were_left(client):
    _beat(client)
    _send(client, "cmd-0001", "end", entry="a")
    _send(client, "cmd-0002", "start", entry="b")
    _send(client, "cmd-0003", "volume", volume=0.4)

    names = [(c["id"], c["name"]) for c in _beat(client)["commands"]]

    assert names == [("cmd-0001", "end"), ("cmd-0002", "start"), ("cmd-0003", "volume")]


def test_a_command_sent_twice_is_carried_out_once(client):
    """A phone that did not hear the answer sends the command again."""
    _beat(client)
    _send(client, "cmd-0001", "pause")
    _send(client, "cmd-0001", "pause")
    assert len(_beat(client)["commands"]) == 1

    _beat(client, ran=["cmd-0001"])
    again = _send(client, "cmd-0001", "pause")

    assert again.status_code == 200
    assert _beat(client)["commands"] == []


def test_a_command_nobody_collected_in_time_is_dropped(client, clock):
    """A pause that arrives a minute late would stop the wrong song."""
    _beat(client)
    _send(client, "cmd-0001", "pause")
    clock[0] += show_remote.COMMAND_FRESH_SEC + 1

    assert client.get("/api/show/remote").json()["waiting"] == []
    assert _beat(client)["commands"] == []


def test_a_screen_that_is_not_the_host_is_handed_nothing(client):
    _beat(client, "bar")
    _send(client, "cmd-0001", "pause")

    other = _beat(client, "laptop")

    assert (other["host_here"], other["commands"], other["remote"]) == (False, [], False)
    assert [c["id"] for c in _beat(client, "bar")["commands"]] == ["cmd-0001"]


def test_commands_stay_in_their_room(client):
    _beat(client, "bar")
    _beat(client, "patio-pc", room="patio")

    _send(client, "cmd-0001", "pause", room="patio")

    assert _beat(client, "bar")["commands"] == []
    assert [c["id"] for c in _beat(client, "patio-pc", room="patio")["commands"]] == ["cmd-0001"]


def test_a_host_screen_that_stopped_collecting_takes_no_more(client):
    _beat(client)
    for n in range(show_remote.COMMANDS_MAX):
        assert _send(client, f"cmd-{n:04d}", "pause").status_code == 200

    refused = _send(client, "cmd-full", "pause")

    assert refused.status_code == 409
    assert "not answering" in refused.json()["detail"]


def test_adding_a_singer_carries_the_song_as_a_queue_entry_holds_it(client):
    _beat(client)
    library = {
        "kind": "library",
        "projectId": "song1",
        "videoId": "x",
        "title": "Neon",
        "artist": "",
    }

    sent = _send(client, "cmd-0001", "add", entry="e1", singer="Dana", source=library)

    assert sent.status_code == 200, sent.text
    (command,) = _beat(client)["commands"]
    assert command == {
        "id": "cmd-0001",
        "name": "add",
        "entry": "e1",
        "singer": "Dana",
        "source": {"kind": "library", "projectId": "song1", "title": "Neon", "artist": ""},
    }


def test_a_song_the_wheel_drew_is_added_with_its_roulette(client):
    _beat(client)
    roulette = {"shown": False, "key": "k", "song": {"title": "Jolene", "artist": "Dolly Parton"}}

    _send(client, "cmd-0001", "add", entry="e1", singer="Dana", source=VIDEO, roulette=roulette)

    (command,) = _beat(client)["commands"]
    assert command["roulette"] == {**roulette, "reel": []}


def test_a_phone_says_what_the_roulettes_wheel_holds(client):
    _beat(client)

    assert _send(client, "cmd-0001", "wheel", wheel="library", on=True).status_code == 200

    assert _beat(client)["commands"] == [{"id": "cmd-0001", "name": "wheel", "wheel": "library"}]


def test_each_command_is_handed_over_with_what_its_name_reads_and_no_more(client):
    _beat(client)
    _send(client, "cmd-0001", "move", entry="b", anchor="a", after=True, volume=0.2)
    _send(client, "cmd-0002", "recall", entry="a", head=True, text="x")
    _send(client, "cmd-0003", "signup", on=True)
    _send(client, "cmd-0004", "shout", text="  Last orders!  ", confetti=True)
    _send(client, "cmd-0005", "pause", entry="a", on=True)
    _send(client, "cmd-0006", "house", on=False, volume=0.3)
    _send(client, "cmd-0007", "house-volume", volume=0.3, on=True)
    _send(client, "cmd-0008", "last-call", seconds=300, entry="a")
    _send(client, "cmd-0009", "last-call", off=True, seconds=300)
    _send(client, "cmd-0010", "call-up", entry="b", on=True)
    _send(client, "cmd-0011", "call-up-stop", entry="b")

    commands = _beat(client)["commands"]

    assert commands == [
        {"id": "cmd-0001", "name": "move", "entry": "b", "anchor": "a", "after": True},
        {"id": "cmd-0002", "name": "recall", "entry": "a", "head": True},
        {"id": "cmd-0003", "name": "signup", "on": True},
        {"id": "cmd-0004", "name": "shout", "text": "Last orders!", "confetti": True},
        {"id": "cmd-0005", "name": "pause"},
        {"id": "cmd-0006", "name": "house", "on": False},
        {"id": "cmd-0007", "name": "house-volume", "volume": 0.3},
        {"id": "cmd-0008", "name": "last-call", "seconds": 300},
        {"id": "cmd-0009", "name": "last-call", "off": True},
        {"id": "cmd-0010", "name": "call-up", "entry": "b"},
        {"id": "cmd-0011", "name": "call-up-stop"},
    ]


@pytest.mark.parametrize(
    "command",
    [
        {"name": "start"},
        {"name": "end"},
        {"name": "add", "entry": "e1", "singer": "Dana"},
        {"name": "add", "entry": "e1", "source": VIDEO},
        {"name": "add", "entry": "e1", "singer": "Dana", "source": {"kind": "library"}},
        {"name": "move", "entry": "b"},
        {"name": "volume"},
        {"name": "volume", "volume": 4},
        {"name": "turns"},
        {"name": "house"},
        {"name": "house-volume"},
        {"name": "house-volume", "volume": -1},
        {"name": "last-call"},
        {"name": "last-call", "seconds": -5},
        {"name": "last-call", "seconds": 7 * 60 * 60},
        {"name": "call-up"},
        {"name": "wheel"},
        {"name": "wheel", "wheel": "vinyl"},
        {"name": "shout", "text": "   "},
        {"name": "shout", "text": "x" * 61},
        {"name": "delete-the-library"},
        {"name": "pause", "room": "Not A Room"},
    ],
)
def test_a_command_that_lacks_what_its_name_needs_is_refused(client, command):
    _beat(client)

    assert _send(client, "cmd-0001", **command).status_code == 422
    assert _beat(client)["commands"] == []


def test_a_command_needs_a_name_of_its_own(client):
    _beat(client)

    assert client.post("/api/show/remote/commands", json={"name": "pause"}).status_code == 422
    assert _send(client, "a b", "pause").status_code == 422


# --- Who may --------------------------------------------------------------------------------


def test_the_phone_needs_a_sign_in(unauth_client):
    assert unauth_client.get("/api/show/remote").status_code == 401
    assert _send(unauth_client, "cmd-0001", "pause").status_code == 401


def test_a_venues_show_sign_in_runs_the_show_from_a_phone(monkeypatch):
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)
    phone = TestClient(app)
    token = phone.post("/api/auth/show-login", json={"password": SHOW}).json()["token"]
    phone.cookies.clear()
    phone.headers["X-Show-Token"] = token
    _beat(phone, "bar")

    assert phone.get("/api/show/remote").status_code == 200
    assert _send(phone, "cmd-0001", "pause").status_code == 200
    assert show_auth.allows("GET", "/api/show/remote")
    assert show_auth.allows("POST", "/api/show/remote/commands")
    assert not show_auth.allows("POST", "/api/show/remote")
    assert not show_auth.allows("DELETE", "/api/show/remote/commands")


def test_a_guests_sign_up_code_opens_nothing_of_the_remote(client):
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    )
    guest = TestClient(app)
    guest.headers["X-Join-Code"] = saved.json()["signup"]["code"]
    assert guest.get("/api/show/line").status_code == 200

    assert guest.get("/api/show/remote").status_code in (401, 403)
    assert _send(guest, "cmd-0001", "pause").status_code in (401, 403)
    assert not show_join.allows("GET", "/api/show/remote")
    assert not show_join.allows("POST", "/api/show/remote/commands")
    assert _beat(client, "bar")["commands"] == []
