"""Karaoke roulette (``services/show_roulette``, ``POST /api/show/roulette``): a singer lets
the wheel pick, and the song it draws is one the room knows or one of the library's, sung to
a video a host would have picked, and told to nobody until the wheel is spun."""

import random

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend.demo_song import DEMO_ID
from backend.main import app
from backend.services import show_blocklist, show_roulette, show_video_memory

DANCING_QUEEN = {"title": "Dancing Queen", "artist": "ABBA", "duet": False}
JOLENE = {"title": "Jolene", "artist": "Dolly Parton", "duet": False}
ISLANDS = {"title": "Islands in the Stream", "artist": "Dolly Parton", "duet": True}

SING_KING = {
    "id": "WHayJZ3eMcE",
    "title": "ABBA - Dancing Queen (Karaoke Version)",
    "channel": "Sing King",
    "views": 49606419,
    "duration": 256,
    "thumbnail": "https://i.ytimg.com/vi/WHayJZ3eMcE/hq720.jpg",
}
KARAFUN = {
    "id": "xFrGuyw1V8s",
    "title": "Dancing Queen - ABBA | Karaoke Version | KaraFun",
    "channel": "KaraFun Karaoke",
    "views": 900,
    "duration": 231,
    "thumbnail": None,
}
LYRICS = {
    "id": "3qiMJt-JBb4",
    "title": "ABBA - Dancing Queen (Lyrics)",
    "channel": "7clouds",
    "views": 1200,
    "duration": 230,
    "thumbnail": None,
}
PIANO = {
    "id": "0ZYQLq6F7K4",
    "title": "Dancing Queen - ABBA (Slow Piano Karaoke)",
    "channel": "Sing2Piano",
    "views": None,
    "duration": 151,
    "thumbnail": None,
}
LOWER = {
    "id": "aaaaaaaaaa1",
    "title": "ABBA - Dancing Queen (Karaoke Version) Lower Key",
    "channel": "Sing King",
    "views": 5,
    "duration": 256,
    "thumbnail": None,
}
ANOTHER_SONG = {
    "id": "bbbbbbbbbb2",
    "title": "ABBA - Mamma Mia (Karaoke Version)",
    "channel": "Sing King",
    "views": 5,
    "duration": 212,
    "thumbnail": None,
}


class Wheel(random.Random):
    """A wheel whose coin lands where a test says: under a half it looks in the list of
    songs everybody knows first, otherwise in the library. It leaves both lists in their
    order and passes the first songs it holds."""

    def __init__(self, coin: float):
        super().__init__()
        self.coin = coin

    def random(self) -> float:
        return self.coin

    def shuffle(self, x) -> None:
        pass

    def sample(self, population, k, **_):
        return list(population)[:k]


KNOWN_FIRST, LIBRARY_FIRST = 0.1, 0.9


@pytest.fixture
def standards(monkeypatch):
    """The studio's list, cut down to three songs: two for one singer and a duet."""
    songs = (DANCING_QUEEN, JOLENE, ISLANDS)
    monkeypatch.setattr(show_roulette.song_picks, "standards", lambda: songs)
    return songs


@pytest.fixture(autouse=True)
def youtube(monkeypatch):
    """Stands in for the YouTube search in every test here, so no draw asks YouTube: answers
    the videos a test put in ``videos`` whose title has the first word that was searched
    for (none, to begin with), or raises what is in ``error``."""

    class Search:
        def __init__(self):
            self.videos: list[dict] = []
            self.error: Exception | None = None
            self.asked: list[str] = []

        def __call__(self, query, limit=5):
            self.asked.append(query)
            if self.error:
                raise self.error
            word = query.split()[0].casefold()
            return [video for video in self.videos if word in video["title"].casefold()]

    search = Search()
    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", search)
    return search


@pytest.fixture
def library():
    main_mod.projects["song1"] = {
        "id": "song1",
        "status": "ready",
        "title": "Neon Skyline",
        "artist": "The Midnight Static",
        "duration": 62.0,
        "thumbnail_url": "/static/downloads/song1.jpg",
    }
    main_mod.projects["song2"] = {"id": "song2", "status": "separating", "title": "Not yet"}
    main_mod.projects[DEMO_ID] = {"id": DEMO_ID, "status": "ready", "title": "The demo song"}
    return "song1"


def _listed(video: dict, **said) -> dict:
    """A video as ``show_search.find`` lists it."""
    return {
        "id": video["id"],
        "title": video["title"],
        "artist": video["channel"],
        "duration": video["duration"],
        "thumbnail": video["thumbnail"],
        "karaoke": True,
        "notes": [],
        "stage": "embed",
        "recording": None,
        "here": None,
        **said,
    }


# --- The video a drawn song is sung to ------------------------------------------------------


def test_the_video_is_a_karaoke_video_of_the_song_as_recorded():
    videos = [
        _listed(LYRICS, karaoke=False),
        _listed(PIANO, notes=["Piano", "Slow"]),
        _listed(LOWER, notes=["Lower key"]),
        _listed(ANOTHER_SONG),
        _listed(SING_KING, notes=["Original key", "Backing vocals"]),
        _listed(KARAFUN),
    ]

    assert show_roulette.pick_video(videos, DANCING_QUEEN)["id"] == SING_KING["id"]


@pytest.mark.parametrize(
    "said",
    [
        {"stage": "never"},
        {"here": {"plays": 3, "last_played": None, "mark": "dislike"}},
        {"notes": ["One part of a duet"]},
        {"notes": ["Shorter than the record"]},
        {"recording": {"id": "x", "artist": "A*Teens", "title": "Dancing Queen", "duration": 230}},
    ],
)
def test_a_video_a_host_would_pass_over_is_not_picked(said):
    assert show_roulette.pick_video([_listed(SING_KING, **said)], DANCING_QUEEN) is None


def test_a_video_already_in_the_queue_is_not_picked_again():
    videos = [_listed(SING_KING), _listed(KARAFUN)]
    exclude = frozenset({show_roulette.video_key(SING_KING["id"])})

    assert show_roulette.pick_video(videos, DANCING_QUEEN, exclude)["id"] == KARAFUN["id"]


def test_a_video_that_plays_at_once_comes_before_one_a_copy_is_fetched_of():
    videos = [_listed(SING_KING, stage="copy"), _listed(KARAFUN, stage="copied")]

    assert show_roulette.pick_video(videos, DANCING_QUEEN)["id"] == KARAFUN["id"]


def test_a_video_known_to_follow_the_artists_recording_comes_first():
    abba = {"id": "abba|dancing queen", "artist": "ABBA", "title": "Dancing Queen", "duration": 231}
    videos = [_listed(SING_KING), _listed(KARAFUN, recording=abba)]

    assert show_roulette.pick_video(videos, DANCING_QUEEN)["id"] == KARAFUN["id"]


def test_a_video_youtube_said_nothing_of_is_still_picked():
    assert show_roulette.pick_video([_listed(SING_KING, stage=None)], DANCING_QUEEN)


# --- The draw -------------------------------------------------------------------------------


def test_a_song_everybody_knows_is_drawn_with_its_karaoke_video(standards, youtube):
    youtube.videos = [LYRICS, PIANO, SING_KING]

    drawn = show_roulette.draw(rng=Wheel(KNOWN_FIRST))

    assert drawn["song"] == {"title": "Dancing Queen", "artist": "ABBA"}
    assert drawn["key"] == "standard:dancing queen|abba"
    assert drawn["source"] == {
        "kind": "youtube",
        "videoId": SING_KING["id"],
        "title": SING_KING["title"],
        "artist": "Sing King",
        "duration": 256,
        "thumbnail": SING_KING["thumbnail"],
    }


def test_a_duet_is_never_drawn_for_one_singer(standards, youtube):
    youtube.videos = [{**SING_KING, "title": "Islands in the Stream (Karaoke Version)"}]

    with pytest.raises(show_roulette.SearchAway):
        show_roulette.draw(rng=Wheel(KNOWN_FIRST))

    assert not any("Islands" in asked for asked in youtube.asked)
    assert all(not song["duet"] for song in show_roulette.song_picks.standards()[:2])


def test_the_real_list_has_songs_for_one_singer():
    songs = show_roulette._standard_songs()

    assert len(songs) > 100
    assert len({song["key"] for song in songs}) == len(songs)


def test_a_library_song_is_drawn_as_the_host_screen_queues_one(standards, youtube, library):
    drawn = show_roulette.draw(rng=Wheel(LIBRARY_FIRST))

    assert drawn["key"] == "library:song1"
    assert drawn["song"] == {"title": "Neon Skyline", "artist": "The Midnight Static"}
    assert drawn["source"] == {
        "kind": "library",
        "projectId": "song1",
        "title": "Neon Skyline",
        "artist": "The Midnight Static",
        "duration": 62.0,
        "thumbnail": "/static/downloads/song1.jpg",
    }
    # The library was not asked about on YouTube
    assert youtube.asked == []


def test_only_finished_songs_are_drawn_and_never_the_demo_song(standards, youtube, library):
    keys = {show_roulette.draw(rng=Wheel(LIBRARY_FIRST))["key"] for _ in range(10)}

    assert keys == {"library:song1"}


def test_the_coin_decides_which_list_the_wheel_looks_in(standards, youtube, library):
    youtube.videos = [SING_KING]

    assert show_roulette.draw(rng=Wheel(KNOWN_FIRST))["key"].startswith("standard:")
    assert show_roulette.draw(rng=Wheel(LIBRARY_FIRST))["key"].startswith("library:")


def test_with_no_library_the_wheel_holds_the_songs_everybody_knows(standards, youtube):
    youtube.videos = [SING_KING]

    assert show_roulette.draw(rng=Wheel(LIBRARY_FIRST))["key"] == "standard:dancing queen|abba"


def test_a_search_that_fails_falls_back_on_the_library(standards, youtube, library):
    youtube.error = RuntimeError("YouTube did not answer")

    drawn = show_roulette.draw(rng=Wheel(KNOWN_FIRST))

    assert drawn["key"] == "library:song1"
    # One failed search is enough: the next would fail too
    assert len(youtube.asked) == 1


def test_a_search_that_fails_with_no_library_says_so(standards, youtube):
    youtube.error = RuntimeError("YouTube did not answer")

    with pytest.raises(show_roulette.SearchAway):
        show_roulette.draw(rng=Wheel(KNOWN_FIRST))


def test_a_song_in_the_queue_already_is_not_drawn(standards, youtube, library):
    youtube.videos = [SING_KING, {**SING_KING, "id": "ccccccccccc", "title": "Jolene (Karaoke)"}]
    queue = {"library:song1", "standard:dancing queen|abba"}

    drawn = show_roulette.draw(exclude=queue, rng=Wheel(LIBRARY_FIRST))

    assert drawn["key"] == "standard:jolene|dolly parton"


def test_with_every_song_in_the_queue_nothing_is_drawn(standards, youtube, library):
    queue = {"library:song1", "standard:dancing queen|abba", "standard:jolene|dolly parton"}

    with pytest.raises(show_roulette.NothingToDraw):
        show_roulette.draw(exclude=queue, rng=Wheel(KNOWN_FIRST))


def test_what_the_venue_does_not_take_is_never_drawn_or_passed(standards, youtube, library):
    show_blocklist.add("artist", "ABBA")
    show_blocklist.add("song", "Neon Skyline")
    youtube.videos = [SING_KING, {**SING_KING, "id": "ccccccccccc", "title": "Jolene (Karaoke)"}]

    drawn = [show_roulette.draw(rng=Wheel(coin)) for coin in (KNOWN_FIRST, LIBRARY_FIRST)]

    assert {draw["key"] for draw in drawn} == {"standard:jolene|dolly parton"}
    assert all(draw["reel"] == [] for draw in drawn)


def test_another_rooms_list_does_not_hold_for_this_room(standards, youtube, library):
    show_blocklist.add("song", "Neon Skyline", "patio")

    assert show_roulette.draw(rng=Wheel(LIBRARY_FIRST))["key"] == "library:song1"
    with pytest.raises(show_roulette.SearchAway):
        show_roulette.draw("patio", rng=Wheel(LIBRARY_FIRST))


def test_a_song_of_the_list_that_the_library_has_is_sung_from_the_library(standards, youtube):
    main_mod.projects["dq"] = {
        "id": "dq",
        "status": "ready",
        "title": "Dancing Queen",
        "artist": "ABBA",
    }
    youtube.videos = [SING_KING]

    with pytest.raises(show_roulette.SearchAway):
        # Only Jolene is left on the list, and YouTube lists no video of it here
        show_roulette.draw(exclude={"library:dq"}, rng=Wheel(KNOWN_FIRST))
    assert show_roulette.draw(rng=Wheel(LIBRARY_FIRST))["key"] == "library:dq"


def test_a_video_a_host_disliked_here_is_passed_over(standards, youtube):
    youtube.videos = [SING_KING, KARAFUN]
    show_video_memory.mark(SING_KING["id"], "dislike", SING_KING["title"], "Sing King")

    drawn = show_roulette.draw(exclude={"standard:jolene|dolly parton"}, rng=Wheel(KNOWN_FIRST))

    assert drawn["source"]["videoId"] == KARAFUN["id"]


def test_the_reel_is_other_songs_the_wheel_holds(youtube, library):
    drawn = show_roulette.draw(rng=Wheel(LIBRARY_FIRST))

    assert len(drawn["reel"]) == show_roulette.REEL_SONGS
    assert drawn["song"] not in drawn["reel"]
    assert all(set(song) == {"title", "artist"} and song["title"] for song in drawn["reel"])
    listed = {song["title"] for song in show_roulette.song_picks.standards() if not song["duet"]}
    assert {song["title"] for song in drawn["reel"]} <= listed


def test_the_wheel_stops_looking_after_a_few_songs(monkeypatch, youtube):
    many = tuple({"title": f"Song {n}", "artist": "Nobody", "duet": False} for n in range(20))
    monkeypatch.setattr(show_roulette.song_picks, "standards", lambda: many)

    with pytest.raises(show_roulette.SearchAway):
        show_roulette.draw(rng=Wheel(KNOWN_FIRST))

    assert len(youtube.asked) == show_roulette.STANDARD_TRIES


# --- What the wheel holds -------------------------------------------------------------------


def test_the_wheels_are_the_three_both_sides_know():
    from typing import get_args

    from backend.schemas import SHOW_WHEEL_DEFAULT, ShowWheel
    from backend.services import show_night
    from backend.shared_assets import load

    wheels = load("show_roulette")["wheels"]

    assert wheels == ["videos", "library", "both"]
    assert list(get_args(ShowWheel)) == wheels
    named = {show_roulette.VIDEOS, show_roulette.LIBRARY, show_roulette.BOTH}
    assert named == show_night.WHEELS
    # A night starts with karaoke videos alone, and so does a draw that does not say
    assert show_night.DEFAULT_WHEEL == SHOW_WHEEL_DEFAULT == show_roulette.VIDEOS


def test_a_wheel_of_the_library_alone_never_asks_youtube(standards, youtube, library):
    youtube.videos = [SING_KING]

    # The coin would have looked in the list of songs everybody knows
    drawn = show_roulette.draw(rng=Wheel(KNOWN_FIRST), wheel="library")

    assert drawn["key"] == "library:song1"
    assert youtube.asked == []
    # The wheel passes only what it holds: the library has no other song
    assert drawn["reel"] == []


def test_a_wheel_of_the_library_alone_with_no_song_left_has_nothing_to_draw(
    standards, youtube, library
):
    youtube.videos = [SING_KING]

    with pytest.raises(show_roulette.NothingToDraw):
        show_roulette.draw(exclude={"library:song1"}, rng=Wheel(KNOWN_FIRST), wheel="library")
    assert youtube.asked == []


def test_a_wheel_of_videos_alone_never_draws_from_the_library(standards, youtube, library):
    youtube.videos = [SING_KING]

    # The coin would have looked in the library
    drawn = show_roulette.draw(rng=Wheel(LIBRARY_FIRST), wheel="videos")

    assert drawn["key"] == "standard:dancing queen|abba"
    assert drawn["source"]["kind"] == "youtube"
    assert {"title": "Neon Skyline", "artist": "The Midnight Static"} not in drawn["reel"]


def test_a_wheel_of_videos_alone_does_not_settle_for_the_library(standards, youtube, library):
    youtube.error = RuntimeError("YouTube did not answer")

    with pytest.raises(show_roulette.SearchAway):
        show_roulette.draw(rng=Wheel(KNOWN_FIRST), wheel="videos")


def test_a_wheel_of_videos_alone_sings_a_song_the_library_has_to_a_video(standards, youtube):
    main_mod.projects["dq"] = {
        "id": "dq",
        "status": "ready",
        "title": "Dancing Queen",
        "artist": "ABBA",
    }
    youtube.videos = [SING_KING]

    drawn = show_roulette.draw(rng=Wheel(KNOWN_FIRST), wheel="videos")

    assert drawn["key"] == "standard:dancing queen|abba"
    assert drawn["source"]["videoId"] == SING_KING["id"]


def test_the_do_not_play_list_holds_for_every_wheel(standards, youtube, library):
    youtube.videos = [SING_KING]
    show_blocklist.add("song", "Neon Skyline")
    show_blocklist.add("artist", "ABBA")

    with pytest.raises(show_roulette.NothingToDraw):
        show_roulette.draw(rng=Wheel(LIBRARY_FIRST), wheel="library")
    with pytest.raises(show_roulette.SearchAway):
        # Jolene is all the wheel holds, and YouTube lists no video of it here
        show_roulette.draw(rng=Wheel(KNOWN_FIRST), wheel="videos")
    assert all("Dancing" not in asked for asked in youtube.asked)


def test_a_wheel_that_is_not_one_holds_both(standards, youtube, library):
    youtube.videos = [SING_KING]

    assert show_roulette.draw(rng=Wheel(KNOWN_FIRST), wheel="vinyl")["key"].startswith("standard:")
    assert show_roulette.draw(rng=Wheel(LIBRARY_FIRST), wheel="vinyl")["key"].startswith("library:")


# --- The route ------------------------------------------------------------------------------


def test_the_host_screen_draws_a_song(client, standards, youtube, library):
    res = client.post(
        "/api/show/roulette",
        json={"exclude": ["standard:jolene|dolly parton"], "wheel": "both"},
    )

    assert res.status_code == 200, res.text
    drawn = res.json()
    assert set(drawn) == {"key", "song", "source", "reel"}
    assert drawn["key"] in ("library:song1", "standard:dancing queen|abba")
    assert drawn["source"]["kind"] in ("library", "youtube")


def test_a_draw_changes_nothing_on_the_server(client, standards, youtube, library):
    queue = [{"id": "a", "singer": "Ana", "status": "waiting", "source": VIDEO}]
    client.put("/api/show/night", json={"host": "bar", "rev": 0, "title": "Friday", "queue": queue})
    before = client.get("/api/show/night?host=bar").json()

    client.post("/api/show/roulette", json={})

    assert client.get("/api/show/night?host=bar").json() == before


def test_a_draw_with_nothing_left_says_so(client, standards, youtube):
    queue = ["standard:dancing queen|abba", "standard:jolene|dolly parton"]

    res = client.post("/api/show/roulette", json={"exclude": queue})

    assert res.status_code == 409
    assert "no song left" in res.json()["detail"]


def test_the_host_screen_says_what_the_wheel_holds(client, standards, youtube, library):
    youtube.videos = [SING_KING]

    for _ in range(6):
        from_library = client.post("/api/show/roulette", json={"wheel": "library"})
        from_videos = client.post("/api/show/roulette", json={"wheel": "videos"})
        # Karaoke videos alone, where the host screen does not say
        unsaid = client.post("/api/show/roulette", json={})

        assert from_library.json()["source"]["kind"] == "library"
        assert from_videos.json()["source"]["kind"] == "youtube"
        assert unsaid.json()["source"]["kind"] == "youtube"
    kinds = {
        client.post("/api/show/roulette", json={"wheel": "both"}).json()["source"]["kind"]
        for _ in range(40)
    }
    assert kinds == {"library", "youtube"}


def test_a_wheel_of_the_library_alone_with_no_library_says_so(client, standards, youtube):
    youtube.videos = [SING_KING]

    res = client.post("/api/show/roulette", json={"wheel": "library"})

    assert res.status_code == 409
    assert "holds the library alone" in res.json()["detail"]
    assert youtube.asked == []


def test_a_draw_from_a_wheel_that_is_not_one_is_refused(client, standards, youtube, library):
    assert client.post("/api/show/roulette", json={"wheel": "vinyl"}).status_code == 422


def test_the_night_keeps_what_the_wheel_holds(client):
    night = {"host": "bar", "rev": 0, "title": "Friday", "queue": []}

    # Karaoke videos alone, until a host says otherwise
    assert client.get("/api/show/night?host=bar").json()["wheel"] == "videos"
    saved = client.put("/api/show/night", json={**night, "wheel": "library"}).json()
    assert saved["wheel"] == "library"
    # A host screen from before the setting leaves it out, and it stays
    kept = client.put("/api/show/night", json={**night, "rev": saved["rev"]}).json()
    assert kept["wheel"] == "library"
    assert client.get("/api/show/remote").json()["wheel"] == "library"
    # Something that is no wheel never stops the night being saved
    odd = client.put("/api/show/night", json={**night, "rev": kept["rev"], "wheel": "vinyl"})
    assert odd.status_code == 200, odd.text
    assert odd.json()["wheel"] == "videos"


def test_a_new_night_keeps_what_the_wheel_holds(client):
    night = {"host": "bar", "rev": 0, "title": "Friday", "queue": [], "wheel": "both"}
    saved = client.put("/api/show/night", json=night).json()

    again = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": saved["rev"], "title": "Saturday", "new_night": True},
    ).json()

    assert again["wheel"] == "both"


def test_a_draw_that_found_no_video_says_to_try_again(client, standards, youtube):
    youtube.error = RuntimeError("YouTube did not answer")

    res = client.post("/api/show/roulette", json={})

    assert res.status_code == 502
    assert "Try again" in res.json()["detail"]


def test_a_draw_names_its_room(client, standards, youtube, library):
    show_blocklist.add("song", "Neon Skyline", "patio")

    patio = {"room": "patio", "wheel": "both"}
    assert client.post("/api/show/roulette", json=patio).status_code == 502
    assert client.post("/api/show/roulette", json={"wheel": "both"}).status_code == 200
    assert client.post("/api/show/roulette", json={"room": "Not A Room"}).status_code == 422


def test_the_draw_needs_a_sign_in(unauth_client):
    assert unauth_client.post("/api/show/roulette", json={}).status_code == 401


def test_a_guest_cannot_draw(client, library):
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    )
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]

    assert phone.post("/api/show/roulette", json={}).status_code == 401


# --- The night keeps the secret -------------------------------------------------------------

VIDEO = {"kind": "youtube", "videoId": "WHayJZ3eMcE", "title": SING_KING["title"], "artist": "SK"}
ROULETTE = {
    "shown": False,
    "key": "standard:dancing queen|abba",
    "song": {"title": "Dancing Queen", "artist": "ABBA"},
    "reel": [{"title": "Jolene", "artist": "Dolly Parton"}],
}


def _save(client, queue, rev=0):
    body = {"host": "bar", "rev": rev, "title": "Friday", "queue": queue, "signup": {"open": True}}
    saved = client.put("/api/show/night", json=body)
    assert saved.status_code == 200, saved.text
    return saved.json()


def _phone(code: str) -> TestClient:
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = code
    return phone


def test_the_night_keeps_what_the_wheel_drew(client):
    queue = [
        {"id": "a", "singer": "Ana", "status": "waiting", "source": VIDEO, "roulette": ROULETTE}
    ]

    _save(client, queue)

    kept = client.get("/api/show/night?host=bar").json()["queue"]
    assert kept[0]["roulette"] == ROULETTE
    assert kept[0]["source"]["videoId"] == "WHayJZ3eMcE"


def test_an_entry_without_a_roulette_is_stored_without_one(client):
    _save(client, [{"id": "a", "singer": "Ana", "status": "waiting", "source": VIDEO}])

    assert "roulette" not in client.get("/api/show/night?host=bar").json()["queue"][0]


@pytest.mark.parametrize("broken", ["yes", {"shown": False}, {"song": {"title": ""}}, [1]])
def test_a_roulette_that_is_not_one_does_not_stop_the_night_being_saved(client, broken):
    queue = [{"id": "a", "singer": "Ana", "status": "waiting", "source": VIDEO, "roulette": broken}]

    _save(client, queue)

    kept = client.get("/api/show/night?host=bar").json()["queue"]
    assert [entry["singer"] for entry in kept] == ["Ana"]
    assert "roulette" not in kept[0]


def test_a_phone_is_not_told_a_song_the_wheel_has_not_shown(client):
    queue = [
        {"id": "a", "singer": "Ana", "status": "waiting", "source": VIDEO, "roulette": ROULETTE},
        {"id": "b", "singer": "Bo", "status": "waiting", "source": {**VIDEO, "title": "Jolene"}},
    ]
    code = _save(client, queue)["signup"]["code"]

    line = _phone(code).get("/api/show/line?device=phone-0001").json()

    assert line["waiting"] == [
        {"singer": "Ana", "title": "Karaoke roulette", "yours": False},
        {"singer": "Bo", "title": "Jolene", "yours": False},
    ]
    assert "Dancing Queen" not in str(line)


def test_once_the_wheel_is_spun_a_phone_is_told_the_song_by_its_name(client):
    shown = {**ROULETTE, "shown": True}
    queue = [
        {"id": "a", "singer": "Ana", "status": "playing", "source": VIDEO, "roulette": shown},
        {"id": "b", "singer": "Bo", "status": "waiting", "source": VIDEO, "roulette": shown},
    ]
    code = _save(client, queue)["signup"]["code"]

    line = _phone(code).get("/api/show/line?device=phone-0001").json()

    # The song's name, not the title of the video it is sung to
    assert line["now"] == {"singer": "Ana", "title": "Dancing Queen"}
    assert line["waiting"] == [{"singer": "Bo", "title": "Dancing Queen", "yours": False}]
