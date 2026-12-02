"""Whose recording of a song a karaoke video follows (``show_search.follows`` and what a
search does with it).

"I Will Always Love You" is Whitney Houston's four and a half minutes or Dolly Parton's
three, and a search lists the karaoke videos of both mixed together. The music catalogs know
a song's recordings and how long each is; a video follows the one whose artist its title
names. The titles here are ones YouTube listed, the recordings ones the catalogs did.
"""

import threading

import pytest

import backend.main as main_mod
from backend.services import show_search
from backend.services.song_search import Song


def _song(artist: str, title: str, seconds: float, **more) -> Song:
    return Song(title=title, artist=artist, duration=seconds, **more)


WHITNEY = _song("Whitney Houston", "I Will Always Love You", 271.1)
DOLLY = _song("Dolly Parton", "I Will Always Love You", 177.4)
ALWAYS = [
    WHITNEY,
    DOLLY,
    _song("Kenny Rogers", "I Will Always Love You", 177.9),
    _song("Kristin Chenoweth & Dolly Parton", "I Will Always Love You", 202.1),
]
WINGS = _song("Paul McCartney & Wings", "Live and Let Die", 194.6)
GUNS = _song("Guns N' Roses", "Live and Let Die", 182.7)
LET_DIE = [WINGS, GUNS, _song("Wings", "Live and Let Die", 192.6)]
QUEEN = _song("Queen", "Bohemian Rhapsody", 354.0)


def _followed(title: str, songs: list[Song]) -> str | None:
    song = show_search.follows(title, songs)
    return song.artist if song else None


@pytest.mark.parametrize(
    ("title", "artist"),
    [
        ("Whitney Houston - I Will Always Love You (Karaoke Version)", "Whitney Houston"),
        ("I Will Always Love You - Whitney Houston | Smooth Jazz KARAOKE", "Whitney Houston"),
        (
            "I WILL ALWAYS LOVE YOU - Whitney Houston (LOWER KEY HQ KARAOKE VERSION)",
            "Whitney Houston",
        ),
        ("I Will Always Love You   In Style Of Whitney Houston   Karaoke", "Whitney Houston"),
        ("Whitney Houston I Will Always Love You Karaoke", "Whitney Houston"),
        ("Dolly Parton - I Will Always Love You (Karaoke Version)", "Dolly Parton"),
        ("I Will Always Love You - Dolly Parton | Karaoke Version | KaraFun", "Dolly Parton"),
        # More of whose acts are named, over the better known
        (
            "Kristin Chenoweth & Dolly Parton - I Will Always Love You (Karaoke)",
            "Kristin Chenoweth & Dolly Parton",
        ),
        # No artist a catalog lists, or another song
        ("I Will Always Love You - The Best Little Whorehouse in Texas | KaraFun", None),
        ("I'll always love you - Michael Johnson (Acoustic karaoke)", None),
        ('Girl Sings "I Will Always Love You" Karaoke at Supermarket AMAZING!', None),
    ],
)
def test_a_video_follows_the_recording_whose_artist_its_title_names(title, artist):
    assert _followed(title, ALWAYS) == artist


@pytest.mark.parametrize(
    ("title", "artist"),
    [
        # Any act of a credit names it, however the title writes the name
        ("Wings - Live And Let Die - Karaoke Version from Zoom Karaoke", "Paul McCartney & Wings"),
        ("McCartney, Paul - Live And Let Die (Karaoke & Lyrics)", "Paul McCartney & Wings"),
        (
            "PAUL McCARTNEY - LIVE AND LET DIE (INSTRUMENTAL KARAOKE VERSION)",
            "Paul McCartney & Wings",
        ),
        (
            "Paul McCartney & Wings – Live and Let Die 🎤 Karaoke ⚡Rock 70's",
            "Paul McCartney & Wings",
        ),
        ("Guns N' Roses - Live And Let Die (Karaoke)", "Guns N' Roses"),
        ("Guns 'N' Roses - Live And Let Die - Karaoke Version from Zoom Karaoke", "Guns N' Roses"),
        ("Guns n Roses - Live & Let Die | With Lyrics HD Vocal-Star Karaoke 4K", "Guns N' Roses"),
        ("Live & Let Die Karaoke - Original Key + Background Vocal Guns N Roses", "Guns N' Roses"),
        # The song is not named as the catalogs name it
        ("KARAOKE GUNS N ROSES - LIVIN' N LET DIE", None),
    ],
)
def test_an_artist_is_named_in_many_ways(title, artist):
    assert _followed(title, LET_DIE) == artist


def test_a_name_written_as_one_word_or_two_is_the_same_act():
    b52s = [_song("The B-52's", "Love Shack", 321.6)]

    for title in (
        "The B-52's - Love Shack (Karaoke Version)",
        "B52s - Love Shack [Karaoke]",
        "Love Shack - B52's (KARAOKE)",
        "B 52s - Love Shack (Karaoke)",
        'Love Shack (Duet) in the Style of "The B-52\'s" with lyrics (no lead vocal)',
    ):
        assert _followed(title, b52s) == "The B-52's", title
    assert _followed("Love Shack - Glee Karaoke Version", b52s) is None


def test_the_songs_own_name_names_no_artist():
    # "Dancing Queen" is not by Queen, nor "Wings" by Wings unless the title says so twice
    queen_too = [_song("Queen", "Dancing Queen", 200.0), _song("ABBA", "Dancing Queen", 231.8)]

    assert _followed("Dancing Queen - ABBA (HD Karaoke)", queen_too) == "ABBA"
    assert _followed("Dancing Queen (Karaoke Version)", queen_too) is None
    assert _followed("Queen - Dancing Queen (Karaoke Version)", queen_too) == "Queen"


def test_an_artist_a_title_features_names_the_recording_too():
    valerie = [
        _song("Mark Ronson", "Valerie (feat. Amy Winehouse) [Version Revisited]", 219.4),
        _song("The Zutons", "Valerie", 236.3),
    ]

    assert _followed("Amy Winehouse - Valerie (Acoustic Karaoke)", valerie) == "Mark Ronson"
    assert (
        _followed("Mark Ronson ft. Amy Winehouse - Valerie (Karaoke Version)", valerie)
        == "Mark Ronson"
    )
    assert _followed("The Zutons - Valerie (Karaoke)", valerie) == "The Zutons"


# --- What a search does with it -------------------------------------------------------------


def _video(video_id: str, title: str, seconds: int = 200) -> dict:
    return {
        "id": video_id.ljust(11, "x"),
        "title": title,
        "artist": "A Karaoke Channel",
        "channel": "A Karaoke Channel",
        "views": 10,
        "duration": seconds,
        "thumbnail": None,
    }


@pytest.fixture
def searches(monkeypatch):
    """A search with YouTube's videos and the catalogs' recordings put in by the test."""

    class Search:
        videos: list = []  # noqa: RUF012
        songs: list = []  # noqa: RUF012
        asked_catalogs: list = []  # noqa: RUF012

    search = Search()
    search.videos, search.songs, search.asked_catalogs = [], [], []
    monkeypatch.setattr(
        main_mod.downloader, "search_tracks_or_raise", lambda query, limit=5: search.videos
    )

    def catalog_search(words):
        from backend.services.song_search import SearchOutcome

        search.asked_catalogs.append(words)
        return SearchOutcome(results=list(search.songs), sources=("deezer",))

    monkeypatch.setattr(show_search.song_search, "search_songs", catalog_search)
    return search


def test_videos_of_two_recordings_are_listed_recording_by_recording(searches):
    searches.songs = ALWAYS
    searches.videos = [
        _video("w1", "Whitney Houston - I Will Always Love You (Karaoke Version)", 304),
        _video("d1", "Dolly Parton - I Will Always Love You (Karaoke Version)", 188),
        _video("x1", "I Will Always Love You - The Best Little Whorehouse in Texas | KaraFun", 193),
        _video("w2", "I Will Always Love You - Whitney Houston (Piano Karaoke Version)", 303),
        _video("d2", "I Will Always Love You - Dolly Parton | Karaoke Version | KaraFun", 184),
    ]

    found = show_search.find("i will always love you")

    # In the order each recording first appears, the ones that name none last
    assert [video["id"][:2] for video in found] == ["w1", "w2", "d1", "d2", "x1"]
    assert found[0]["recording"] == {
        "id": "whitney houston|i will always love you",
        "artist": "Whitney Houston",
        "title": "I Will Always Love You",
        "duration": 271,
        "label": "Whitney Houston",
    }
    assert [video["recording"] and video["recording"]["label"] for video in found] == [
        "Whitney Houston",
        "Whitney Houston",
        "Dolly Parton",
        "Dolly Parton",
        None,
    ]


def test_videos_of_one_recording_keep_their_order(searches):
    searches.songs = [QUEEN]
    searches.videos = [
        _video("q1", "Queen - Bohemian Rhapsody (Karaoke Version)", 375),
        _video("x1", "Bohemian Rhapsody Karaoke", 354),
        _video("q2", "Bohemian Rhapsody - Queen | Karaoke Version | KaraFun", 355),
    ]

    found = show_search.find("bohemian rhapsody")

    # Nothing to tell apart: the ones that name no artist stay where YouTube put them
    assert [video["id"][:2] for video in found] == ["q1", "x1", "q2"]
    assert [bool(video["recording"]) for video in found] == [True, False, True]


def test_a_video_much_shorter_than_the_record_says_so(searches):
    searches.songs = [QUEEN]
    searches.videos = [
        _video("q1", "Queen - Bohemian Rhapsody (Karaoke Version)", 375),
        _video("q2", "Queen - Bohemian Rhapsody (Live Aid) (Karaoke Version)", 149),
        _video("q3", "Queen - Bohemian Rhapsody (Piano Karaoke)", 300),
        _video("x1", "Bohemian Rhapsody Karaoke short", 60),
    ]

    notes = {video["id"][:2]: video["notes"] for video in show_search.find("bohemian rhapsody")}

    assert notes == {
        "q1": [],
        "q2": ["Live", "Shorter than the record"],
        # A little shorter is another arrangement, not half a song
        "q3": ["Piano"],
        # No record to be shorter than
        "x1": [],
    }


def test_different_songs_are_headed_by_their_names_too(searches):
    searches.songs = [
        _song("Niall Horan", "Slow Hands", 187.7),
        _song("Conway Twitty", "Slow Hand", 175.5),
        _song("The Pointer Sisters", "Slow Hand", 232.0),
    ]
    searches.videos = [
        _video("n1", "Niall Horan - Slow Hands (Karaoke Version)"),
        _video("c1", "Slow Hand - Conway Twitty | Karaoke Version | KaraFun"),
        _video("p1", "Pointer Sisters - Slow Hand (Karaoke Version)"),
    ]

    labels = [video["recording"]["label"] for video in show_search.find("slow hands")]

    assert labels == [
        "Slow Hands · Niall Horan",
        "Slow Hand · Conway Twitty",
        "Slow Hand · The Pointer Sisters",
    ]


def test_within_a_recording_the_videos_that_are_not_karaoke_stay_last(searches):
    searches.songs = ALWAYS
    searches.videos = [
        _video("w0", "Whitney Houston - I Will Always Love You (Official 4K Video)"),
        _video("d1", "Dolly Parton - I Will Always Love You (Karaoke Version)"),
        _video("w1", "Whitney Houston - I Will Always Love You (Karaoke Version)"),
    ]

    found = show_search.find("i will always love you")

    assert [(video["id"][:2], video["karaoke"]) for video in found] == [
        ("d1", True),
        ("w1", True),
        ("w0", False),
    ]


def test_the_catalogs_are_asked_for_the_song_not_for_karaoke(searches):
    searches.videos = [_video("q1", "Queen - Bohemian Rhapsody (Karaoke Version)")]

    show_search.find("bohemian rhapsody Karaoke")

    assert searches.asked_catalogs == ["bohemian rhapsody"]


def test_versions_and_sound_alike_acts_are_no_records(searches):
    searches.songs = [
        _song("Queen", "Bohemian Rhapsody (Live Aid)", 148.0, versions=("live",)),
        _song("Queen Tribute Karaoke Band", "Bohemian Rhapsody", 350.0, album="Karaoke Hits"),
        _song("Queen", "Bohemian Rhapsody", None),
        QUEEN,
    ]
    searches.videos = [_video("q1", "Queen - Bohemian Rhapsody (Karaoke Version)", 300)]

    [video] = show_search.find("bohemian rhapsody")

    # The record as released, not the live take a third of its length
    assert video["recording"]["duration"] == 354
    assert video["notes"] == []


def test_a_search_goes_without_catalogs_that_fail(searches, monkeypatch):
    searches.videos = [_video("q1", "Queen - Bohemian Rhapsody (Karaoke Version)")]

    def refused(words):
        raise RuntimeError("the catalogs are away")

    monkeypatch.setattr(show_search.song_search, "search_songs", refused)

    [video] = show_search.find("bohemian rhapsody")

    assert video["recording"] is None


def test_slow_catalogs_do_not_hold_a_search(searches, monkeypatch):
    searches.videos = [_video("q1", "Queen - Bohemian Rhapsody (Karaoke Version)")]
    waiting = threading.Event()

    def slow(words):
        waiting.wait(timeout=30)
        raise RuntimeError("too late to matter")

    monkeypatch.setattr(show_search.song_search, "search_songs", slow)
    monkeypatch.setattr(show_search, "RECORDINGS_WAIT_SEC", 0.2)
    try:
        [video] = show_search.find("bohemian rhapsody")
    finally:
        waiting.set()

    assert video["recording"] is None


def test_a_search_that_finds_no_videos_does_not_wait_for_the_catalogs(searches, monkeypatch):
    waiting = threading.Event()
    monkeypatch.setattr(
        show_search.song_search, "search_songs", lambda words: waiting.wait(timeout=30)
    )
    try:
        assert show_search.find("zzzz") == []
    finally:
        waiting.set()


def test_with_no_catalog_configured_videos_are_only_listed(client, monkeypatch):
    monkeypatch.setenv("SONG_SEARCH_SOURCES", "none")
    monkeypatch.setattr(
        main_mod.downloader,
        "search_tracks_or_raise",
        lambda query, limit=5: [_video("q1", "Queen - Bohemian Rhapsody (Karaoke Version)")],
    )

    res = client.post("/api/show/videos/search", json={"query": "bohemian rhapsody"})

    assert res.status_code == 200, res.text
    assert res.json()["results"][0]["recording"] is None
