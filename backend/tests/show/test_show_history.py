"""What a room's shows have sung, kept from night to night: every song is written down as
the host screen's save says it was sung, the nights and a singer's songs are read back, and
a night can be taken out by the studio."""

import errno
import json

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend import config
from backend.main import app
from backend.services import show_files, show_history, show_night, show_video_memory

SHOW = "the-venue-passphrase"
QUEEN = "WHayJZ3eMcE"
WAGON = "0ZYQLq6F7K4"
FRIDAY = 1_764_360_000  # a Friday evening
HOUR = 3600


@pytest.fixture
def clock(monkeypatch):
    """The time the history writes songs down at, moved by hand."""
    now = {"at": FRIDAY}
    monkeypatch.setattr(show_history.time, "time", lambda: now["at"])

    def move(seconds: int) -> None:
        now["at"] += seconds

    return move


def _entry(entry_id: str, singer: str, status: str, video_id: str = QUEEN, **source) -> dict:
    song = {"kind": "youtube", "videoId": video_id, "title": "Dancing Queen", "artist": "Sing King"}
    return {"id": entry_id, "singer": singer, "status": status, "source": {**song, **source}}


class Host:
    """A host screen: it saves its queue on top of the revision it last saw."""

    def __init__(self, client, room: str = "main", title: str = "Friday at Sluggos"):
        self.client = client
        self.room = room
        self.title = title
        self.rev = client.get(f"/api/show/night?room={room}").json()["rev"]

    def save(self, queue: list[dict], **extra) -> None:
        body = {
            "host": "bar",
            "rev": self.rev,
            "title": self.title,
            "turns": True,
            "queue": queue,
            "room": self.room,
            **extra,
        }
        res = self.client.put("/api/show/night", json=body)
        assert res.status_code == 200, res.text
        self.rev = res.json()["rev"]

    def sings(self, entry: dict) -> None:
        """The entry waits, goes on stage and ends, as a host screen saves each step."""
        for status in ("waiting", "playing", "done"):
            self.save([{**entry, "status": status}])


def _history(client, room: str = "main") -> dict:
    res = client.get(f"/api/show/history?room={room}")
    assert res.status_code == 200, res.text
    return res.json()


def _night(client, night_id: str, room: str = "main") -> dict:
    res = client.get(f"/api/show/history/nights/{night_id}?room={room}")
    assert res.status_code == 200, res.text
    return res.json()["night"]


def _singer(client, name: str, room: str = "main") -> dict:
    res = client.get("/api/show/history/singer", params={"name": name, "room": room})
    assert res.status_code == 200, res.text
    return res.json()


# --- A song is written down as it ends ------------------------------------------------------


def test_a_room_nobody_has_sung_in_has_no_history(client):
    assert _history(client) == {"nights": [], "singers": [], "most_sung": []}
    assert _singer(client, "Dana") == {"singer": "", "songs": []}
    assert not show_history.history_file().exists()


def test_a_song_is_written_down_when_the_host_screen_says_it_was_sung(client, clock):
    host = Host(client)
    host.save([_entry("a", "Dana", "waiting"), _entry("b", "Sam", "waiting", WAGON)])
    host.save([_entry("a", "Dana", "playing"), _entry("b", "Sam", "waiting", WAGON)])
    assert _history(client)["nights"] == []

    clock(240)
    host.save([_entry("a", "Dana", "done"), _entry("b", "Sam", "waiting", WAGON)])

    (night,) = _history(client)["nights"]
    assert night == {
        "id": night["id"],
        "title": "Friday at Sluggos",
        "started_at": FRIDAY + 240,
        "ended_at": FRIDAY + 240,
        "songs": 1,
        "singers": 1,
    }
    assert _night(client, night["id"])["songs"] == [
        {
            "singer": "Dana",
            "title": "Dancing Queen",
            "artist": "Sing King",
            "kind": "youtube",
            "at": FRIDAY + 240,
        }
    ]


def test_a_night_lists_its_songs_in_the_order_they_were_sung(client, clock):
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting"))
    clock(300)
    host.sings(_entry("b", "Sam", "waiting", kind="library", projectId="song1", title="Halo"))
    clock(300)
    host.sings(_entry("c", "dana", "waiting", WAGON, title="Wagon Wheel"))

    (night,) = _history(client)["nights"]
    # Dana and dana are one singer
    assert (night["songs"], night["singers"]) == (3, 2)
    assert (night["started_at"], night["ended_at"]) == (FRIDAY, FRIDAY + 600)
    sung = _night(client, night["id"])["songs"]
    assert [(s["singer"], s["title"], s["kind"]) for s in sung] == [
        ("Dana", "Dancing Queen", "youtube"),
        ("Sam", "Halo", "library"),
        ("dana", "Wagon Wheel", "youtube"),
    ]


def test_what_was_skipped_or_taken_off_is_not_written_down(client, clock):
    host = Host(client)
    host.save([_entry("a", "Dana", "playing"), _entry("b", "Sam", "waiting")])
    host.save([_entry("a", "Dana", "skipped"), _entry("b", "Sam", "skipped")])

    assert _history(client)["nights"] == []


def test_the_history_outlasts_the_queue_and_a_new_night(client, clock):
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting"))
    # The host clears the singers who have been on, then starts a new night
    host.save([])
    host.save([], new_night=True)

    assert [night["songs"] for night in _history(client)["nights"]] == [1]


# --- Nights ---------------------------------------------------------------------------------


def test_a_new_night_starts_another_night_of_the_history(client, clock):
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting"))
    host.save([], new_night=True)
    host.title = "Saturday at Sluggos"
    clock(HOUR)
    host.sings(_entry("b", "Sam", "waiting", WAGON))

    nights = _history(client)["nights"]
    # The latest first
    assert [(n["title"], n["songs"]) for n in nights] == [
        ("Saturday at Sluggos", 1),
        ("Friday at Sluggos", 1),
    ]
    assert nights[0]["id"] != nights[1]["id"]


def test_a_song_ending_as_the_new_night_starts_belongs_to_the_night_it_was_sung_in(client, clock):
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting"))
    clock(300)
    host.save([_entry("a", "Dana", "done"), _entry("b", "Sam", "playing", WAGON)])
    # One save ends Sam's song and starts the new night
    host.save([_entry("b", "Sam", "done", WAGON)], new_night=True)

    assert [night["songs"] for night in _history(client)["nights"]] == [2]


def test_a_host_who_never_starts_a_new_night_still_gets_a_night_an_evening(client, clock):
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting"))
    clock(3 * HOUR)
    host.sings(_entry("b", "Sam", "waiting", WAGON))
    # A week later, on the same queue
    clock(7 * 24 * HOUR)
    host.sings(_entry("c", "Dana", "waiting", WAGON))

    assert [night["songs"] for night in _history(client)["nights"]] == [1, 2]


def test_each_room_has_a_history_of_its_own(client, clock):
    Host(client).sings(_entry("a", "Dana", "waiting"))
    Host(client, room="at-home", title="Trying it out").sings(_entry("b", "Sam", "waiting"))

    assert [n["title"] for n in _history(client)["nights"]] == ["Friday at Sluggos"]
    assert [n["title"] for n in _history(client, "at-home")["nights"]] == ["Trying it out"]
    assert [s["name"] for s in _history(client, "at-home")["singers"]] == ["Sam"]
    assert _singer(client, "Sam")["songs"] == []


# --- Songs ended by mistake, sung again, and sung while the server was away -----------------


def test_a_song_ended_by_mistake_and_put_back_is_taken_out_again(client, clock):
    host = Host(client)
    host.save([_entry("a", "Dana", "playing")])
    host.save([_entry("a", "Dana", "done")])
    assert _history(client)["nights"][0]["songs"] == 1

    # Undo, a few seconds later: Dana is called next again
    clock(6)
    host.save([_entry("a", "Dana", "waiting")])
    assert _history(client) == {"nights": [], "singers": [], "most_sung": []}

    clock(200)
    host.save([_entry("a", "Dana", "playing")])
    host.save([_entry("a", "Dana", "done")])
    assert _history(client)["nights"][0]["songs"] == 1


def test_a_late_undo_is_taken_out_when_the_host_names_it(client, clock):
    host = Host(client)
    host.save([_entry("a", "Dana", "playing")])
    host.save([_entry("a", "Dana", "done")])
    clock(90)
    host.save([_entry("a", "Dana", "waiting")], put_back=["a"])

    assert _history(client) == {"nights": [], "singers": [], "most_sung": []}


def test_a_singer_who_goes_again_has_sung_twice(client, clock):
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting"))
    # Minutes later Dana joins the line again with the same song
    clock(600)
    host.sings(_entry("a", "Dana", "waiting"))

    (night,) = _history(client)["nights"]
    assert (night["songs"], night["singers"]) == (2, 1)
    (song,) = _singer(client, "Dana")["songs"]
    assert (song["times"], song["last_at"]) == (2, FRIDAY + 600)


def test_songs_sung_while_the_server_was_away_are_written_down_once(client, clock):
    host = Host(client)
    host.save([_entry("a", "Dana", "waiting")])
    # The server could not be reached while Dana sang, and Sam was added and sang: the
    # next save that gets through shows both done
    clock(600)
    queue = [_entry("a", "Dana", "done"), _entry("b", "Sam", "done", WAGON)]
    host.save(queue)
    # Saved again, by another screen that takes the night over with the same queue
    host.save([*queue, _entry("c", "Ali", "waiting")])
    host.save(queue)

    (night,) = _history(client)["nights"]
    assert night["songs"] == 2
    assert [s["singer"] for s in _night(client, night["id"])["songs"]] == ["Dana", "Sam"]


def test_a_browsers_old_queue_saved_into_a_new_room_is_not_a_night(client, clock):
    # A room nobody has saved is given a queue whose songs were sung some other time
    Host(client).save([_entry("a", "Dana", "done"), _entry("b", "Sam", "waiting")])

    assert _history(client)["nights"] == []


def test_a_song_found_sung_is_not_counted_among_the_videos_plays(client, clock):
    host = Host(client)
    host.save([_entry("a", "Dana", "waiting")])
    host.save([_entry("a", "Dana", "waiting"), _entry("b", "Sam", "done", WAGON)])

    assert _history(client)["nights"][0]["songs"] == 1
    assert show_video_memory.known([WAGON]) == {}


# --- Singers --------------------------------------------------------------------------------


def test_everybody_who_has_sung_is_listed_whoever_sang_last_first(client, clock):
    host = Host(client)
    host.sings(_entry("a", "dana", "waiting"))
    clock(300)
    host.sings(_entry("b", "Sam", "waiting", WAGON))
    clock(300)
    host.sings(_entry("c", "Dana", "waiting", WAGON))

    assert _history(client)["singers"] == [
        # The name as it was last written
        {"name": "Dana", "songs": 2, "last_at": FRIDAY + 600},
        {"name": "Sam", "songs": 1, "last_at": FRIDAY + 300},
    ]


def test_a_singers_songs_are_listed_once_each_the_latest_first(client, clock):
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting", duration=231))
    host.save([], new_night=True)
    clock(7 * 24 * HOUR)
    host.sings(_entry("b", "Dana", "waiting", WAGON, title="Wagon Wheel", artist="KaraFun"))
    clock(300)
    host.sings(_entry("c", "DANA ", "waiting", duration=231))
    clock(300)
    host.sings(_entry("d", "Sam", "waiting", "a3vO3thiYV4", title="Halo"))

    found = _singer(client, "  dana")

    assert found["singer"] == "DANA"
    assert found["songs"] == [
        {
            "source": {
                "kind": "youtube",
                "videoId": QUEEN,
                "title": "Dancing Queen",
                "artist": "Sing King",
                "duration": 231,
                "thumbnail": f"https://i.ytimg.com/vi/{QUEEN}/mqdefault.jpg",
            },
            "times": 2,
            "last_at": FRIDAY + 7 * 24 * HOUR + 300,
        },
        {
            "source": {
                "kind": "youtube",
                "videoId": WAGON,
                "title": "Wagon Wheel",
                "artist": "KaraFun",
                "thumbnail": f"https://i.ytimg.com/vi/{WAGON}/mqdefault.jpg",
            },
            "times": 1,
            "last_at": FRIDAY + 7 * 24 * HOUR,
        },
    ]


def test_a_video_the_host_disliked_since_says_so(client, clock):
    Host(client).sings(_entry("a", "Dana", "waiting"))
    show_video_memory.mark(QUEEN, "dislike")

    (song,) = _singer(client, "Dana")["songs"]

    assert song["mark"] == "dislike"


def test_a_library_song_is_told_as_the_library_has_it_now(client, clock):
    main_mod.projects["song1"] = {
        "id": "song1",
        "status": "ready",
        "title": "Neon Skyline (remastered)",
        "artist": "The Midnight Static",
        "duration": 187.5,
        "thumbnail_url": "/static/downloads/song1.jpg",
    }
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting", kind="library", projectId="song1", title="Neon"))
    host.sings(_entry("b", "Dana", "waiting", kind="library", projectId="deleted", title="Gone"))

    gone, kept = _singer(client, "Dana")["songs"]

    assert kept["source"] == {
        "kind": "library",
        "projectId": "song1",
        "title": "Neon Skyline (remastered)",
        "artist": "The Midnight Static",
        "duration": 187.5,
        "thumbnail": "/static/downloads/song1.jpg",
    }
    assert "gone" not in kept
    # A song that has left the library is still named, and cannot be added
    assert (gone["source"]["title"], gone["gone"]) == ("Gone", True)


def test_a_name_that_is_only_spaces_names_nobody(client, clock):
    Host(client).sings(_entry("a", "Dana", "waiting"))

    assert _singer(client, "   ") == {"singer": "", "songs": []}
    assert client.get("/api/show/history/singer").status_code == 422


# --- Taking a night out ---------------------------------------------------------------------


def test_the_studio_takes_a_night_out_of_the_history(client, clock):
    host = Host(client)
    host.sings(_entry("a", "Dana", "waiting"))
    host.save([], new_night=True)
    clock(24 * HOUR)
    host.sings(_entry("b", "Sam", "waiting", WAGON))
    saturday, friday = _history(client)["nights"]

    res = client.delete(f"/api/show/history/nights/{friday['id']}")

    assert res.status_code == 200, res.text
    assert [n["id"] for n in res.json()["nights"]] == [saturday["id"]]
    assert [s["name"] for s in res.json()["singers"]] == ["Sam"]
    assert _singer(client, "Dana")["songs"] == []
    assert client.get(f"/api/show/history/nights/{friday['id']}").status_code == 404
    # Asked twice, and for a night that never was
    assert client.delete(f"/api/show/history/nights/{friday['id']}").status_code == 404
    assert client.delete("/api/show/history/nights/not-a-night").status_code == 404


def test_a_night_is_taken_out_of_its_own_room_only(client, clock):
    Host(client).sings(_entry("a", "Dana", "waiting"))
    (night,) = _history(client)["nights"]

    assert client.delete(f"/api/show/history/nights/{night['id']}?room=at-home").status_code == 404
    assert len(_history(client)["nights"]) == 1


def test_a_venues_show_reads_the_history_and_cannot_take_a_night_out(client, clock, monkeypatch):
    Host(client).sings(_entry("a", "Dana", "waiting"))
    (night,) = _history(client)["nights"]
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)
    venue = TestClient(app)
    token = venue.post("/api/auth/show-login", json={"password": SHOW}).json()["token"]
    venue.cookies.clear()
    venue.headers["X-Show-Token"] = token

    assert venue.get("/api/show/history").json()["nights"][0]["id"] == night["id"]
    assert venue.get(f"/api/show/history/nights/{night['id']}").status_code == 200
    assert venue.get("/api/show/history/singer?name=Dana").json()["singer"] == "Dana"
    assert venue.delete(f"/api/show/history/nights/{night['id']}").status_code == 403
    assert len(_history(client)["nights"]) == 1


def test_a_guest_with_the_venues_code_reads_none_of_it(client, unauth_client, clock):
    host = Host(client)
    host.save([], signup={"open": True})
    host.sings(_entry("a", "Dana", "waiting"))
    code = client.get("/api/show/night").json()["signup"]["code"]
    guest = {"X-Join-Code": code}
    assert unauth_client.get("/api/show/line", headers=guest).status_code == 200

    assert unauth_client.get("/api/show/history", headers=guest).status_code in (401, 403)
    assert unauth_client.get("/api/show/history/singer?name=Dana", headers=guest).status_code in (
        401,
        403,
    )


# --- The file -------------------------------------------------------------------------------


def test_a_night_is_saved_whether_or_not_its_history_can_be_written(client, clock, monkeypatch):
    host = Host(client)
    host.save([_entry("a", "Dana", "playing")])

    real_write = show_files.write_text_atomically

    def full(path, text, **kept):
        # The disk takes the night and refuses the history
        if path == show_history.history_file():
            raise OSError(errno.ENOSPC, "No space left on device")
        real_write(path, text, **kept)

    monkeypatch.setattr(show_files, "write_text_atomically", full)
    host.save([_entry("a", "Dana", "done")])

    assert client.get("/api/show/night").json()["queue"][0]["status"] == "done"
    assert _history(client)["nights"] == []


def test_a_history_that_cannot_be_read_starts_again(client, clock):
    show_history.history_file().write_text("{ not json", encoding="utf-8")

    assert _history(client) == {"nights": [], "singers": [], "most_sung": []}
    Host(client).sings(_entry("a", "Dana", "waiting"))
    assert _history(client)["nights"][0]["songs"] == 1


def test_whatever_else_is_in_the_file_is_left_out(client, clock):
    song = {"entry": "a", "singer": "Dana", "at": FRIDAY, "kind": "youtube", "song": QUEEN}
    stored = {
        "version": 1,
        "rooms": {
            "main": {
                "nights": [
                    {
                        "id": "abc123",
                        "title": "Kept",
                        "songs": [{**song, "title": "Dancing Queen"}],
                    },
                    # No song with a title, a night that is no night, an id that is none
                    {"id": "def456", "title": "Empty", "songs": [song, "nonsense"]},
                    "nonsense",
                    {"id": "../etc", "songs": [{**song, "title": "Dancing Queen"}]},
                ]
            },
            "Not A Room": {"nights": [{"id": "aaa111", "songs": [{**song, "title": "X"}]}]},
        },
    }
    show_history.history_file().write_text(json.dumps(stored), encoding="utf-8")

    assert [n["title"] for n in _history(client)["nights"]] == ["Kept"]


def test_a_room_keeps_its_latest_nights_and_a_night_its_first_songs(client, clock, monkeypatch):
    monkeypatch.setattr(show_history, "MAX_NIGHTS", 2)
    monkeypatch.setattr(show_history, "MAX_SONGS", 2)
    host = Host(client)
    for day, name in enumerate(("Mon", "Tue", "Wed")):
        host.title = name
        host.sings(_entry(f"a{day}", "Dana", "waiting"))
        host.sings(_entry(f"b{day}", "Sam", "waiting"))
        host.sings(_entry(f"c{day}", "Ali", "waiting"))
        host.save([], new_night=True)
        clock(24 * HOUR)

    nights = _history(client)["nights"]

    assert [(n["title"], n["songs"]) for n in nights] == [("Wed", 2), ("Tue", 2)]


def test_the_room_sung_in_longest_ago_makes_way_and_never_the_main_one(client, clock, monkeypatch):
    monkeypatch.setattr(show_history, "MAX_ROOMS", 2)
    Host(client).sings(_entry("a", "Dana", "waiting"))
    clock(HOUR)
    Host(client, room="first").sings(_entry("b", "Sam", "waiting"))
    clock(HOUR)
    Host(client, room="second").sings(_entry("c", "Ali", "waiting"))

    assert len(_history(client)["nights"]) == 1
    assert _history(client, "first")["nights"] == []
    assert len(_history(client, "second")["nights"]) == 1


def test_who_hosts_does_not_matter_to_what_was_sung(client, clock):
    # The same room's history is found by a host screen on another computer
    Host(client).sings(_entry("a", "Dana", "waiting"))
    show_night.forget_hosts()

    assert _history(client)["singers"][0]["name"] == "Dana"
