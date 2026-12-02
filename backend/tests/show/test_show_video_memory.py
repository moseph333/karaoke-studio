"""What a studio remembers of the karaoke videos its shows have used: how often each was
sung to here, and whether a host liked or disliked it. A liked video is listed first the
next time its song is searched for; a disliked one is listed last on the host screen and is
not shown to guests."""

import json

import pytest
from fastapi.testclient import TestClient

import backend.main as main_mod
from backend.main import app
from backend.services import show_night, show_search, show_video_memory

GOOD = "WHayJZ3eMcE"
BAD = "0ZYQLq6F7K4"
PLAIN = "a3vO3thiYV4"
RECORD = "3qiMJt-JBb4"


def _stored() -> dict:
    return json.loads(show_video_memory.memory_file().read_text(encoding="utf-8"))["videos"]


# --- The memory itself ----------------------------------------------------------------------


def test_nothing_is_remembered_of_a_video_nobody_used():
    assert show_video_memory.known([GOOD, BAD]) == {}
    assert not show_video_memory.memory_file().exists()


def test_every_time_a_video_is_sung_to_is_counted(monkeypatch):
    monkeypatch.setattr(show_video_memory.time, "time", lambda: 1_764_000_000)
    show_video_memory.played(GOOD, "ABBA - Dancing Queen (Karaoke Version)", "Sing King")
    monkeypatch.setattr(show_video_memory.time, "time", lambda: 1_764_600_000)
    show_video_memory.played(GOOD)

    assert show_video_memory.known([GOOD, BAD]) == {
        GOOD: {"plays": 2, "last_played": 1_764_600_000, "mark": None}
    }
    # What it was called is kept with it, for somebody reading the file
    assert _stored()[GOOD]["title"] == "ABBA - Dancing Queen (Karaoke Version)"
    assert _stored()[GOOD]["channel"] == "Sing King"


def test_a_host_likes_and_dislikes_videos_and_takes_a_mark_off():
    assert show_video_memory.mark(GOOD, "like", "Dancing Queen", "Sing King") == {
        "plays": 0,
        "last_played": None,
        "mark": "like",
    }
    show_video_memory.mark(BAD, "dislike")
    assert {vid: said["mark"] for vid, said in show_video_memory.known([GOOD, BAD]).items()} == {
        GOOD: "like",
        BAD: "dislike",
    }

    # A change of mind, and none at all: a video nothing is known of is forgotten
    assert show_video_memory.mark(GOOD, "dislike")["mark"] == "dislike"
    assert show_video_memory.mark(GOOD, None) is None
    assert GOOD not in _stored()
    assert show_video_memory.mark(PLAIN, None) is None


def test_taking_a_mark_off_keeps_how_often_a_video_was_sung_to():
    show_video_memory.played(GOOD)
    show_video_memory.mark(GOOD, "like")

    assert show_video_memory.mark(GOOD, None) == show_video_memory.known([GOOD])[GOOD]
    assert show_video_memory.known([GOOD])[GOOD]["plays"] == 1


def test_a_mark_is_a_like_or_a_dislike():
    with pytest.raises(ValueError):
        show_video_memory.mark(GOOD, "love")


def test_marks_are_refused_past_what_is_kept(monkeypatch):
    monkeypatch.setattr(show_video_memory, "MAX_MARKS", 2)
    show_video_memory.mark(GOOD, "like")
    show_video_memory.mark(BAD, "dislike")

    with pytest.raises(show_video_memory.MarksFull):
        show_video_memory.mark(PLAIN, "like")
    # One that is marked already can still change, and one can be taken off to make room
    assert show_video_memory.mark(BAD, "like")["mark"] == "like"
    show_video_memory.mark(GOOD, None)
    assert show_video_memory.mark(PLAIN, "like")["mark"] == "like"


def test_the_videos_sung_longest_ago_make_way_and_marks_never_do(monkeypatch):
    monkeypatch.setattr(show_video_memory, "MAX_VIDEOS", 3)
    clock = iter(range(1_764_000_000, 1_764_000_100))
    monkeypatch.setattr(show_video_memory.time, "time", lambda: next(clock))
    show_video_memory.mark("markedlong1", "dislike")
    for video_id in ("sungfirst01", "sungsecond1", "sungthird01"):
        show_video_memory.played(video_id)

    assert set(_stored()) == {"markedlong1", "sungsecond1", "sungthird01"}


def test_a_file_that_cannot_be_read_starts_the_memory_again():
    show_video_memory.memory_file().write_text("{not json", encoding="utf-8")

    assert show_video_memory.known([GOOD]) == {}
    show_video_memory.played(GOOD)
    assert show_video_memory.known([GOOD])[GOOD]["plays"] == 1


def test_what_is_not_a_video_in_the_file_is_left_out():
    stored = {
        "version": 1,
        "videos": {
            GOOD: {"plays": 2, "last_played": 1_764_000_000, "mark": "like"},
            BAD: {"plays": "many", "mark": "hate"},
            PLAIN: "sung",
        },
    }
    show_video_memory.memory_file().write_text(json.dumps(stored), encoding="utf-8")

    assert show_video_memory.known([GOOD, BAD, PLAIN]) == {
        GOOD: {"plays": 2, "last_played": 1_764_000_000, "mark": "like"}
    }


# --- A night writes down what was sung --------------------------------------------------------


def _entry(entry_id: str, status: str, video_id: str = GOOD, **source) -> dict:
    song = {"kind": "youtube", "videoId": video_id, "title": "Dancing Queen", "artist": "Sing King"}
    return {"id": entry_id, "singer": "Dana", "status": status, "source": {**song, **source}}


def _save(client, rev: int, queue: list[dict], room: str = "main") -> int:
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": rev, "title": "Friday", "queue": queue, "room": room},
    )
    assert saved.status_code == 200, saved.text
    return saved.json()["rev"]


def _plays(video_id: str = GOOD) -> int:
    return show_video_memory.known([video_id]).get(video_id, {}).get("plays", 0)


def test_a_song_that_was_sung_is_counted_once(client):
    rev = _save(client, 0, [_entry("e1", "waiting")])
    rev = _save(client, rev, [_entry("e1", "playing")])
    assert _plays() == 0

    rev = _save(client, rev, [_entry("e1", "done")])
    assert _plays() == 1
    assert _stored()[GOOD]["title"] == "Dancing Queen"

    # The queue is saved again and again with the song still in it, done
    rev = _save(client, rev, [_entry("e1", "done"), _entry("e2", "waiting", BAD)])
    _save(client, rev, [_entry("e1", "done"), _entry("e2", "playing", BAD)])
    assert (_plays(), _plays(BAD)) == (1, 0)


def test_the_same_video_sung_by_two_singers_is_counted_twice(client):
    rev = _save(client, 0, [_entry("e1", "playing"), _entry("e2", "waiting")])
    rev = _save(client, rev, [_entry("e1", "done"), _entry("e2", "playing")])
    _save(client, rev, [_entry("e1", "done"), _entry("e2", "done")])

    assert _plays() == 2


def test_what_was_not_sung_to_a_video_here_is_not_counted(client):
    library = {"kind": "library", "projectId": "song1", "title": "Neon Skyline"}
    rev = _save(
        client,
        0,
        [
            _entry("skipped", "waiting"),
            {"id": "library", "singer": "Bo", "status": "playing", "source": library},
            # Another screen's old queue, saved into this room with its songs already sung
            _entry("old", "done", BAD),
        ],
    )
    _save(
        client,
        rev,
        [
            _entry("skipped", "skipped"),
            {"id": "library", "singer": "Bo", "status": "done", "source": library},
            _entry("old", "done", BAD),
        ],
    )

    assert show_video_memory.known([GOOD, BAD]) == {}


def test_a_night_is_saved_whether_or_not_the_song_can_be_written_down(client, monkeypatch):
    rev = _save(client, 0, [_entry("e1", "playing")])

    def full_disk(videos):
        raise OSError("No space left on device")

    monkeypatch.setattr(show_video_memory, "_write", full_disk)

    assert _save(client, rev, [_entry("e1", "done")]) == rev + 1
    assert show_night.snapshot("bar")["queue"][0]["status"] == "done"


# --- What a search does with it ---------------------------------------------------------------


def _video(video_id: str, title: str) -> dict:
    return {
        "id": video_id,
        "title": title,
        "artist": "A Karaoke Channel",
        "channel": "A Karaoke Channel",
        "views": 10,
        "duration": 230,
        "thumbnail": None,
    }


@pytest.fixture
def listed(monkeypatch):
    """YouTube lists four videos of a song: three karaoke ones, then the record."""
    videos = [
        _video(PLAIN, "ABBA - Dancing Queen (Karaoke Version) with Lyrics On Screen"),
        _video(BAD, "Dancing Queen - ABBA (HD Karaoke)"),
        _video(GOOD, "ABBA - Dancing Queen (Karaoke Version)"),
        _video(RECORD, "ABBA - Dancing Queen (Lyrics)"),
    ]
    monkeypatch.setattr(
        main_mod.downloader, "search_tracks_or_raise", lambda query, limit=5: videos
    )
    return videos


def _order(found: list[dict]) -> list[str]:
    return [video["id"] for video in found]


def test_a_search_says_what_is_remembered_of_each_video(listed):
    show_video_memory.played(PLAIN)
    show_video_memory.mark(GOOD, "like")

    here = {video["id"]: video["here"] for video in show_search.find("dancing queen")}

    assert here[BAD] is None
    assert here[PLAIN]["plays"] == 1 and here[PLAIN]["mark"] is None
    assert here[GOOD] == {"plays": 0, "last_played": None, "mark": "like"}


def test_a_liked_video_is_listed_first_and_a_disliked_one_last(listed):
    assert _order(show_search.find("dancing queen")) == [PLAIN, BAD, GOOD, RECORD]
    show_video_memory.mark(GOOD, "like")
    show_video_memory.mark(BAD, "dislike")

    # Behind even the record: a host said not to use it
    assert _order(show_search.find("dancing queen")) == [GOOD, PLAIN, RECORD, BAD]


def test_a_video_that_was_only_sung_to_keeps_its_place(listed):
    show_video_memory.played(GOOD)
    show_video_memory.played(GOOD)

    # It says so, and YouTube's order stands: used is not the same as good
    assert _order(show_search.find("dancing queen")) == [PLAIN, BAD, GOOD, RECORD]


def test_a_guest_is_not_shown_a_video_a_host_disliked(listed):
    show_video_memory.mark(GOOD, "like")
    show_video_memory.mark(BAD, "dislike")

    found = show_search.find("dancing queen", guest=True)

    assert _order(found) == [GOOD, PLAIN, RECORD]
    assert found[0]["here"]["mark"] == "like"


# --- The routes -------------------------------------------------------------------------------


def test_the_host_screen_marks_a_video_and_the_next_search_knows(client, listed):
    res = client.put(
        f"/api/show/videos/{GOOD}/mark",
        json={"mark": "like", "title": "ABBA - Dancing Queen (Karaoke Version)", "channel": "SK"},
    )

    assert res.status_code == 200, res.text
    assert res.json() == {"here": {"plays": 0, "last_played": None, "mark": "like"}}
    results = client.post("/api/show/videos/search", json={"query": "dancing queen"}).json()
    assert results["results"][0]["id"] == GOOD
    assert results["results"][0]["here"]["mark"] == "like"

    # And takes it off again
    assert client.put(f"/api/show/videos/{GOOD}/mark", json={"mark": None}).json() == {"here": None}


def test_a_guests_search_leaves_out_what_the_host_disliked(client, listed):
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    ).json()
    client.put(f"/api/show/videos/{BAD}/mark", json={"mark": "dislike"})
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved["signup"]["code"]

    found = phone.post("/api/show/search", json={"query": "dancing queen", "device": "phone-0001"})

    assert found.status_code == 200, found.text
    assert BAD not in [video["id"] for video in found.json()["results"]]
    # The host still sees it, to change their mind
    host = client.post("/api/show/videos/search", json={"query": "dancing queen"}).json()
    assert host["results"][-1]["id"] == BAD


@pytest.mark.parametrize(
    ("video_id", "body", "status"),
    [
        (GOOD, {"mark": "love"}, 422),
        (GOOD, {}, 422),
        ("not a video id", {"mark": "like"}, 404),
    ],
)
def test_a_mark_that_makes_no_sense_is_refused(client, video_id, body, status):
    assert client.put(f"/api/show/videos/{video_id}/mark", json=body).status_code == status
    assert show_video_memory.known([GOOD]) == {}


def test_a_mark_too_many_and_a_full_disk_say_so(client, monkeypatch):
    monkeypatch.setattr(show_video_memory, "MAX_MARKS", 1)
    assert client.put(f"/api/show/videos/{GOOD}/mark", json={"mark": "like"}).status_code == 200

    full = client.put(f"/api/show/videos/{BAD}/mark", json={"mark": "like"})
    assert full.status_code == 409
    assert full.json()["detail"] == show_video_memory.FULL_DETAIL

    def full_disk(videos):
        raise OSError("No space left on device")

    monkeypatch.setattr(show_video_memory, "_write", full_disk)
    assert client.put(f"/api/show/videos/{GOOD}/mark", json={"mark": "dislike"}).status_code == 507


def test_the_host_screen_is_told_what_is_remembered_of_a_video_on_stage(client):
    assert client.get(f"/api/show/videos/{GOOD}").json()["here"] is None
    show_video_memory.played(GOOD)
    client.put(f"/api/show/videos/{GOOD}/mark", json={"mark": "dislike"})

    here = client.get(f"/api/show/videos/{GOOD}").json()["here"]

    assert (here["plays"], here["mark"]) == (1, "dislike")


def test_marking_needs_a_sign_in(unauth_client):
    res = unauth_client.put(f"/api/show/videos/{GOOD}/mark", json={"mark": "like"})

    assert res.status_code == 401
