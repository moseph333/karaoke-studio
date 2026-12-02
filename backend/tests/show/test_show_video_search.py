"""A show's search for karaoke videos (``show_search.find``, ``POST /api/show/videos/search``):
what the host screen's Add a singer lists, so a host can tell the uploads of one song apart
before one is queued."""

import pytest

import backend.main as main_mod
from backend.services import show_search

SING_KING = {
    "id": "WHayJZ3eMcE",
    "title": "ABBA - Dancing Queen (Karaoke Version)",
    "artist": "Sing King",
    "channel": "Sing King",
    "views": 49606419,
    "duration": 256,
    "url": "https://www.youtube.com/watch?v=WHayJZ3eMcE",
    "thumbnail": "https://i.ytimg.com/vi/WHayJZ3eMcE/hq720.jpg",
}
LYRICS = {
    "id": "3qiMJt-JBb4",
    "title": "ABBA - Dancing Queen (Lyrics)",
    "artist": "7clouds",
    "channel": "7clouds",
    "views": 1200,
    "duration": 230,
    "thumbnail": "https://i.ytimg.com/vi/3qiMJt-JBb4/hq720.jpg",
}
PIANO = {
    "id": "0ZYQLq6F7K4",
    "title": "Dancing Queen - ABBA (Slow Piano Karaoke)",
    "artist": "Sing2Piano",
    "channel": "Sing2Piano",
    "views": None,
    "duration": 151,
    "thumbnail": None,
}


@pytest.fixture
def youtube(monkeypatch):
    """Stands in for the YouTube search: answers what a test put in ``answers`` (one list
    per search, the last one again after that) and keeps what was asked."""

    class Search:
        def __init__(self):
            self.answers: list = [[]]
            self.asked: list[tuple[str, int]] = []

        def __call__(self, query, limit=5):
            self.asked.append((query, limit))
            answer = self.answers[min(len(self.asked), len(self.answers)) - 1]
            if isinstance(answer, Exception):
                raise answer
            return answer

    search = Search()
    monkeypatch.setattr(main_mod.downloader, "search_tracks_or_raise", search)
    return search


def test_a_search_lists_what_tells_the_videos_apart(youtube):
    youtube.answers = [[SING_KING, PIANO]]

    found = show_search.find("dancing queen")

    assert youtube.asked == [("dancing queen karaoke", show_search.FIRST_RESULTS)]
    assert found == [
        {
            "id": "WHayJZ3eMcE",
            "title": "ABBA - Dancing Queen (Karaoke Version)",
            "artist": "Sing King",
            "duration": 256,
            "thumbnail": "https://i.ytimg.com/vi/WHayJZ3eMcE/hq720.jpg",
            "views": 49606419,
            "karaoke": True,
            "notes": [],
        },
        {
            "id": "0ZYQLq6F7K4",
            "title": "Dancing Queen - ABBA (Slow Piano Karaoke)",
            "artist": "Sing2Piano",
            "duration": 151,
            "thumbnail": None,
            "views": None,
            "karaoke": True,
            "notes": ["Piano", "Slow"],
        },
    ]


def test_karaoke_is_not_added_to_words_that_say_it(youtube):
    show_search.find("Karaoke dancing queen")

    assert youtube.asked[0][0] == "Karaoke dancing queen"


def test_videos_that_are_not_karaoke_come_last_and_say_so(youtube):
    youtube.answers = [[LYRICS, SING_KING, PIANO]]

    found = show_search.find("dancing queen")

    assert [(video["id"], video["karaoke"]) for video in found] == [
        ("WHayJZ3eMcE", True),
        ("0ZYQLq6F7K4", True),
        ("3qiMJt-JBb4", False),
    ]


def test_more_asks_youtube_for_twice_as_many(youtube):
    show_search.find("dancing queen", more=True)

    assert youtube.asked == [("dancing queen karaoke", show_search.MORE_RESULTS)]
    assert show_search.MORE_RESULTS > show_search.FIRST_RESULTS


def test_what_cannot_be_queued_is_left_out(youtube):
    hours = {**SING_KING, "id": "aaaaaaaaaaa", "title": "Karaoke hits nonstop", "duration": 7200}
    youtube.answers = [
        [
            {"id": None, "title": "broken", "channel": "x"},
            {"id": "not-a-video-id", "title": "Dancing Queen karaoke", "channel": "x"},
            {"id": "bbbbbbbbbbb", "title": "  ", "channel": "x"},
            hours,
            SING_KING,
            dict(SING_KING),
        ]
    ]

    assert [video["id"] for video in show_search.find("dancing queen")] == ["WHayJZ3eMcE"]


def test_a_video_with_no_length_is_kept_without_one(youtube):
    youtube.answers = [[{**SING_KING, "duration": 0}, {**PIANO, "duration": None}]]

    assert [video["duration"] for video in show_search.find("dancing queen")] == [None, None]


def test_a_search_answered_without_channels_is_asked_once_more(youtube):
    # YouTube answers some searches in a form with no channel or view count in it
    bare = {**SING_KING, "artist": "Unknown Artist", "channel": "", "views": None}
    youtube.answers = [[bare], [SING_KING]]

    found = show_search.find("dancing queen")

    assert len(youtube.asked) == 2
    assert (found[0]["artist"], found[0]["views"]) == ("Sing King", 49606419)


def test_a_video_is_never_given_a_made_up_channel(youtube):
    bare = {**SING_KING, "artist": "Unknown Artist", "channel": "", "views": None}
    youtube.answers = [[bare], RuntimeError("YouTube is away")]

    found = show_search.find("dancing queen")

    # The second try failed: the first answer is what there is, with no channel named
    assert len(youtube.asked) == 2
    assert [(video["id"], video["artist"]) for video in found] == [("WHayJZ3eMcE", "")]


def test_a_search_that_finds_nothing_is_not_asked_again(youtube):
    assert show_search.find("zzzz") == []
    assert len(youtube.asked) == 1


# --- The host screen's route ----------------------------------------------------------------


def test_the_host_screen_searches_for_a_songs_videos(client, youtube):
    youtube.answers = [[SING_KING, LYRICS]]

    res = client.post("/api/show/videos/search", json={"query": "  dancing   queen "})

    assert res.status_code == 200, res.text
    assert youtube.asked == [("dancing queen karaoke", show_search.FIRST_RESULTS)]
    results = res.json()["results"]
    assert [video["id"] for video in results] == ["WHayJZ3eMcE", "3qiMJt-JBb4"]
    assert set(results[0]) == {
        "id",
        "title",
        "artist",
        "duration",
        "thumbnail",
        "views",
        "karaoke",
        "notes",
    }


def test_the_host_screen_asks_for_more(client, youtube):
    res = client.post("/api/show/videos/search", json={"query": "dancing queen", "more": True})

    assert res.status_code == 200
    assert youtube.asked[0][1] == show_search.MORE_RESULTS


@pytest.mark.parametrize("query", ["", " ", "a"])
def test_a_search_needs_words(client, youtube, query):
    res = client.post("/api/show/videos/search", json={"query": query})

    assert res.status_code == 422
    assert youtube.asked == []


def test_a_search_youtube_did_not_answer_says_so(client, youtube):
    youtube.answers = [RuntimeError("HTTP Error 429")]

    res = client.post("/api/show/videos/search", json={"query": "dancing queen"})

    # Not "no videos": the host is told to try again, and nothing of the error
    assert res.status_code == 502
    assert res.json()["detail"] == "The search did not answer. Try again in a moment."


def test_the_search_needs_a_sign_in(unauth_client):
    res = unauth_client.post("/api/show/videos/search", json={"query": "dancing queen"})

    assert res.status_code == 401


def test_searching_is_not_asking_about_a_video(client, youtube):
    # "search" is no video id: the routes beside it answer as they did
    assert client.get("/api/show/videos/search").status_code == 404
