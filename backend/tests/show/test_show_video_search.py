"""A show's search for karaoke videos (``show_search.find``, ``POST /api/show/videos/search``):
what the host screen's Add a singer lists, so a host can tell the uploads of one song apart
before one is queued."""

import threading

import pytest

import backend.main as main_mod
from backend.services import show_search, show_videos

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
            "stage": None,
            "recording": None,
            "here": None,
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
            "stage": None,
            "recording": None,
            "here": None,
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


def test_a_channel_the_search_left_out_is_the_one_youtube_names_for_the_video(youtube, monkeypatch):
    bare = {**SING_KING, "artist": "Unknown Artist", "channel": "", "views": None}
    other = {**PIANO, "artist": "Unknown Artist", "channel": ""}
    youtube.answers = [[bare, other]]
    # Asked whether each plays outside youtube.com, YouTube names the channel of the one
    # that does, and nothing of the one that does not
    answers = {SING_KING["id"]: (401, {}), PIANO["id"]: (200, {"author_name": " Sing2Piano "})}
    monkeypatch.setattr(show_videos, "_oembed", lambda video_id: answers[video_id])

    found = show_search.find("dancing queen")

    assert [(video["id"], video["artist"]) for video in found] == [
        (SING_KING["id"], ""),
        (PIANO["id"], "Sing2Piano"),
    ]


def test_the_searchs_own_channel_is_kept_over_the_one_youtube_names(youtube, monkeypatch):
    youtube.answers = [[PIANO]]
    monkeypatch.setattr(show_videos, "_oembed", lambda video_id: (200, {"author_name": "Other"}))

    assert show_search.find("dancing queen")[0]["artist"] == "Sing2Piano"


def test_a_search_that_finds_nothing_is_not_asked_again(youtube):
    assert show_search.find("zzzz") == []
    assert len(youtube.asked) == 1


# --- What the description adds ----------------------------------------------------------------


def test_the_start_of_a_description_says_what_the_title_leaves_out(youtube):
    zoom = {
        **SING_KING,
        "title": "Neil Diamond - Sweet Caroline (Karaoke Version) with Lyrics On Screen",
        "description": "Neil Diamond - Sweet Caroline (Karaoke Version with Lyrics) "
        "Instrumental in Original Key. Song Lyrics: (Intro) ...",
    }
    youtube.answers = [[zoom]]

    [video] = show_search.find("sweet caroline")

    assert video["notes"] == ["Original key"]
    # The description itself is not sent on: a phone has no use for it
    assert "description" not in video


# --- How a video would reach the stage ------------------------------------------------------


def _youtube_embeds(monkeypatch, answers: dict[str, int | None]) -> list[str]:
    """YouTube's oEmbed answers by video id (200 embeds, 401 does not, None no answer);
    returns the ids asked about."""
    asked: list[str] = []

    def oembed(video_id):
        asked.append(video_id)
        return answers.get(video_id), {}

    monkeypatch.setattr(show_videos, "_oembed", oembed)
    return asked


def _has_copy(video_id: str) -> None:
    show_videos.video_file(video_id).write_bytes(b"mp4")


def test_each_video_says_how_it_would_reach_the_stage(youtube, monkeypatch):
    youtube.answers = [[SING_KING, PIANO, LYRICS]]
    _youtube_embeds(monkeypatch, {SING_KING["id"]: 401, PIANO["id"]: 200, LYRICS["id"]: None})

    stages = {video["id"]: video["stage"] for video in show_search.find("dancing queen")}

    assert stages == {
        SING_KING["id"]: "copy",  # its uploader keeps it to youtube.com: a copy first
        PIANO["id"]: "embed",  # YouTube's player plays it at once
        LYRICS["id"]: None,  # YouTube did not say
    }


def test_a_video_with_a_copy_plays_from_it_and_is_not_asked_about(youtube, monkeypatch):
    youtube.answers = [[SING_KING]]
    asked = _youtube_embeds(monkeypatch, {SING_KING["id"]: 401})
    _has_copy(SING_KING["id"])

    [video] = show_search.find("dancing queen")

    assert video["stage"] == "copied"
    assert asked == []


def test_a_blocked_video_cannot_play_where_no_copies_are_kept(youtube, monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_DOWNLOADS", "0")
    youtube.answers = [[SING_KING, PIANO]]
    _youtube_embeds(monkeypatch, {SING_KING["id"]: 401, PIANO["id"]: 200})

    found = show_search.find("dancing queen")

    # And it is listed after the ones that can
    assert [(video["id"], video["stage"]) for video in found] == [
        (PIANO["id"], "embed"),
        (SING_KING["id"], "never"),
    ]


def test_a_video_whose_copy_could_not_be_fetched_cannot_play(youtube, monkeypatch):
    youtube.answers = [[SING_KING]]
    _youtube_embeds(monkeypatch, {SING_KING["id"]: 401})
    show_videos._note_failed(SING_KING["id"], "That video could not be downloaded.")

    assert show_search.find("dancing queen")[0]["stage"] == "never"


def test_one_failed_copy_stops_counting_against_a_video_after_a_while(youtube, monkeypatch):
    """A download that failed once is often a hiccup. Marked for as long as the server runs,
    a popular video was lost to the host's list, and to every guest, for days."""
    youtube.answers = [[SING_KING]]
    _youtube_embeds(monkeypatch, {SING_KING["id"]: 401})
    show_videos._note_failed(SING_KING["id"], "That video could not be downloaded.")
    assert show_videos.stage(SING_KING["id"]) == "never"

    later = show_videos.time.time() + show_videos.FAILED_COUNTS_SEC + 1
    monkeypatch.setattr(show_videos.time, "time", lambda: later)

    assert show_videos.stage(SING_KING["id"]) == "copy"


def test_a_guest_is_not_offered_a_video_that_cannot_play_here(youtube, monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_DOWNLOADS", "0")
    youtube.answers = [[SING_KING, PIANO]]
    _youtube_embeds(monkeypatch, {SING_KING["id"]: 401, PIANO["id"]: 200})

    for_a_guest = show_search.find("dancing queen", guest=True)
    for_the_host = show_search.find("dancing queen")

    # On a phone it would be a song signed up for that fails at the microphone
    assert [video["id"] for video in for_a_guest] == [PIANO["id"]]
    # The host is still shown it, and told
    assert [video["id"] for video in for_the_host] == [PIANO["id"], SING_KING["id"]]


def test_videos_that_need_a_copy_come_after_the_rest_while_copies_are_failing(youtube, monkeypatch):
    from backend.services import youtube_health

    youtube.answers = [[SING_KING, PIANO]]
    _youtube_embeds(monkeypatch, {SING_KING["id"]: 401, PIANO["id"]: 200})
    assert [video["id"] for video in show_search.find("dancing queen")] == [
        SING_KING["id"],
        PIANO["id"],
    ]

    for video in ("firstvideo1", "secondvide2", "thirdvideo3"):
        youtube_health.failed("video", video, "HTTP Error 403: Forbidden")

    # Still offered (a false alarm must not hide the big karaoke channels), but after the
    # ones that play at once, for the host and for a guest
    for guest in (False, True):
        assert [video["id"] for video in show_search.find("dancing queen", guest=guest)] == [
            PIANO["id"],
            SING_KING["id"],
        ]


def test_videos_that_cannot_play_come_before_the_ones_that_are_not_karaoke(youtube, monkeypatch):
    monkeypatch.setenv("SHOW_VIDEO_DOWNLOADS", "0")
    youtube.answers = [[LYRICS, SING_KING, PIANO]]
    _youtube_embeds(monkeypatch, {SING_KING["id"]: 401, PIANO["id"]: 200, LYRICS["id"]: 200})

    assert [video["id"] for video in show_search.find("dancing queen")] == [
        PIANO["id"],
        SING_KING["id"],
        LYRICS["id"],
    ]


def test_a_slow_answer_from_youtube_does_not_hold_the_search(youtube, monkeypatch):
    youtube.answers = [[SING_KING, PIANO]]
    waiting = threading.Event()

    def oembed(video_id):
        if video_id == SING_KING["id"]:
            waiting.wait(timeout=30)
        return 200, {}

    monkeypatch.setattr(show_videos, "_oembed", oembed)
    monkeypatch.setattr(show_search, "STAGE_WAIT_SEC", 0.3)
    try:
        found = show_search.find("dancing queen")
    finally:
        waiting.set()

    # The video YouTube was slow about is listed all the same, with nothing said of it
    assert [(video["id"], video["stage"]) for video in found] == [
        (SING_KING["id"], None),
        (PIANO["id"], "embed"),
    ]


def test_a_video_that_cannot_be_asked_about_is_still_listed(youtube, monkeypatch):
    youtube.answers = [[SING_KING, PIANO]]

    def stage(video_id):
        if video_id == SING_KING["id"]:
            raise OSError("the videos folder cannot be read")
        return "embed"

    monkeypatch.setattr(show_videos, "stage", stage)

    assert [video["stage"] for video in show_search.find("dancing queen")] == [None, "embed"]


def test_what_youtube_said_is_remembered_for_the_next_search(youtube, monkeypatch):
    youtube.answers = [[SING_KING]]
    asked = _youtube_embeds(monkeypatch, {SING_KING["id"]: 401})

    show_search.find("dancing queen")
    show_search.find("dancing queen abba")

    assert asked == [SING_KING["id"]]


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
        "stage",
        "recording",
        "here",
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


def test_a_search_says_so_when_youtube_has_refused_search_after_search(client, youtube):
    """ "Try again in a moment" is no advice on a night YouTube refuses the server: the
    answer names YouTube and what still works."""
    from backend.services import youtube_health

    for words in ("dancing queen", "shallow", "jolene"):
        youtube_health.failed("search", words, "HTTP Error 429")
    youtube.answers = [RuntimeError("HTTP Error 429")]

    res = client.post("/api/show/videos/search", json={"query": "valerie"})

    assert res.status_code == 502
    said = res.json()["detail"]
    assert said.startswith("YouTube is not answering this server right now")
    assert "Library" in said and "pasted YouTube link" in said


def test_a_search_tells_the_host_when_copies_are_failing(client, youtube):
    from backend.services import youtube_health

    assert (
        client.post("/api/show/videos/search", json={"query": "valerie"}).json()["copies_failing"]
        is False
    )
    for video in ("firstvideo1", "secondvide2", "thirdvideo3"):
        youtube_health.failed("video", video, "HTTP Error 403: Forbidden")
    show_search.forget()

    found = client.post("/api/show/videos/search", json={"query": "valerie"}).json()

    assert found["copies_failing"] is True


def test_the_search_needs_a_sign_in(unauth_client):
    res = unauth_client.post("/api/show/videos/search", json={"query": "dancing queen"})

    assert res.status_code == 401


def test_searching_is_not_asking_about_a_video(client, youtube):
    # "search" is no video id: the routes beside it answer as they did
    assert client.get("/api/show/videos/search").status_code == 404
