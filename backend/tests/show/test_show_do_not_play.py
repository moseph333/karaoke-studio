"""A venue's do-not-play list: the artists and songs its show does not take.

The host keeps the list (the studio's sign-in and the venue's show-only one both may), a
room each. It holds for guests: a karaoke video or a library song that matches leaves what a
phone is offered, and signing up for one, or asking for one to be made, is refused with the
reason. The host's own search is not filtered: the host screen marks what matches."""

import errno
import json

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend import config, show_auth
from backend.main import app
from backend.project_store import SAVE_FAILED_DETAIL
from backend.services import show_blocklist, show_files
from backend.shared_assets import load

PHONE = "phone-0001"
SHOW = "host-of-the-night"
WAGON_WHEEL = {
    "id": "aaaaaaaaaa1",
    "title": "Darius Rucker - Wagon Wheel (Karaoke Version)",
    "channel": "Sing King",
    "duration": 280,
}
DANCING_QUEEN = {
    "id": "aaaaaaaaaa2",
    "title": "ABBA - Dancing Queen (Karaoke Version)",
    "channel": "Sing King",
    "duration": 231,
}
KILLER_QUEEN = {
    "id": "aaaaaaaaaa3",
    "title": "Queen - Killer Queen (Karaoke Version)",
    "channel": "KaraFun Karaoke",
    "duration": 181,
}


def _block(client, kind, words, room=None):
    body = {"kind": kind, "words": words, **({"room": room} if room else {})}
    return client.post("/api/show/blocklist", json=body)


def _listed(client, room=None) -> list[tuple[str, str]]:
    path = "/api/show/blocklist" + (f"?room={room}" if room else "")
    return [(e["kind"], e["words"]) for e in client.get(path).json()["blocked"]]


def _open_sign_up(client, room=None) -> TestClient:
    """A phone holding the code of a night with sign-up open."""
    body = {"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}}
    saved = client.put("/api/show/night", json={**body, **({"room": room} if room else {})})
    assert saved.status_code == 200, saved.text
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]
    return phone


@pytest.fixture
def guest(client) -> TestClient:
    return _open_sign_up(client)


@pytest.fixture
def youtube(monkeypatch):
    """YouTube lists these three videos for any search."""
    found = [WAGON_WHEEL, DANCING_QUEEN, KILLER_QUEEN]
    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", lambda q, limit=5: found)


@pytest.fixture
def library():
    main_mod.projects["song1"] = {
        "id": "song1",
        "status": "ready",
        "title": "Sweet Caroline",
        "artist": "Neil Diamond",
        "duration": 201.0,
    }
    main_mod.projects["song2"] = {
        "id": "song2",
        "status": "ready",
        "title": "All Summer Long",
        "artist": "Kid Rock",
        "duration": 297.0,
    }
    main_mod.projects["song3"] = {
        "id": "song3",
        "status": "ready",
        "title": "Neon Skyline",
        "artist": "The Midnight Static",
        "duration": 62.0,
    }


def _search(phone, words="wagon wheel"):
    return phone.post("/api/show/search", json={"query": words, "device": PHONE})


def _sign_up(phone, source):
    return phone.post(
        "/api/show/signups", json={"singer": "Dana", "device": PHONE, "source": source}
    )


def _video(listed) -> dict:
    return {
        "kind": "youtube",
        "videoId": listed["id"],
        "title": listed["title"],
        "artist": listed["channel"],
    }


# --- The rule -----------------------------------------------------------------------------


@pytest.mark.parametrize("case", load("show_blocklist_cases"), ids=lambda case: case["why"])
def test_the_rule_reads_titles_as_the_shared_cases_say(case):
    got = show_blocklist.matches(case["kind"], case["words"], case["title"], case["artist"])

    assert got is case["blocked"], case


def test_the_first_entry_that_matches_is_the_reason():
    entries = [
        {"id": "a", "kind": "artist", "words": "Kid Rock"},
        {"id": "b", "kind": "song", "words": "Wagon Wheel"},
    ]

    assert show_blocklist.blocked_by(entries, WAGON_WHEEL["title"])["id"] == "b"
    assert show_blocklist.blocked_by(entries, "All Summer Long", "Kid Rock")["id"] == "a"
    assert show_blocklist.blocked_by(entries, DANCING_QUEEN["title"]) is None
    assert show_blocklist.blocked_by([], WAGON_WHEEL["title"]) is None


# --- Keeping the list ---------------------------------------------------------------------


def test_a_host_puts_artists_and_songs_on_the_list_and_reads_it_by_its_words(client):
    added = _block(client, "song", "  Wagon   Wheel ")
    _block(client, "artist", "Kid Rock")
    _block(client, "song", "Closing Time")

    assert added.status_code == 200, added.text
    entry = added.json()["entry"]
    assert (entry["kind"], entry["words"]) == ("song", "Wagon Wheel")
    assert entry["id"] and entry["added_at"] > 0
    assert _listed(client) == [
        ("song", "Closing Time"),
        ("artist", "Kid Rock"),
        ("song", "Wagon Wheel"),
    ]
    assert client.get("/api/show/blocklist").json()["limit"] == show_blocklist.MAX_ENTRIES


def test_what_is_on_the_list_already_is_not_added_twice(client):
    first = _block(client, "artist", "The Beatles").json()["entry"]

    again = _block(client, "artist", "beatles")

    assert again.status_code == 200
    assert again.json()["entry"] == first
    assert _listed(client) == [("artist", "The Beatles")]
    # The same words as a song are another entry
    _block(client, "song", "Beatles")
    assert len(_listed(client)) == 2


def test_an_entry_is_taken_off_the_list(client):
    entry_id = _block(client, "song", "Wagon Wheel").json()["entry"]["id"]
    _block(client, "artist", "Kid Rock")

    removed = client.delete(f"/api/show/blocklist/{entry_id}")

    assert removed.status_code == 200, removed.text
    assert [e["words"] for e in removed.json()["blocked"]] == ["Kid Rock"]
    assert client.delete(f"/api/show/blocklist/{entry_id}").status_code == 404


def test_words_with_no_letter_in_them_and_other_kinds_are_refused(client):
    assert _block(client, "song", "  ?!  ").status_code == 422
    assert _block(client, "song", "").status_code == 422
    assert _block(client, "album", "Thriller").status_code == 422
    assert _listed(client) == []


def test_a_list_takes_only_so_many_entries(client, monkeypatch):
    monkeypatch.setattr(show_blocklist, "MAX_ENTRIES", 2)
    _block(client, "song", "One")
    _block(client, "song", "Two")

    full = _block(client, "song", "Three")

    assert full.status_code == 409
    assert full.json()["detail"] == show_blocklist.FULL_DETAIL
    # One that is on it is still answered
    assert _block(client, "song", "two").status_code == 200


def test_each_room_has_a_list_of_its_own(client):
    _block(client, "song", "Wagon Wheel")
    _block(client, "artist", "Kid Rock", room="at-home")

    assert _listed(client) == [("song", "Wagon Wheel")]
    assert _listed(client, room="at-home") == [("artist", "Kid Rock")]
    entry_id = client.get("/api/show/blocklist").json()["blocked"][0]["id"]
    assert client.delete(f"/api/show/blocklist/{entry_id}?room=at-home").status_code == 404
    assert client.get("/api/show/blocklist?room=No Such Room").status_code == 422


def test_a_new_night_keeps_the_list(client):
    _block(client, "song", "Wagon Wheel")

    night = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Saturday", "queue": [], "new_night": True},
    )

    assert night.status_code == 200, night.text
    assert _listed(client) == [("song", "Wagon Wheel")]


def test_past_the_most_rooms_the_list_left_alone_longest_makes_way(client, monkeypatch):
    monkeypatch.setattr(show_blocklist, "MAX_ROOMS", 2)
    now = [1000]
    monkeypatch.setattr(show_blocklist.time, "time", lambda: now[0])
    _block(client, "song", "Wagon Wheel")
    now[0] = 2000
    _block(client, "song", "Closing Time", room="first")
    now[0] = 3000

    _block(client, "song", "Piano Man", room="second")

    assert _listed(client) == [("song", "Wagon Wheel")]
    assert _listed(client, room="first") == []
    assert _listed(client, room="second") == [("song", "Piano Man")]


def test_a_file_that_cannot_be_read_is_an_empty_list(client):
    show_blocklist.blocklist_file().write_text("{not json", encoding="utf-8")

    assert _listed(client) == []
    assert _block(client, "song", "Wagon Wheel").status_code == 200
    stored = json.loads(show_blocklist.blocklist_file().read_text(encoding="utf-8"))
    assert [e["words"] for e in stored["rooms"]["main"]] == ["Wagon Wheel"]


def test_a_full_disk_refuses_the_entry(client, monkeypatch):
    def no_space(*args, **kwargs):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(show_files, "write_text_atomically", no_space)

    res = _block(client, "song", "Wagon Wheel")

    assert res.status_code == 507
    assert res.json()["detail"] == SAVE_FAILED_DETAIL


# --- Who keeps it -------------------------------------------------------------------------


def test_a_venues_show_sign_in_keeps_its_own_list(monkeypatch):
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)
    venue = TestClient(app)
    token = venue.post("/api/auth/show-login", json={"password": SHOW}).json()["token"]
    venue.cookies.clear()
    venue.headers["X-Show-Token"] = token

    added = _block(venue, "song", "Wagon Wheel")

    assert added.status_code == 200, added.text
    assert _listed(venue) == [("song", "Wagon Wheel")]
    assert venue.delete(f"/api/show/blocklist/{added.json()['entry']['id']}").status_code == 200
    assert _listed(venue) == []


@pytest.mark.parametrize(
    ("method", "path", "allowed"),
    [
        ("GET", "/api/show/blocklist", True),
        ("POST", "/api/show/blocklist", True),
        ("DELETE", "/api/show/blocklist/0123456789ab", True),
        ("DELETE", "/api/show/blocklist", False),
        ("PUT", "/api/show/blocklist", False),
        ("POST", "/api/show/blocklist/0123456789ab", False),
        ("DELETE", "/api/show/blocklist/0123456789ab/more", False),
    ],
)
def test_what_a_show_token_may_ask_of_the_list(method, path, allowed):
    assert show_auth.allows(method, path) is allowed


def test_a_guest_neither_reads_nor_changes_the_list(client, guest):
    entry_id = _block(client, "song", "Wagon Wheel").json()["entry"]["id"]

    assert guest.get("/api/show/blocklist").status_code == 401
    assert _block(guest, "artist", "Kid Rock").status_code == 401
    assert guest.delete(f"/api/show/blocklist/{entry_id}").status_code == 401
    assert _listed(client) == [("song", "Wagon Wheel")]


# --- What a guest is offered --------------------------------------------------------------


def test_a_guests_search_leaves_out_videos_of_a_song_on_the_list_and_says_so(
    client, guest, youtube
):
    _block(client, "song", "Wagon Wheel")

    res = _search(guest)

    assert res.status_code == 200, res.text
    assert [v["id"] for v in res.json()["results"]] == [DANCING_QUEEN["id"], KILLER_QUEEN["id"]]
    assert res.json()["blocked"] == [{"kind": "song", "words": "Wagon Wheel"}]


def test_a_guests_search_leaves_out_an_artists_videos_and_not_a_song_named_alike(
    client, guest, youtube
):
    _block(client, "artist", "Queen")

    res = _search(guest, "queen")

    # "Dancing Queen" is ABBA's; the typed word was the artist's name too
    assert [v["id"] for v in res.json()["results"]] == [WAGON_WHEEL["id"], DANCING_QUEEN["id"]]
    assert res.json()["blocked"] == [{"kind": "artist", "words": "Queen"}]


def test_a_search_that_ran_into_nothing_says_nothing(client, guest, youtube):
    _block(client, "artist", "Kid Rock")

    res = _search(guest)

    assert len(res.json()["results"]) == 3
    assert res.json()["blocked"] == []


def test_the_typed_words_alone_are_told_when_youtube_lists_nothing(client, guest, monkeypatch):
    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", lambda q, limit=5: [])
    _block(client, "song", "Wagon Wheel")

    res = _search(guest, "Wagon Wheel")

    assert res.json() == {"results": [], "blocked": [{"kind": "song", "words": "Wagon Wheel"}]}


def test_the_hosts_own_search_lists_everything(client, youtube):
    _block(client, "song", "Wagon Wheel")

    res = client.post("/api/show/videos/search", json={"query": "wagon wheel"})

    assert len(res.json()["results"]) == 3
    assert "blocked" not in res.json()


def test_a_guest_is_not_offered_the_venues_own_songs_that_are_on_the_list(client, guest, library):
    _block(client, "song", "Sweet Caroline")
    _block(client, "artist", "Kid Rock")

    songs = guest.get("/api/show/songs").json()["songs"]

    assert [song["title"] for song in songs] == ["Neon Skyline"]


def test_another_rooms_list_does_not_hold_for_this_rooms_guests(client, guest, youtube, library):
    _block(client, "song", "Wagon Wheel", room="at-home")
    _block(client, "song", "Sweet Caroline", room="at-home")

    assert len(_search(guest).json()["results"]) == 3
    assert len(guest.get("/api/show/songs").json()["songs"]) == 3
    assert _sign_up(guest, _video(WAGON_WHEEL)).status_code == 200

    # And a room's own list holds for the phones with that room's code
    at_home = _open_sign_up(client, room="at-home")
    assert [v["id"] for v in _search(at_home).json()["results"]] == [
        DANCING_QUEEN["id"],
        KILLER_QUEEN["id"],
    ]
    assert _sign_up(at_home, _video(WAGON_WHEEL)).status_code == 409


# --- Signing up and asking ----------------------------------------------------------------


def test_signing_up_for_a_video_on_the_list_is_refused_with_the_reason(client, guest):
    _block(client, "song", "Wagon Wheel")

    refused = _sign_up(guest, _video(WAGON_WHEEL))

    assert refused.status_code == 409
    assert refused.json()["detail"] == (
        "This venue does not take “Wagon Wheel”. Pick another song."
    )
    assert client.get("/api/show/night?host=bar").json()["inbox"] == []
    assert _sign_up(guest, _video(DANCING_QUEEN)).status_code == 200


def test_signing_up_for_a_library_song_by_an_artist_on_the_list_is_refused(client, guest, library):
    _block(client, "artist", "kid rock")

    refused = _sign_up(guest, {"kind": "library", "projectId": "song2", "title": "Something"})

    # The song is read from the library, whatever title the phone sent
    assert refused.status_code == 409
    assert refused.json()["detail"] == (
        "This venue does not take songs by kid rock. Pick another song."
    )
    assert client.get("/api/show/night?host=bar").json()["inbox"] == []


def test_a_song_taken_off_the_list_can_be_signed_up_for_again(client, guest):
    entry_id = _block(client, "song", "Wagon Wheel").json()["entry"]["id"]
    assert _sign_up(guest, _video(WAGON_WHEEL)).status_code == 409

    client.delete(f"/api/show/blocklist/{entry_id}")

    assert _sign_up(guest, _video(WAGON_WHEEL)).status_code == 200


def test_a_guest_cannot_ask_for_a_song_on_the_list_to_be_made(client, guest):
    _block(client, "song", "Wagon Wheel")
    _block(client, "artist", "Kid Rock")

    song = guest.post(
        "/api/show/guest-requests", json={"song": "wagon wheel darius rucker", "device": PHONE}
    )
    artist = guest.post(
        "/api/show/guest-requests", json={"song": "Kid Rock - Cowboy", "device": PHONE}
    )
    other = guest.post("/api/show/guest-requests", json={"song": "Halo", "device": PHONE})

    assert song.status_code == 409
    assert "Wagon Wheel" in song.json()["detail"]
    assert artist.status_code == 409
    assert "songs by Kid Rock" in artist.json()["detail"]
    assert other.status_code == 200
    assert [r["song"] for r in client.get("/api/show/requests").json()["requests"]] == ["Halo"]


def test_the_host_still_files_a_request_for_a_song_on_the_list(client):
    _block(client, "song", "Wagon Wheel")

    asked = client.post("/api/show/requests", json={"song": "Wagon Wheel", "singer": "Ana"})

    assert asked.status_code == 200
