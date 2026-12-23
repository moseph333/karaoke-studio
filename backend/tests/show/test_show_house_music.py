"""A venue's house music: the list of songs a room plays while nobody is singing, and the
copy the server keeps of each.

The host keeps the list (the studio's sign-in and the venue's show-only one both may), a
room each. A song is added as a catalog names it; the server finds the YouTube upload of
that recording, keeps its sound at one loudness, and says where each song's copy stands."""

import copy
import errno
import json
import shutil
import subprocess
from typing import ClassVar

import pytest
import requests
import yt_dlp
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend import config, show_auth
from backend.main import app
from backend.project_store import SAVE_FAILED_DETAIL
from backend.routers import show as show_routes
from backend.services import (
    show_files,
    show_music,
    show_playlists,
    show_videos,
    song_search,
    youtube_health,
    youtube_pace,
)
from backend.services.downloader import refuse_unsuitable
from backend.services.media_links import UnusableLink
from backend.tests.helpers.song_catalogs import FakeCatalogs, deezer_entry

SHOW = "host-of-the-night"
M4A_BYTES = b"m4a-bytes"
DREAMS = {"title": "Dreams", "artist": "Fleetwood Mac", "duration": 257}
JOLENE = {"title": "Jolene", "artist": "Dolly Parton", "duration": 162}
DREAMS_UPLOAD = {
    "id": "dreamsAAAAA",
    "title": "Fleetwood Mac - Dreams (Official Audio)",
    "artist": "Fleetwood Mac",
    "duration": 258,
}
DREAMS_REISSUE = {
    "id": "dreamsBBBBB",
    "title": "Fleetwood Mac - Dreams (2004 Remaster)",
    "artist": "Some Channel",
    "duration": 262,
}
DREAMS_LIVE = {
    "id": "dreamsLIVE1",
    "title": "Fleetwood Mac - Dreams (Live)",
    "artist": "Fleetwood Mac",
    "duration": 259,
}
JOLENE_UPLOAD = {
    "id": "joleneAAAAA",
    "title": "Dolly Parton - Jolene (Audio)",
    "artist": "Dolly Parton",
    "duration": 161,
}


class YouTube:
    """What YouTube lists for a search, and which uploads download. ``searches`` and
    ``downloaded`` record what was asked."""

    def __init__(self):
        self.uploads = [DREAMS_UPLOAD, DREAMS_LIVE, JOLENE_UPLOAD]
        self.failing: set[str] = set()
        self.error = "HTTP Error 403: Forbidden"
        self.down = False
        self.down_error = "The read operation timed out"
        self.searches: list[str] = []
        self.downloaded: list[str] = []

    def search(self, query, limit=5):
        self.searches.append(query)
        if self.down:
            raise RuntimeError(self.down_error)
        words = query.lower().split()
        return [u for u in self.uploads if all(w in u["title"].lower() for w in words[-1:])]

    def download(self, video_id, on_progress):
        self.downloaded.append(video_id)
        if video_id in self.failing:
            raise RuntimeError(f"Could not download {video_id}: default clients: {self.error}")
        on_progress(50.0)
        target = show_music.audio_dir() / f"{video_id}.fetch.m4a"
        target.write_bytes(M4A_BYTES)
        return target


@pytest.fixture
def youtube(monkeypatch):
    fake = YouTube()
    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", fake.search)
    monkeypatch.setattr(show_music, "download_audio", fake.download)
    return fake


def _add(client, song=DREAMS, room=None):
    return client.post("/api/show/music", json={**song, **({"room": room} if room else {})})


def _music(client, room=None) -> dict:
    res = client.get("/api/show/music" + (f"?room={room}" if room else ""))
    assert res.status_code == 200, res.text
    return res.json()


def _titles(client, room=None) -> list[tuple[str, str]]:
    return [(t["title"], t["status"]) for t in _music(client, room)["tracks"]]


def _copies() -> list[str]:
    return sorted(p.name for p in show_music.audio_dir().iterdir())


# --- The list ---


def test_a_room_starts_with_no_house_music(client):
    assert _music(client) == {
        "tracks": [],
        "closing": None,
        "walkups": [],
        "limit": show_music.MAX_TRACKS,
        "downloads": True,
    }


def test_a_song_added_is_found_and_its_sound_kept(client, youtube):
    added = _add(client)

    assert added.status_code == 200, added.text
    track = added.json()["track"]
    assert (track["title"], track["artist"], track["duration"]) == ("Dreams", "Fleetwood Mac", 257)
    # The job ran after the answer: the list says the copy is there, and where to play it
    (listed,) = _music(client)["tracks"]
    assert listed["id"] == track["id"]
    assert listed["status"] == "ready"
    assert listed["progress"] == 100
    assert listed["url"] == "/api/show/music/audio/dreamsAAAAA"
    assert youtube.searches == ["Fleetwood Mac Dreams"]
    assert _copies() == ["dreamsAAAAA.m4a"]

    sound = client.get(listed["url"])
    assert sound.status_code == 200
    assert sound.headers["content-type"] == "audio/mp4"
    assert sound.content == M4A_BYTES


def test_the_copy_is_served_in_ranges_so_the_music_can_pick_up_part_way(client, youtube):
    _add(client)

    part = client.get("/api/show/music/audio/dreamsAAAAA", headers={"Range": "bytes=2-5"})

    assert part.status_code == 206
    assert part.content == M4A_BYTES[2:6]


def test_the_recording_is_matched_never_a_live_take(client, youtube):
    # YouTube lists the live take first; it is another recording
    youtube.uploads = [DREAMS_LIVE, DREAMS_UPLOAD]

    _add(client)

    assert youtube.downloaded == ["dreamsAAAAA"]


def test_an_upload_that_will_not_download_gives_way_to_the_next(client, youtube):
    youtube.uploads = [DREAMS_UPLOAD, DREAMS_REISSUE]
    youtube.failing = {"dreamsAAAAA"}

    _add(client)

    assert youtube.downloaded == ["dreamsAAAAA", "dreamsBBBBB"]
    assert _titles(client) == [("Dreams", "ready")]
    assert _copies() == ["dreamsBBBBB.m4a"]


def test_a_song_on_the_list_already_is_not_added_twice(client, youtube):
    first = _add(client).json()["track"]

    again = _add(client, {**DREAMS, "title": "  dreams ", "artist": "FLEETWOOD MAC"})

    assert again.status_code == 200
    assert again.json()["track"]["id"] == first["id"]
    assert _titles(client) == [("Dreams", "ready")]
    assert youtube.downloaded == ["dreamsAAAAA"]


def test_songs_are_listed_in_the_order_they_were_added(client, youtube):
    _add(client, JOLENE)
    _add(client, DREAMS)

    assert _titles(client) == [("Jolene", "ready"), ("Dreams", "ready")]


def test_a_song_needs_a_title_and_a_songs_length(client, youtube):
    blank = _add(client, {"title": "   ", "artist": "Nobody"})
    album = _add(client, {**DREAMS, "duration": 45 * 60})

    assert (blank.status_code, blank.json()["detail"]) == (422, show_routes.NO_TITLE_DETAIL)
    assert (album.status_code, album.json()["detail"]) == (422, show_routes.TOO_LONG_DETAIL)
    assert _music(client)["tracks"] == []


def test_a_full_list_takes_no_more(client, youtube, monkeypatch):
    monkeypatch.setattr(show_music, "MAX_TRACKS", 1)
    _add(client)

    full = _add(client, JOLENE)

    assert full.status_code == 409
    assert full.json()["detail"] == show_music.FULL_DETAIL
    assert _titles(client) == [("Dreams", "ready")]


def test_each_room_has_a_list_of_its_own(client, youtube):
    _add(client)
    _add(client, JOLENE, room="patio")

    assert _titles(client) == [("Dreams", "ready")]
    assert _titles(client, "patio") == [("Jolene", "ready")]


def test_a_full_disk_adds_nothing(client, youtube, monkeypatch):
    def full(*args, **kwargs):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(show_files, "write_text_atomically", full)

    res = _add(client)

    assert (res.status_code, res.json()["detail"]) == (507, SAVE_FAILED_DETAIL)
    assert youtube.searches == []


def test_a_list_that_cannot_be_read_is_an_empty_one(client, youtube):
    show_music.music_file().write_text("{not json", encoding="utf-8")

    assert _music(client)["tracks"] == []
    assert _add(client).status_code == 200
    assert _titles(client) == [("Dreams", "ready")]


# --- A song whose copy is not there ---


def test_a_song_nobody_uploaded_says_so_and_can_be_looked_for_again(client, youtube):
    youtube.uploads = [DREAMS_LIVE]

    _add(client)

    (track,) = _music(client)["tracks"]
    assert (track["status"], track["url"]) == ("failed", None)
    assert track["error"] == show_music.NOT_FOUND_DETAIL

    # It is uploaded since: looking again finds it
    youtube.uploads = [DREAMS_UPLOAD]
    again = client.post(f"/api/show/music/{track['id']}/fetch")

    assert again.status_code == 200
    assert _titles(client) == [("Dreams", "ready")]


def test_youtube_not_answering_is_a_failure_to_try_again(client, youtube):
    youtube.down = True

    _add(client)

    (track,) = _music(client)["tracks"]
    assert (track["status"], track["error"]) == ("failed", show_music.FETCH_FAILED_DETAIL)


# --- When YouTube turns the server away ---

BOT_CHECK = "Sign in to confirm you’re not a bot"
HEY_YA = {"title": "Hey Ya!", "artist": "OutKast", "duration": 235}
HEY_YA_UPLOAD = {
    "id": "heyyaAAAAAA",
    "title": "OutKast - Hey Ya! (Official Audio)",
    "artist": "OutKast",
    "duration": 235,
}


def _standing(client) -> list[tuple[str, str, str | None]]:
    return [(t["title"], t["status"], t["error"]) for t in _music(client)["tracks"]]


@pytest.mark.parametrize("error", [BOT_CHECK, "HTTP Error 429: Too Many Requests"])
def test_the_rest_of_a_playlist_is_left_once_youtube_refuses_a_song(client, youtube, error):
    """The queue went on through every song of a pasted playlist, a search and up to three
    uploads each, into a refusal that every one of them would meet."""
    youtube.uploads.append(HEY_YA_UPLOAD)
    youtube.failing = {"dreamsAAAAA", "dreamsLIVE1"}
    youtube.error = error

    _add_all(client, [DREAMS, JOLENE, HEY_YA])

    assert _standing(client) == [
        ("Dreams", "failed", show_music.YOUTUBE_REFUSING_DETAIL),
        ("Jolene", "failed", show_music.LEFT_DETAIL),
        ("Hey Ya!", "failed", show_music.LEFT_DETAIL),
    ]
    # One download was asked for: not the song's other upload, and no other song
    assert youtube.downloaded == ["dreamsAAAAA"]
    assert all("dreams" in words.lower() for words in youtube.searches)
    # The job is over, so the next fetch starts one
    assert show_music.WORKER_KEY not in main_mod.active_cancellations
    assert show_music.claim_worker() is False


def test_a_search_youtube_refuses_leaves_the_rest_too(client, youtube):
    youtube.down = True
    youtube.down_error = "HTTP Error 429: Too Many Requests"

    _add_all(client, [DREAMS, JOLENE])

    assert _standing(client) == [
        ("Dreams", "failed", show_music.YOUTUBE_REFUSING_DETAIL),
        ("Jolene", "failed", show_music.LEFT_DETAIL),
    ]
    assert len(youtube.searches) == 1


def test_a_song_left_behind_is_fetched_when_asked_for_again(client, youtube):
    youtube.failing = {"dreamsAAAAA", "dreamsLIVE1"}
    youtube.error = BOT_CHECK
    _add_all(client, [DREAMS, JOLENE])
    jolene = next(t for t in _music(client)["tracks"] if t["title"] == "Jolene")
    assert jolene["status"] == "failed"

    # Still within the wait after the refusal: one song is tried all the same, which is
    # how the server finds out that YouTube answers again
    assert youtube_pace.refused_lately() > 0
    res = client.post(f"/api/show/music/{jolene['id']}/fetch")

    assert res.status_code == 200
    assert ("Jolene", "ready", None) in _standing(client)


def test_a_song_that_fails_some_other_way_does_not_stop_the_queue(client, youtube):
    youtube.failing = {"dreamsAAAAA", "dreamsLIVE1"}  # a 403: this video, not this server

    _add_all(client, [DREAMS, JOLENE])

    assert [(title, status) for title, status, _ in _standing(client)] == [
        ("Dreams", "failed"),
        ("Jolene", "ready"),
    ]


def test_the_rest_is_left_when_house_music_fails_for_song_after_song(client, youtube):
    """Not a refusal in so many words, but nothing has downloaded for three songs running
    (an old yt-dlp, say): the rest of a hundred songs would fail the same way."""
    for song in ("one", "two", "three"):
        youtube_health.failed("music", song, "HTTP Error 403: Forbidden")
    assert youtube_health.is_failing("music")
    youtube.failing = {"dreamsAAAAA", "dreamsLIVE1"}

    _add_all(client, [DREAMS, JOLENE])

    assert _standing(client)[1] == ("Jolene", "failed", show_music.LEFT_DETAIL)
    assert "joleneAAAAA" not in youtube.downloaded


def test_a_recording_that_is_refused_says_why(client, youtube, monkeypatch):
    def live(video_id, on_progress):
        raise UnusableLink("That link is a live stream, which has no end to download.")

    monkeypatch.setattr(show_music, "download_audio", live)

    _add(client)

    (track,) = _music(client)["tracks"]
    assert track["status"] == "failed"
    assert track["error"] == "That link is a live stream, which has no end to download."


def test_a_fetch_the_server_did_not_finish_is_missing_until_asked_for_again(client, youtube):
    youtube.down = True
    _add(client)
    # The server restarted: what it remembered of the job is gone
    show_music.reset()
    (track,) = _music(client)["tracks"]
    assert (track["status"], track["error"]) == ("missing", None)

    youtube.down = False
    client.post(f"/api/show/music/{track['id']}/fetch")

    assert _titles(client) == [("Dreams", "ready")]


def test_a_copy_that_was_lost_is_fetched_again_from_the_same_upload(client, youtube):
    _add(client)
    show_music.audio_file("dreamsAAAAA").unlink()
    (track,) = _music(client)["tracks"]
    assert track["status"] == "missing"
    # YouTube lists nothing for it any more; the upload it came from is still known
    youtube.uploads = []

    client.post(f"/api/show/music/{track['id']}/fetch")

    assert youtube.downloaded == ["dreamsAAAAA", "dreamsAAAAA"]
    assert _titles(client) == [("Dreams", "ready")]


def test_fetching_a_song_that_has_its_copy_starts_nothing(client, youtube):
    track = _add(client).json()["track"]

    client.post(f"/api/show/music/{track['id']}/fetch")

    assert youtube.downloaded == ["dreamsAAAAA"]


def test_a_song_that_is_not_on_the_list_cannot_be_fetched(client, youtube):
    res = client.post("/api/show/music/0a1b2c3d4e5f/fetch")

    assert (res.status_code, res.json()["detail"]) == (404, show_routes.NOT_ON_MUSIC_LIST_DETAIL)


def test_a_server_that_keeps_no_copies_has_no_house_music(client, youtube, monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_DOWNLOADS", "0")

    res = _add(client)

    assert (res.status_code, res.json()["detail"]) == (409, show_routes.NO_COPIES_DETAIL)
    assert _music(client)["downloads"] is False
    assert _music(client)["tracks"] == []


# --- Taking a song off ---


def test_a_song_taken_off_takes_its_copy_with_it(client, youtube):
    track = _add(client).json()["track"]
    _add(client, JOLENE)

    removed = client.delete(f"/api/show/music/{track['id']}")

    assert removed.status_code == 200
    assert [t["title"] for t in removed.json()["tracks"]] == ["Jolene"]
    assert _copies() == ["joleneAAAAA.m4a"]


def test_a_copy_two_rooms_play_stays_until_the_last_one_drops_it(client, youtube):
    main = _add(client).json()["track"]
    patio = _add(client, room="patio").json()["track"]
    # One recording, fetched once
    assert youtube.downloaded == ["dreamsAAAAA"]

    client.delete(f"/api/show/music/{main['id']}")
    assert _copies() == ["dreamsAAAAA.m4a"]
    assert _titles(client, "patio") == [("Dreams", "ready")]

    client.delete(f"/api/show/music/{patio['id']}?room=patio")
    assert _copies() == []


def test_a_song_is_removed_from_its_own_room_only(client, youtube):
    track = _add(client).json()["track"]

    res = client.delete(f"/api/show/music/{track['id']}?room=patio")

    assert (res.status_code, res.json()["detail"]) == (404, show_routes.NOT_ON_MUSIC_LIST_DETAIL)
    assert _titles(client) == [("Dreams", "ready")]


def test_a_song_removed_while_it_was_fetched_leaves_no_copy(client, youtube, monkeypatch):
    def removed_meanwhile(video_id, on_progress):
        (track,) = show_music.listing()["tracks"]
        show_music.remove(track["id"])
        return youtube.download(video_id, on_progress)

    monkeypatch.setattr(show_music, "download_audio", removed_meanwhile)

    _add(client)

    assert _music(client)["tracks"] == []
    assert _copies() == []


# --- The closing song ---


def test_one_song_of_the_list_is_the_closing_song(client, youtube):
    _add(client)
    jolene = _add(client, JOLENE).json()["track"]

    chosen = client.put("/api/show/music/closing", json={"track": jolene["id"]})

    assert chosen.status_code == 200
    assert chosen.json()["closing"] == jolene["id"]
    assert _music(client)["closing"] == jolene["id"]

    none = client.put("/api/show/music/closing", json={"track": None})
    assert none.json()["closing"] is None


def test_the_closing_song_is_one_of_the_rooms_own(client, youtube):
    track = _add(client).json()["track"]

    other_room = client.put("/api/show/music/closing", json={"track": track["id"], "room": "patio"})
    unknown = client.put("/api/show/music/closing", json={"track": "0a1b2c3d4e5f"})

    assert other_room.status_code == 404
    assert unknown.status_code == 404
    assert _music(client)["closing"] is None


def test_removing_the_closing_song_leaves_the_room_without_one(client, youtube):
    track = _add(client).json()["track"]
    _add(client, JOLENE)
    client.put("/api/show/music/closing", json={"track": track["id"]})

    client.delete(f"/api/show/music/{track['id']}")

    assert _music(client)["closing"] is None


# --- Looking for a song to add ---


def _catalogs(monkeypatch, **listings) -> FakeCatalogs:
    fake = FakeCatalogs(
        deezer=listings.get(
            "deezer",
            {
                "dreams": [
                    deezer_entry("Dreams", "Fleetwood Mac", song_id=1, duration=257, rank=900_000),
                    deezer_entry("Dreams", "The Cranberries", song_id=2, duration=271),
                ]
            },
        ),
        itunes={},
        suggest={},
        down=listings.get("down", ()),
    )
    monkeypatch.setattr(song_search, "_get_json", fake)
    return fake


def test_the_search_lists_songs_as_a_catalog_names_them(client, youtube, monkeypatch):
    _catalogs(monkeypatch)

    res = client.post("/api/show/music/search", json={"query": "  dreams "})

    assert res.status_code == 200, res.text
    data = res.json()
    assert data["query"] == "dreams"
    assert data["sources"] == ["deezer", "itunes"]
    assert [(r["title"], r["artist"], r["duration"], r["listed"]) for r in data["results"]] == [
        ("Dreams", "Fleetwood Mac", 257, False),
        ("Dreams", "The Cranberries", 271, False),
    ]


def test_the_search_says_which_songs_the_room_already_has(client, youtube, monkeypatch):
    _catalogs(monkeypatch)
    _add(client)

    here = client.post("/api/show/music/search", json={"query": "dreams"}).json()
    patio = client.post("/api/show/music/search", json={"query": "dreams", "room": "patio"}).json()

    assert [r["listed"] for r in here["results"]] == [True, False]
    assert [r["listed"] for r in patio["results"]] == [False, False]


def test_a_search_no_catalog_answers_lists_nothing(client, monkeypatch):
    _catalogs(monkeypatch, down=("deezer", "itunes"))

    data = client.post("/api/show/music/search", json={"query": "dreams"}).json()

    assert (data["sources"], data["results"]) == ([], [])


def test_a_search_needs_words(client):
    res = client.post("/api/show/music/search", json={"query": " ?! "})

    assert (res.status_code, res.json()["detail"]) == (422, show_routes.NO_WORDS_DETAIL)


# --- Who may ---


@pytest.fixture
def venue(monkeypatch):
    """A browser signed in with the show passphrase alone."""
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)
    browser = TestClient(app)
    res = browser.post("/api/auth/show-login", json={"password": SHOW})
    assert res.status_code == 200, res.text
    return browser


def test_a_venue_keeps_its_own_house_music(venue, youtube, monkeypatch):
    _catalogs(monkeypatch)

    assert venue.post("/api/show/music/search", json={"query": "dreams"}).status_code == 200
    track = _add(venue).json()["track"]
    assert _titles(venue) == [("Dreams", "ready")]
    # The player's requests carry the cookie alone, as a media element's do
    assert venue.get("/api/show/music/audio/dreamsAAAAA").content == M4A_BYTES
    assert venue.put("/api/show/music/closing", json={"track": track["id"]}).status_code == 200
    assert venue.post(f"/api/show/music/{track['id']}/fetch").status_code == 200
    assert venue.delete(f"/api/show/music/{track['id']}").status_code == 200
    assert _music(venue)["tracks"] == []


def test_a_guest_reaches_none_of_it(client, youtube):
    _add(client)
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    )
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]

    assert phone.get("/api/show/music").status_code in (401, 403)
    assert phone.post("/api/show/music", json=JOLENE).status_code in (401, 403)
    assert phone.get("/api/show/music/audio/dreamsAAAAA").status_code in (401, 403)
    assert _add_all(phone, [JOLENE]).status_code in (401, 403)
    assert _another(phone, _music(client)["tracks"][0]).status_code in (401, 403)
    assert _titles(client) == [("Dreams", "ready")]


def test_only_a_video_id_names_a_copy(client):
    assert client.get("/api/show/music/audio/..%2Fshow_music").status_code == 404
    assert client.get("/api/show/music/audio/nothere0000").status_code == 404
    assert show_auth.allows("GET", "/api/show/music/audio/a/b") is False


# --- A playlist's songs, read from its link ---

PLAYLIST_ID = "37i9dQZF1DX4UtSsGT1Sbe"
PLAYLIST_LINK = f"https://open.spotify.com/playlist/{PLAYLIST_ID}?si=0123456789abcdef"


def _entry(title, artists, millis, **extra) -> dict:
    """One song as Spotify's embed page lists it (the fields this app reads, and a few of
    the ones it does not)."""
    return {
        "uri": "spotify:track:3sK8wGT43QFpWrvNQsrQya",
        "uid": "357844753330554b48466b",
        "title": title,
        "subtitle": artists,
        "isExplicit": False,
        "duration": millis,
        "isPlayable": True,
        "entityType": "track",
        **extra,
    }


BAR_SONGS = [
    _entry("Dreams", "Fleetwood Mac", 257800),
    # Artists are joined with a comma and a no-break space
    _entry("Jolene", "Dolly Parton,\xa0Somebody Else", 161533, isExplicit=True),
    _entry("The Joe Show #12", "Joe", 3_600_000, entityType="episode"),
    _entry("Dreams", "Fleetwood Mac", 257800),
    _entry("", "Nobody", 1000),
]


def _embed_page(songs=BAR_SONGS, name="Sluggos between singers") -> str:
    entity = {"type": "playlist", "name": name, "title": name, "trackList": songs}
    data = {"props": {"pageProps": {"state": {"data": {"entity": entity}}}}}
    return (
        '<!DOCTYPE html><html><body><div id="__next"></div>'
        f'<script id="__NEXT_DATA__" type="application/json">{json.dumps(data)}</script>'
        "</body></html>"
    )


GONE_PAGE = (
    '<script id="__NEXT_DATA__" type="application/json">'
    '{"props": {"pageProps": {"status": 404, "title": "Page not found"}}}</script>'
)


@pytest.fixture
def spotify(monkeypatch):
    """Spotify's embed pages by address; ``asked`` records what was read."""
    pages = {f"https://open.spotify.com/embed/playlist/{PLAYLIST_ID}": _embed_page()}
    asked: list[str] = []

    def get_page(url):
        asked.append(url)
        page = pages.get(url)
        if isinstance(page, Exception):
            raise page
        return page if page is not None else GONE_PAGE

    monkeypatch.setattr(show_playlists, "_get_page", get_page)
    get_page.pages = pages
    get_page.asked = asked
    return get_page


@pytest.mark.parametrize(
    "typed",
    [
        PLAYLIST_LINK,
        f"https://open.spotify.com/playlist/{PLAYLIST_ID}",
        f"open.spotify.com/playlist/{PLAYLIST_ID}",
        f"https://open.spotify.com/intl-de/playlist/{PLAYLIST_ID}?si=abc&pi=xyz",
        f"https://open.spotify.com/embed/playlist/{PLAYLIST_ID}",
        f"spotify:playlist:{PLAYLIST_ID}",
        f"spotify:user:spotify:playlist:{PLAYLIST_ID}",
        f"  https://OPEN.SPOTIFY.COM/playlist/{PLAYLIST_ID}  ",
    ],
)
def test_a_playlists_link_is_known_however_it_was_copied(typed):
    assert show_playlists.playlist_id(typed) == PLAYLIST_ID


@pytest.mark.parametrize(
    "typed",
    [
        "dreams fleetwood mac",
        "https://open.spotify.com/track/3sK8wGT43QFpWrvNQsrQya",
        "https://open.spotify.com/album/1bt6q2SruMsBtcerNVtpZB",
        "https://open.spotify.com/playlist/tooshort",
        f"https://example.com/playlist/{PLAYLIST_ID}",
        f"playlist {PLAYLIST_ID}",
        "",
    ],
)
def test_what_is_not_a_playlists_link(typed):
    assert show_playlists.playlist_id(typed) is None


def test_a_playlist_is_read_as_songs_with_a_title_the_first_artist_and_a_length():
    playlist = show_playlists.parse(_embed_page())

    assert playlist.name == "Sluggos between singers"
    assert [(s.title, s.artist, s.duration, s.explicit) for s in playlist.songs] == [
        ("Dreams", "Fleetwood Mac", 257.8, False),
        ("Jolene", "Dolly Parton", 161.533, True),
    ]
    assert playlist.more is False


def test_a_playlist_of_a_hundred_listed_songs_may_hold_more():
    songs = [_entry(f"Song {n}", "Band", 200_000) for n in range(show_playlists.PAGE_SONGS)]

    playlist = show_playlists.parse(_embed_page(songs))

    assert len(playlist.songs) == 100
    assert playlist.more is True


@pytest.mark.parametrize("page", [GONE_PAGE, "<html>Something else</html>", "", _embed_page([])])
def test_a_page_with_no_playlist_in_it_says_so(page):
    with pytest.raises(show_playlists.PlaylistUnreadable):
        show_playlists.parse(page)


def test_a_playlist_spotify_refuses_cannot_be_read_and_one_it_cannot_serve_is_no_answer(spotify):
    def http_error(status):
        response = requests.Response()
        response.status_code = status
        return requests.HTTPError(f"{status}", response=response)

    address = f"https://open.spotify.com/embed/playlist/{PLAYLIST_ID}"
    spotify.pages[address] = http_error(404)
    with pytest.raises(show_playlists.PlaylistUnreadable):
        show_playlists.read(PLAYLIST_ID)

    spotify.pages[address] = http_error(503)
    with pytest.raises(show_playlists.PlaylistNotAnswering):
        show_playlists.read(PLAYLIST_ID)

    spotify.pages[address] = requests.ConnectionError("no route")
    with pytest.raises(show_playlists.PlaylistNotAnswering):
        show_playlists.read(PLAYLIST_ID)


def test_a_pasted_playlist_lists_its_songs_to_add(client, youtube, spotify):
    _add(client)

    res = client.post("/api/show/music/search", json={"query": PLAYLIST_LINK})

    assert res.status_code == 200, res.text
    body = res.json()
    assert body["playlist"] == {"name": "Sluggos between singers", "more": False}
    assert body["sources"] == ["spotify"]
    assert [
        (s["title"], s["artist"], s["duration"], s["explicit"], s["listed"])
        for s in body["results"]
    ] == [
        ("Dreams", "Fleetwood Mac", 257.8, False, True),
        ("Jolene", "Dolly Parton", 161.533, True, False),
    ]
    assert spotify.asked == [f"https://open.spotify.com/embed/playlist/{PLAYLIST_ID}"]


def test_a_search_for_words_names_no_playlist(client, monkeypatch):
    _catalogs(monkeypatch)

    assert (
        client.post("/api/show/music/search", json={"query": "dreams"}).json()["playlist"] is None
    )


def test_a_private_playlist_says_it_has_to_be_public(client, spotify):
    spotify.pages.clear()

    res = client.post("/api/show/music/search", json={"query": PLAYLIST_LINK})

    assert res.status_code == 404
    assert res.json()["detail"] == show_playlists.UNREADABLE_DETAIL


def test_spotify_not_answering_is_said_in_words(client):
    # No test reaches Spotify: unstubbed, the page cannot be fetched
    res = client.post("/api/show/music/search", json={"query": PLAYLIST_LINK})

    assert res.status_code == 502
    assert res.json()["detail"] == show_playlists.NO_ANSWER_DETAIL


@pytest.mark.parametrize(
    "link",
    [
        "https://open.spotify.com/track/3sK8wGT43QFpWrvNQsrQya",
        "https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb",
        "spotify:album:1bt6q2SruMsBtcerNVtpZB",
    ],
)
def test_a_link_that_is_not_a_playlist_is_not_searched_as_words(client, monkeypatch, link):
    catalogs = _catalogs(monkeypatch)

    res = client.post("/api/show/music/search", json={"query": link})

    assert res.status_code == 422
    assert res.json()["detail"] == show_playlists.NOT_A_PLAYLIST_DETAIL
    assert catalogs.requests == []


# --- Many songs at once ---

REISSUED = {"title": "Dreams", "artist": "Fleetwood Mac", "duration": 257.8}


def _add_all(client, songs, room=None):
    return client.post(
        "/api/show/music/all", json={"songs": songs, **({"room": room} if room else {})}
    )


def test_a_playlists_songs_are_added_in_one_go_and_fetched_one_after_another(client, youtube):
    res = _add_all(client, [DREAMS, JOLENE])

    assert res.status_code == 200, res.text
    body = res.json()
    assert (body["added"], body["already"], body["left_out"]) == (2, 0, 0)
    # The answer came before the fetches: both were still to get
    assert [(t["title"], t["status"]) for t in body["tracks"]] == [
        ("Dreams", "fetching"),
        ("Jolene", "fetching"),
    ]
    assert _titles(client) == [("Dreams", "ready"), ("Jolene", "ready")]
    assert youtube.downloaded == ["dreamsAAAAA", "joleneAAAAA"]
    # One job did both, and it is over
    assert show_music.WORKER_KEY not in main_mod.active_cancellations
    assert show_music.claim_worker() is False


def test_songs_the_list_has_are_counted_not_added_again(client, youtube):
    _add(client)

    body = _add_all(client, [{**DREAMS, "title": "DREAMS"}, JOLENE, JOLENE]).json()

    assert (body["added"], body["already"], body["left_out"]) == (1, 2, 0)
    assert _titles(client) == [("Dreams", "ready"), ("Jolene", "ready")]


def test_a_playlist_longer_than_the_list_has_room_for_is_added_as_far_as_it_goes(
    client, youtube, monkeypatch
):
    monkeypatch.setattr(show_music, "MAX_TRACKS", 2)
    _add(client)
    podcast = {"title": "The Joe Show", "artist": "Joe", "duration": 3600}

    body = _add_all(client, [podcast, JOLENE, {"title": "Landslide", "artist": "x"}]).json()

    assert (body["added"], body["already"], body["left_out"]) == (1, 0, 2)
    assert [title for title, _ in _titles(client)] == ["Dreams", "Jolene"]


def test_adding_many_needs_songs_and_a_server_that_keeps_copies(client, youtube, monkeypatch):
    assert _add_all(client, []).status_code == 422
    assert _add_all(client, [{"artist": "No title"}]).status_code == 422

    monkeypatch.setenv("SHOW_VIDEO_DOWNLOADS", "0")
    assert _add_all(client, [DREAMS]).status_code == 409
    assert _music(client)["tracks"] == []


def test_a_full_disk_adds_none_of_the_playlist(client, youtube, monkeypatch):
    def full(path, text, **kept):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(show_files, "write_text_atomically", full)

    res = _add_all(client, [DREAMS, JOLENE])

    assert res.status_code == 507
    assert res.json()["detail"] == SAVE_FAILED_DETAIL


def test_a_song_asked_for_while_the_job_works_waits_for_that_job(client, youtube, monkeypatch):
    claims: list[bool] = []

    def asked_meanwhile(video_id, on_progress):
        if video_id == "dreamsAAAAA":
            jolene = show_music.add(**JOLENE)
            assert show_music.claim_fetch("main", jolene["id"]) is True
            # A job is at work already: nobody starts a second
            claims.append(show_music.claim_worker())
        return youtube.download(video_id, on_progress)

    monkeypatch.setattr(show_music, "download_audio", asked_meanwhile)

    _add(client)

    assert claims == [False]
    assert _titles(client) == [("Dreams", "ready"), ("Jolene", "ready")]
    assert youtube.downloaded == ["dreamsAAAAA", "joleneAAAAA"]


def test_a_song_that_fails_does_not_hold_up_the_ones_behind_it(client, youtube):
    youtube.failing = {"dreamsAAAAA"}

    _add_all(client, [DREAMS, JOLENE])

    assert _titles(client) == [("Dreams", "failed"), ("Jolene", "ready")]


# --- The wrong recording ---


def _another(client, track, room=None):
    return client.post(f"/api/show/music/{track['id']}/another" + (f"?room={room}" if room else ""))


def test_a_recording_the_host_turns_down_makes_way_for_another(client, youtube):
    youtube.uploads = [DREAMS_UPLOAD, DREAMS_REISSUE]
    track = _add(client).json()["track"]
    assert _copies() == ["dreamsAAAAA.m4a"]

    res = _another(client, track)

    assert res.status_code == 200, res.text
    # The answer came before the fetch: the first copy is gone, the next is on its way
    (answered,) = res.json()["tracks"]
    assert (answered["status"], answered["url"]) == ("fetching", None)
    (listed,) = _music(client)["tracks"]
    assert (listed["status"], listed["url"]) == ("ready", "/api/show/music/audio/dreamsBBBBB")
    assert _copies() == ["dreamsBBBBB.m4a"]
    assert youtube.downloaded == ["dreamsAAAAA", "dreamsBBBBB"]


def test_a_recording_turned_down_stays_turned_down(client, youtube):
    youtube.uploads = [DREAMS_UPLOAD, DREAMS_REISSUE]
    track = _add(client).json()["track"]
    _another(client, track)
    # The copy is lost: fetching again does not go back to the upload the host turned down
    show_music.audio_file("dreamsBBBBB").unlink()

    client.post(f"/api/show/music/{track['id']}/fetch")

    assert youtube.downloaded == ["dreamsAAAAA", "dreamsBBBBB", "dreamsBBBBB"]


def test_with_no_other_recording_the_song_says_so_and_trying_again_brings_the_first_back(
    client, youtube
):
    track = _add(client).json()["track"]

    _another(client, track)

    (listed,) = _music(client)["tracks"]
    assert (listed["status"], listed["error"]) == ("failed", show_music.NO_OTHER_DETAIL)
    assert _copies() == []

    client.post(f"/api/show/music/{track['id']}/fetch")

    assert _titles(client) == [("Dreams", "ready")]
    assert _copies() == ["dreamsAAAAA.m4a"]


def test_youtube_not_answering_keeps_what_was_turned_down(client, youtube):
    youtube.uploads = [DREAMS_UPLOAD, DREAMS_REISSUE]
    track = _add(client).json()["track"]
    youtube.down = True

    _another(client, track)

    (listed,) = _music(client)["tracks"]
    assert (listed["status"], listed["error"]) == ("failed", show_music.FETCH_FAILED_DETAIL)

    youtube.down = False
    client.post(f"/api/show/music/{track['id']}/fetch")

    assert _music(client)["tracks"][0]["url"] == "/api/show/music/audio/dreamsBBBBB"


def test_only_a_song_with_a_recording_can_have_another(client, youtube):
    youtube.uploads = []
    track = _add(client).json()["track"]

    none_yet = _another(client, track)
    unknown = _another(client, {"id": "0a1b2c3d4e5f"})
    other_room = _another(client, track, room="patio")

    assert none_yet.status_code == 409
    assert none_yet.json()["detail"] == show_routes.NO_RECORDING_DETAIL
    assert unknown.status_code == 404
    assert other_room.status_code == 404


def test_another_recording_in_one_room_leaves_the_other_rooms_copy(client, youtube):
    youtube.uploads = [DREAMS_UPLOAD, DREAMS_REISSUE]
    track = _add(client).json()["track"]
    _add(client, room="patio")

    _another(client, track)

    assert _copies() == ["dreamsAAAAA.m4a", "dreamsBBBBB.m4a"]
    assert _music(client)["tracks"][0]["url"] == "/api/show/music/audio/dreamsBBBBB"
    assert _music(client, "patio")["tracks"][0]["url"] == "/api/show/music/audio/dreamsAAAAA"


def test_a_venue_adds_a_playlist_and_turns_a_recording_down(venue, youtube, spotify):
    youtube.uploads = [DREAMS_UPLOAD, DREAMS_REISSUE, JOLENE_UPLOAD]

    found = venue.post("/api/show/music/search", json={"query": PLAYLIST_LINK})
    assert found.status_code == 200, found.text
    songs = [{k: s[k] for k in ("title", "artist", "duration")} for s in found.json()["results"]]
    assert _add_all(venue, songs).status_code == 200
    assert _titles(venue) == [("Dreams", "ready"), ("Jolene", "ready")]
    dreams = _music(venue)["tracks"][0]
    assert _another(venue, dreams).status_code == 200
    assert _music(venue)["tracks"][0]["url"] == "/api/show/music/audio/dreamsBBBBB"


# --- The song a singer walks up to ---

TIGER = {"title": "Eye of the Tiger", "artist": "Survivor", "duration": 245}
TIGER_UPLOAD = {
    "id": "tigerAAAAAA",
    "title": "Survivor - Eye of the Tiger (Official Audio)",
    "artist": "Survivor",
    "duration": 246,
}


def _walk_up(client, singer, song=TIGER, room=None):
    return client.put(
        "/api/show/music/walkups",
        json={"singer": singer, **song, **({"room": room} if room else {})},
    )


def _walk_ups(client, room=None) -> list[tuple[str, str, str]]:
    return [(w["singer"], w["title"], w["status"]) for w in _music(client, room)["walkups"]]


@pytest.fixture
def tiger(youtube):
    youtube.uploads = [*youtube.uploads, TIGER_UPLOAD]
    return youtube


def test_a_singers_walk_up_song_is_found_and_kept_like_a_song_of_the_list(client, tiger):
    res = _walk_up(client, "Maria")

    assert res.status_code == 200, res.text
    (walkup,) = _music(client)["walkups"]
    assert (walkup["singer"], walkup["title"], walkup["artist"], walkup["duration"]) == (
        "Maria",
        "Eye of the Tiger",
        "Survivor",
        245,
    )
    assert (walkup["status"], walkup["url"]) == ("ready", "/api/show/music/audio/tigerAAAAAA")
    assert _copies() == ["tigerAAAAAA.m4a"]
    assert client.get(walkup["url"]).content == M4A_BYTES
    # It is nobody's house music
    assert _music(client)["tracks"] == []


def test_a_singer_has_one_walk_up_song_and_a_new_one_takes_its_place(client, tiger):
    _walk_up(client, "Maria")

    _walk_up(client, "  maria ", JOLENE)

    assert _walk_ups(client) == [("maria", "Jolene", "ready")]
    assert _copies() == ["joleneAAAAA.m4a"]


def test_the_song_a_singer_already_has_is_not_fetched_again(client, tiger):
    _walk_up(client, "Maria")
    first = _music(client)["walkups"]

    _walk_up(client, "MARIA", {**TIGER, "title": "eye of the tiger"})

    assert _music(client)["walkups"] == first
    assert tiger.downloaded == ["tigerAAAAAA"]


def test_two_singers_may_walk_up_to_the_same_song_and_share_its_copy(client, tiger):
    _walk_up(client, "Maria")
    _walk_up(client, "Sam")
    assert _walk_ups(client) == [
        ("Maria", "Eye of the Tiger", "ready"),
        ("Sam", "Eye of the Tiger", "ready"),
    ]
    assert tiger.downloaded == ["tigerAAAAAA"]
    maria = _music(client)["walkups"][0]

    gone = client.delete(f"/api/show/music/walkups/{maria['id']}")

    assert gone.status_code == 200
    assert _walk_ups(client) == [("Sam", "Eye of the Tiger", "ready")]
    assert _copies() == ["tigerAAAAAA.m4a"]


def test_a_walk_up_song_shares_its_copy_with_the_house_music(client, youtube):
    track = _add(client).json()["track"]
    _walk_up(client, "Maria", DREAMS)
    assert youtube.downloaded == ["dreamsAAAAA"]

    client.delete(f"/api/show/music/{track['id']}")

    assert _copies() == ["dreamsAAAAA.m4a"]
    assert _walk_ups(client) == [("Maria", "Dreams", "ready")]
    (walkup,) = _music(client)["walkups"]
    client.delete(f"/api/show/music/walkups/{walkup['id']}")
    assert _copies() == []


def test_taking_a_walk_up_song_away_takes_its_copy(client, tiger):
    _walk_up(client, "Maria")
    (walkup,) = _music(client)["walkups"]

    assert client.delete(f"/api/show/music/walkups/{walkup['id']}").status_code == 200

    assert _music(client)["walkups"] == []
    assert _copies() == []
    again = client.delete(f"/api/show/music/walkups/{walkup['id']}")
    assert again.status_code == 404
    assert again.json()["detail"] == show_routes.NOT_A_WALKUP_DETAIL


def test_a_walk_up_song_is_not_removed_as_a_song_of_the_list_nor_the_other_way(client, tiger):
    track = _add(client).json()["track"]
    _walk_up(client, "Maria")
    (walkup,) = _music(client)["walkups"]

    assert client.delete(f"/api/show/music/{walkup['id']}").status_code == 404
    assert client.delete(f"/api/show/music/walkups/{track['id']}").status_code == 404
    closing = client.put("/api/show/music/closing", json={"track": walkup["id"]})

    assert closing.status_code == 404
    assert _titles(client) == [("Dreams", "ready")]
    assert _walk_ups(client) == [("Maria", "Eye of the Tiger", "ready")]


def test_a_walk_up_song_that_is_not_found_can_be_looked_for_again(client, youtube):
    _walk_up(client, "Maria")
    (walkup,) = _music(client)["walkups"]
    assert (walkup["status"], walkup["error"]) == ("failed", show_music.NOT_FOUND_DETAIL)

    youtube.uploads = [TIGER_UPLOAD]
    again = client.post(f"/api/show/music/{walkup['id']}/fetch")

    assert again.status_code == 200
    assert _walk_ups(client) == [("Maria", "Eye of the Tiger", "ready")]


def test_a_walk_up_song_can_have_another_recording(client, tiger):
    tiger.uploads = [
        TIGER_UPLOAD,
        {
            **TIGER_UPLOAD,
            "id": "tigerBBBBBB",
            "title": "Survivor - Eye of the Tiger",
            "duration": 244,
        },
    ]
    _walk_up(client, "Maria")
    (walkup,) = _music(client)["walkups"]

    assert client.post(f"/api/show/music/{walkup['id']}/another").status_code == 200

    assert _music(client)["walkups"][0]["url"] == "/api/show/music/audio/tigerBBBBBB"
    assert _copies() == ["tigerBBBBBB.m4a"]


def test_a_walk_up_song_needs_a_singer_a_title_and_a_songs_length(client, tiger):
    assert _walk_up(client, "   ").status_code == 422
    assert _walk_up(client, "").status_code == 422
    assert _walk_up(client, "Maria", {"title": " ", "artist": "x"}).status_code == 422
    long = _walk_up(client, "Maria", {**TIGER, "duration": 3 * 3600})

    assert long.status_code == 422
    assert long.json()["detail"] == show_routes.TOO_LONG_DETAIL
    assert _music(client)["walkups"] == []


def test_each_room_has_its_own_walk_up_songs(client, tiger):
    _walk_up(client, "Maria")
    _walk_up(client, "Maria", JOLENE, room="patio")

    assert _walk_ups(client) == [("Maria", "Eye of the Tiger", "ready")]
    assert _walk_ups(client, "patio") == [("Maria", "Jolene", "ready")]
    # A room with walk-up songs and no house music is kept
    assert _music(client, "patio")["tracks"] == []


def test_past_the_limit_the_walk_up_song_chosen_longest_ago_makes_way(client, tiger, monkeypatch):
    monkeypatch.setattr(show_music, "MAX_WALKUPS", 2)
    _walk_up(client, "Maria")
    _walk_up(client, "Sam", JOLENE)

    _walk_up(client, "Dana", DREAMS)

    assert _walk_ups(client) == [("Sam", "Jolene", "ready"), ("Dana", "Dreams", "ready")]
    assert _copies() == ["dreamsAAAAA.m4a", "joleneAAAAA.m4a"]


def test_a_server_that_keeps_no_copies_takes_no_walk_up_songs(client, tiger, monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_DOWNLOADS", "0")

    assert _walk_up(client, "Maria").status_code == 409
    assert _music(client)["walkups"] == []


def test_a_full_disk_keeps_the_walk_up_song_a_singer_had(client, tiger, monkeypatch):
    _walk_up(client, "Maria")

    def full(path, text, **kept):
        raise OSError(errno.ENOSPC, "No space left on device")

    with monkeypatch.context() as patch:
        patch.setattr(show_files, "write_text_atomically", full)
        res = _walk_up(client, "Maria", JOLENE)

    assert res.status_code == 507
    assert _walk_ups(client) == [("Maria", "Eye of the Tiger", "ready")]


def test_walk_up_songs_that_are_not_songs_are_left_out_when_the_file_is_read(client, tiger):
    _walk_up(client, "Maria")
    stored = json.loads(show_music.music_file().read_text())
    good = stored["rooms"]["main"]["walkups"][0]
    stored["rooms"]["main"]["walkups"] = [
        good,
        {**good, "id": "0a0a0a0a0a0a", "singer": "MARIA"},
        {**good, "id": "0b0b0b0b0b0b", "singer": ""},
        {**good, "id": "not hex", "singer": "Sam"},
        "nothing",
    ]
    show_music.music_file().write_text(json.dumps(stored))

    assert _walk_ups(client) == [("Maria", "Eye of the Tiger", "ready")]


def test_a_venue_chooses_walk_up_songs_and_a_guest_does_not(venue, tiger):
    assert _walk_up(venue, "Maria").status_code == 200
    (walkup,) = _music(venue)["walkups"]
    # The venue's own screen opens sign-up: on a server with a show passphrase the night is
    # the show sign-in's to save
    saved = venue.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    )
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]

    assert _walk_up(phone, "Guest").status_code in (401, 403)
    assert phone.delete(f"/api/show/music/walkups/{walkup['id']}").status_code in (401, 403)
    assert venue.delete(f"/api/show/music/walkups/{walkup['id']}").status_code == 200


# --- What yt-dlp and FFmpeg are asked for ---


class FakeYoutubeDL:
    """yt-dlp's downloader: records the options of every attempt and writes the sound it
    was asked for, unless the attempt's clients are listed in ``failing``."""

    attempts: ClassVar[list[dict]] = []
    failing: ClassVar[list[list[str] | None]] = []
    error: ClassVar[str] = "HTTP Error 403: Forbidden"

    def __init__(self, options):
        self.options = options
        FakeYoutubeDL.attempts.append(copy.deepcopy(options))

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def extract_info(self, url, download=False):
        clients = self.options.get("extractor_args", {}).get("youtube", {}).get("player_client")
        if clients in FakeYoutubeDL.failing:
            raise RuntimeError(FakeYoutubeDL.error)
        with open(self.options["outtmpl"].replace("%(ext)s", "webm"), "wb") as handle:
            handle.write(b"opus-bytes")
        return {"url": url}


@pytest.fixture
def ytdl(monkeypatch):
    FakeYoutubeDL.attempts = []
    FakeYoutubeDL.failing = []
    FakeYoutubeDL.error = "HTTP Error 403: Forbidden"
    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYoutubeDL)
    levelled: list[tuple[str, str]] = []

    def level(source, target):
        levelled.append((source.name, target.name))
        target.write_bytes(M4A_BYTES)

    monkeypatch.setattr(show_music, "level", level)
    return levelled


def test_the_sound_alone_is_asked_for_and_brought_to_one_loudness(ytdl):
    heard: list[float] = []

    finished = show_music.download_audio("dreamsAAAAA", heard.append)

    assert finished == show_music.audio_dir() / "dreamsAAAAA.fetch.m4a"
    assert finished.read_bytes() == M4A_BYTES
    (options,) = FakeYoutubeDL.attempts
    assert options["format"] == "ba[acodec^=mp4a]/ba/b"
    assert options["noplaylist"] is True
    # A live stream or an hours-long video is refused on its metadata, before it downloads
    assert options["match_filter"] is refuse_unsuitable
    assert ytdl == [("dreamsAAAAA.fetch.src.webm", "dreamsAAAAA.fetch.m4a")]
    assert heard[-1] == 92.0


@pytest.mark.parametrize(
    "error", ["Sign in to confirm you’re not a bot", "HTTP Error 429: Too Many Requests"]
)
def test_a_song_youtube_turned_the_server_away_for_is_not_tried_with_other_clients(ytdl, error):
    FakeYoutubeDL.failing = [None, *show_videos.CLIENT_PROFILES]
    FakeYoutubeDL.error = error

    with pytest.raises(RuntimeError, match="Could not download"):
        show_music.download_audio("dreamsAAAAA", lambda percent: None)

    assert len(FakeYoutubeDL.attempts) == 1
    assert youtube_pace.refused_lately() > 0


def test_a_house_music_download_takes_its_turn_among_the_downloads(ytdl, monkeypatch):
    turns = []
    monkeypatch.setattr(youtube_pace, "wait_turn", lambda: turns.append(1) or 0.0)
    FakeYoutubeDL.failing = [None]

    show_music.download_audio("dreamsAAAAA", lambda percent: None)

    assert turns == [1]


def test_the_song_downloaders_clients_are_tried_when_the_first_is_refused(ytdl):
    FakeYoutubeDL.failing = [None]

    show_music.download_audio("dreamsAAAAA", lambda percent: None)

    assert len(FakeYoutubeDL.attempts) == 2
    assert FakeYoutubeDL.attempts[1]["extractor_args"] == {
        "youtube": {"player_client": ["ios", "android", "mweb"]}
    }


def test_a_sound_no_client_can_download_fails_and_leaves_nothing(ytdl):
    FakeYoutubeDL.failing = [None, ["ios", "android", "mweb"], ["android"], ["web"]]

    with pytest.raises(RuntimeError, match="Could not download dreamsAAAAA"):
        show_music.download_audio("dreamsAAAAA", lambda percent: None)

    assert _copies() == []


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="FFmpeg is not installed")
def test_ffmpeg_writes_aac_a_browser_plays(tmp_path):
    source = tmp_path / "tone.wav"
    made = ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi"]
    subprocess.run([*made, "-i", "sine=frequency=440:duration=2", str(source)], check=True)
    target = tmp_path / "tone.m4a"

    show_music.level(source, target)

    shown = "stream=codec_name,sample_rate,channels"
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", shown, "-of", "csv=p=0", str(target)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert probe.stdout.strip() == "aac,44100,2"


def test_a_file_ffmpeg_cannot_read_fails_in_words(tmp_path):
    source = tmp_path / "not-sound.webm"
    source.write_bytes(b"nothing a decoder knows")

    with pytest.raises(RuntimeError, match=r"FFmpeg (failed on|could not be run on) not-sound"):
        show_music.level(source, tmp_path / "out.m4a")
