"""A venue's house music: the list of songs a room plays while nobody is singing, and the
copy the server keeps of each.

The host keeps the list (the studio's sign-in and the venue's show-only one both may), a
room each. A song is added as a catalog names it; the server finds the YouTube upload of
that recording, keeps its sound at one loudness, and says where each song's copy stands."""

import copy
import errno
import shutil
import subprocess
from typing import ClassVar

import pytest
import yt_dlp
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend import config, show_auth
from backend.main import app
from backend.project_store import SAVE_FAILED_DETAIL
from backend.routers import show as show_routes
from backend.services import show_music, song_search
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
        self.down = False
        self.searches: list[str] = []
        self.downloaded: list[str] = []

    def search(self, query, limit=5):
        self.searches.append(query)
        if self.down:
            raise RuntimeError("HTTP Error 429: Too Many Requests")
        words = query.lower().split()
        return [u for u in self.uploads if all(w in u["title"].lower() for w in words[-1:])]

    def download(self, video_id, on_progress):
        self.downloaded.append(video_id)
        if video_id in self.failing:
            raise RuntimeError("HTTP Error 403: Forbidden")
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

    monkeypatch.setattr(show_music, "write_text_atomically", full)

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
    assert _titles(client) == [("Dreams", "ready")]


def test_only_a_video_id_names_a_copy(client):
    assert client.get("/api/show/music/audio/..%2Fshow_music").status_code == 404
    assert client.get("/api/show/music/audio/nothere0000").status_code == 404
    assert show_auth.allows("GET", "/api/show/music/audio/a/b") is False


# --- What yt-dlp and FFmpeg are asked for ---


class FakeYoutubeDL:
    """yt-dlp's downloader: records the options of every attempt and writes the sound it
    was asked for, unless the attempt's clients are listed in ``failing``."""

    attempts: ClassVar[list[dict]] = []
    failing: ClassVar[list[list[str] | None]] = []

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
            raise RuntimeError("HTTP Error 403: Forbidden")
        with open(self.options["outtmpl"].replace("%(ext)s", "webm"), "wb") as handle:
            handle.write(b"opus-bytes")
        return {"url": url}


@pytest.fixture
def ytdl(monkeypatch):
    FakeYoutubeDL.attempts = []
    FakeYoutubeDL.failing = []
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
