"""A venue's numbers: every song a singer finishes at a show is counted once, by room and by
night, and the host screen's stats page reads how many were sung, by whom, and which most.
A night is a day that starts at six in the morning by the asker's clock."""

import datetime

import pytest
from fastapi.testclient import TestClient

from backend import config
from backend.main import app
from backend.services import activity_log, show_stats

# Friday 5 December 2025, 21:00 UTC
FRIDAY_9PM = int(datetime.datetime(2025, 12, 5, 21, 0, tzinfo=datetime.UTC).timestamp())
HOUR = 3600
DAY = 86400


def _sung(at: int, singer: str, title: str, *, room="main", ref=None, source="youtube", **more):
    activity_log.record(
        "sung",
        at=at,
        room=room,
        entry=more.pop("entry", f"e{at}"),
        singer=singer,
        title=title,
        artist=more.pop("artist", "Sing King"),
        source=source,
        ref=ref or title,
        night=more.pop("night", "Friday"),
        phone=more.pop("phone", False),
        **more,
    )


def _summary(**kwargs) -> dict:
    kwargs.setdefault("now", FRIDAY_9PM + 3 * HOUR)
    return show_stats.summary(kwargs.pop("room", "main"), **kwargs)


# --- Counting ---------------------------------------------------------------------------------


def test_a_room_nobody_sang_in_has_no_numbers():
    numbers = _summary()

    assert numbers["since"] is None
    assert numbers["songs"] == numbers["singers"] == numbers["nights"] == 0
    assert numbers["top_songs"] == numbers["top_singers"] == numbers["by_night"] == []
    assert numbers["tonight"] == "2025-12-05"


def test_songs_singers_and_nights_are_counted():
    _sung(FRIDAY_9PM, "Dana", "Dancing Queen", phone=True)
    _sung(FRIDAY_9PM + 300, "Lee", "Halo")
    _sung(FRIDAY_9PM + 600, "dana ", "Halo", source="library", ref="song-1", artist="Beyoncé")

    numbers = _summary()

    assert numbers["since"] == FRIDAY_9PM
    assert (numbers["songs"], numbers["singers"], numbers["nights"]) == (3, 2, 1)
    assert (numbers["from_phones"], numbers["library"], numbers["videos"]) == (1, 1, 2)
    assert numbers["by_night"] == [
        {
            "day": "2025-12-05",
            "name": "Friday",
            "songs": 3,
            "singers": 2,
            "from_phones": 1,
            "first_song": FRIDAY_9PM,
            "last_song": FRIDAY_9PM + 600,
        }
    ]


def test_two_spellings_of_a_name_are_one_singer_named_as_last_written():
    _sung(FRIDAY_9PM, "dana", "Halo")
    _sung(FRIDAY_9PM + 300, "Dana", "Jolene")
    _sung(FRIDAY_9PM + 600, "Lee", "Halo")

    assert _summary()["top_singers"] == [
        {"singer": "Dana", "songs": 2, "nights": 1, "last_sung": FRIDAY_9PM + 300},
        {"singer": "Lee", "songs": 1, "nights": 1, "last_sung": FRIDAY_9PM + 600},
    ]


def test_the_songs_sung_most_come_first_each_video_and_library_song_its_own():
    _sung(FRIDAY_9PM, "Dana", "Halo (Karaoke)", ref="video-a")
    _sung(FRIDAY_9PM + 100, "Lee", "Halo (Karaoke)", ref="video-a")
    _sung(FRIDAY_9PM + 200, "Sam", "Halo", ref="song-1", source="library", artist="Beyoncé")
    _sung(FRIDAY_9PM + 300, "Dana", "Jolene - Karaoke", ref="video-b")

    assert _summary()["top_songs"] == [
        {
            "title": "Halo (Karaoke)",
            "artist": "Sing King",
            "source": "youtube",
            "count": 2,
            "singers": 2,
            "last_sung": FRIDAY_9PM + 100,
        },
        {
            "title": "Jolene - Karaoke",
            "artist": "Sing King",
            "source": "youtube",
            "count": 1,
            "singers": 1,
            "last_sung": FRIDAY_9PM + 300,
        },
        {
            "title": "Halo",
            "artist": "Beyoncé",
            "source": "library",
            "count": 1,
            "singers": 1,
            "last_sung": FRIDAY_9PM + 200,
        },
    ]


def test_videos_of_one_recording_count_as_one_song():
    _sung(FRIDAY_9PM, "Dana", "Halo (Karaoke)", ref="video-a", song="Halo", by="Beyoncé")
    _sung(FRIDAY_9PM + 100, "Lee", "HALO | Karaoke", ref="video-b", song="halo", by="beyoncé")

    assert _summary()["top_songs"] == [
        {
            "title": "halo",
            "artist": "beyoncé",
            "source": "song",
            "count": 2,
            "singers": 2,
            "last_sung": FRIDAY_9PM + 100,
        }
    ]


def test_a_library_song_and_the_videos_that_follow_it_are_one_song():
    _sung(FRIDAY_9PM, "Dana", "Halo (Karaoke)", ref="video-a", song="Halo", by="Beyoncé")
    _sung(FRIDAY_9PM + 100, "Lee", "Halo", ref="song-1", source="library", artist="Beyoncé")
    # Another library copy of the same song, and a video that names no recording
    _sung(FRIDAY_9PM + 200, "Sam", "halo", ref="song-2", source="library", artist="BEYONCÉ")
    _sung(FRIDAY_9PM + 300, "Sam", "Halo (Karaoke)", ref="video-c")

    songs = _summary()["top_songs"]

    assert [(song["title"], song["artist"], song["source"], song["count"]) for song in songs] == [
        ("halo", "BEYONCÉ", "library", 3),
        ("Halo (Karaoke)", "Sing King", "youtube", 1),
    ]


def test_a_library_song_with_no_artist_is_counted_by_itself():
    _sung(FRIDAY_9PM, "Dana", "Untitled", ref="song-1", source="library", artist="")
    _sung(FRIDAY_9PM + 100, "Lee", "Untitled", ref="song-2", source="library", artist="")
    _sung(FRIDAY_9PM + 200, "Sam", "Untitled", ref="song-2", source="library", artist="")

    assert [song["count"] for song in _summary()["top_songs"]] == [2, 1]


def test_only_the_ten_most_sung_are_listed_and_all_are_counted():
    for n in range(14):
        _sung(FRIDAY_9PM + n, f"Singer {n}", f"Song {n}")

    numbers = _summary()

    assert numbers["songs"] == numbers["singers"] == 14
    assert len(numbers["top_songs"]) == len(numbers["top_singers"]) == show_stats.TOP


def test_an_event_without_a_singer_or_a_song_is_not_a_song():
    activity_log.record("sung", at=FRIDAY_9PM, room="main", entry="a", singer="", title="Halo")
    activity_log.record("sung", at=FRIDAY_9PM, room="main", entry="b", singer="Dana")
    activity_log.record("sung", at=FRIDAY_9PM, entry="c", singer="Dana", title="Halo")

    assert _summary()["songs"] == 0


# --- Nights -----------------------------------------------------------------------------------


def test_a_show_that_runs_past_midnight_is_one_night():
    _sung(FRIDAY_9PM, "Dana", "Halo")
    _sung(FRIDAY_9PM + 5 * HOUR, "Lee", "Jolene")  # two in the morning on Saturday

    numbers = _summary(now=FRIDAY_9PM + 6 * HOUR)

    assert numbers["tonight"] == "2025-12-05"
    assert [night["day"] for night in numbers["by_night"]] == ["2025-12-05"]
    assert numbers["by_night"][0]["songs"] == 2


def test_a_song_at_seven_in_the_morning_belongs_to_the_next_night():
    _sung(FRIDAY_9PM + 10 * HOUR, "Dana", "Halo")

    assert _summary(now=FRIDAY_9PM + 11 * HOUR)["by_night"][0]["day"] == "2025-12-06"


def test_the_night_is_the_askers_not_the_servers():
    # 03:00 UTC on Saturday is ten in the evening on Friday in New York, and Saturday
    # noon in Tokyo
    _sung(FRIDAY_9PM + 6 * HOUR, "Dana", "Halo")
    now = FRIDAY_9PM + 7 * HOUR

    assert _summary(now=now, tz_minutes=-300)["by_night"][0]["day"] == "2025-12-05"
    assert _summary(now=now, tz_minutes=540)["by_night"][0]["day"] == "2025-12-06"


def test_tonight_alone_a_stretch_of_nights_or_everything():
    _sung(FRIDAY_9PM - 40 * DAY, "Ana", "Jolene", night="October")
    _sung(FRIDAY_9PM - 6 * DAY, "Lee", "Halo", night="Last week")
    _sung(FRIDAY_9PM - 7 * DAY, "Sam", "Halo", night="Eight nights ago")
    _sung(FRIDAY_9PM, "Dana", "Halo")

    assert _summary(days=1)["songs"] == 1
    # Seven nights: tonight and the six before it
    assert [night["name"] for night in _summary(days=7)["by_night"]] == ["Friday", "Last week"]
    assert _summary(days=30)["songs"] == 3
    everything = _summary(days=0)
    assert (everything["songs"], everything["nights"]) == (4, 4)
    # Since when songs are counted is the same whatever stretch is asked for
    assert _summary(days=1)["since"] == everything["since"] == FRIDAY_9PM - 40 * DAY


def test_nights_are_listed_latest_first_each_under_the_name_it_ended_with():
    _sung(FRIDAY_9PM - DAY, "Lee", "Halo", night="Thursday")
    _sung(FRIDAY_9PM, "Dana", "Halo", night="Karaoke night")
    _sung(FRIDAY_9PM + 60, "Dana", "Jolene", night="Friday")

    nights = _summary(days=0)["by_night"]

    assert [(night["day"], night["name"]) for night in nights] == [
        ("2025-12-05", "Friday"),
        ("2025-12-04", "Thursday"),
    ]


def test_a_singer_is_told_how_many_nights_they_sang_on():
    _sung(FRIDAY_9PM - DAY, "Dana", "Halo")
    _sung(FRIDAY_9PM, "Dana", "Jolene")
    _sung(FRIDAY_9PM + 60, "Dana", "Halo")

    (dana,) = _summary(days=0)["top_singers"]
    assert (dana["songs"], dana["nights"]) == (3, 2)


# --- Rooms ------------------------------------------------------------------------------------


def test_each_room_has_its_own_numbers_and_the_owner_reads_them_all():
    _sung(FRIDAY_9PM, "Dana", "Halo")
    _sung(FRIDAY_9PM + 60, "Lee", "Halo")
    _sung(FRIDAY_9PM + 120, "Sam", "Jolene", room="home")

    assert _summary()["songs"] == 2
    assert _summary(room="home")["songs"] == 1
    assert _summary(room="cellar")["songs"] == 0
    assert _summary(room=None)["songs"] == 3
    assert show_stats.rooms() == [
        {"room": "main", "songs": 2, "last_song": FRIDAY_9PM + 60},
        {"room": "home", "songs": 1, "last_song": FRIDAY_9PM + 120},
    ]


# --- A song the host put straight back --------------------------------------------------------


def test_a_song_put_back_at_once_was_not_sung():
    _sung(FRIDAY_9PM, "Dana", "Halo", entry="a")
    activity_log.record("unsung", at=FRIDAY_9PM + 8, room="main", entry="a")
    # The song carries on and ends: that is the one time it was sung
    _sung(FRIDAY_9PM + 90, "Dana", "Halo", entry="a")

    assert _summary()["songs"] == 1
    assert _summary()["by_night"][0]["first_song"] == FRIDAY_9PM + 90


def test_a_late_undo_named_by_the_host_was_not_sung():
    _sung(FRIDAY_9PM, "Dana", "Halo", entry="a")
    activity_log.record("unsung", at=FRIDAY_9PM + 90, room="main", entry="a", always=True)
    _sung(FRIDAY_9PM + 120, "Dana", "Halo", entry="a")

    assert _summary()["songs"] == 1


def test_a_singer_who_goes_again_later_sang_twice():
    _sung(FRIDAY_9PM, "Dana", "Halo", entry="a")
    activity_log.record("unsung", at=FRIDAY_9PM + 20 * 60, room="main", entry="a")
    _sung(FRIDAY_9PM + 25 * 60, "Dana", "Halo", entry="a")

    assert _summary()["songs"] == 2


def test_putting_back_touches_only_that_entry_in_that_room():
    _sung(FRIDAY_9PM, "Dana", "Halo", entry="a")
    _sung(FRIDAY_9PM, "Sam", "Jolene", entry="a", room="home")
    activity_log.record("unsung", at=FRIDAY_9PM + 5, room="home", entry="a")
    activity_log.record("unsung", at=FRIDAY_9PM + 5, room="main", entry="never-sung")

    assert _summary()["songs"] == 1
    assert _summary(room="home")["songs"] == 0


# --- A night writes down what was sung --------------------------------------------------------


def _entry(entry_id: str, status: str, singer: str = "Dana", **source) -> dict:
    song = {"kind": "youtube", "videoId": "WHayJZ3eMcE", "title": "Halo", "artist": "Sing King"}
    return {"id": entry_id, "singer": singer, "status": status, "source": {**song, **source}}


def _save(client, rev: int, queue: list[dict], room: str = "main", **more) -> dict:
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": rev, "title": "Friday", "queue": queue, "room": room, **more},
    )
    assert saved.status_code == 200, saved.text
    return saved.json()


def _read(client, **params) -> dict:
    res = client.get("/api/show/stats", params=params)
    assert res.status_code == 200, res.text
    return res.json()


def test_a_song_is_counted_when_its_singer_has_finished_it(client):
    _save(client, 0, [_entry("a", "waiting"), _entry("b", "waiting", "Lee")])
    assert _read(client)["songs"] == 0
    _save(client, 1, [_entry("a", "playing"), _entry("b", "waiting", "Lee")])
    assert _read(client)["songs"] == 0

    _save(client, 2, [_entry("a", "done"), _entry("b", "playing", "Lee")])

    numbers = _read(client)
    assert (numbers["songs"], numbers["singers"], numbers["videos"]) == (1, 1, 1)
    assert numbers["top_singers"][0]["singer"] == "Dana"
    assert numbers["by_night"][0]["name"] == "Friday"
    # Saved again with nothing new sung: it is not counted again
    _save(client, 3, [_entry("a", "done"), _entry("b", "playing", "Lee")])
    assert _read(client)["songs"] == 1


def test_a_library_song_is_counted_as_one(client):
    library = {"kind": "library", "projectId": "song-1", "title": "Halo", "artist": "Beyoncé"}
    _save(client, 0, [{"id": "a", "singer": "Dana", "status": "playing", "source": library}])
    _save(client, 1, [{"id": "a", "singer": "Dana", "status": "done", "source": library}])

    numbers = _read(client)

    assert (numbers["library"], numbers["videos"]) == (1, 0)
    assert numbers["top_songs"][0]["artist"] == "Beyoncé"
    assert numbers["top_songs"][0]["source"] == "library"


def test_two_videos_of_one_recording_are_counted_as_that_song(client):
    """The host screen says which recording a video follows, as the search that found it
    did; the night keeps that and the stats count by it."""
    halo = {"song": "Halo", "by": "Beyoncé"}
    other = {"videoId": "0ZYQLq6F7K4", "title": "HALO | Karaoke", "artist": "KaraFun", **halo}
    queue = [_entry("a", "playing", **halo), _entry("b", "playing", "Lee", **other)]
    saved = _save(client, 0, queue)
    assert saved["queue"][0]["source"]["song"] == "Halo"
    assert saved["queue"][1]["source"]["by"] == "Beyoncé"

    _save(client, 1, [{**entry, "status": "done"} for entry in queue])

    assert _read(client)["top_songs"] == [
        {
            "title": "Halo",
            "artist": "Beyoncé",
            "source": "song",
            "count": 2,
            "singers": 2,
            "last_sung": _read(client)["top_songs"][0]["last_sung"],
        }
    ]


def test_only_a_video_keeps_a_recording_and_only_one_that_names_its_song(client):
    library = {"kind": "library", "projectId": "song-1", "title": "Halo", "artist": "Beyoncé"}
    queue = [
        {"id": "a", "singer": "Dana", "status": "waiting", "source": {**library, "song": "x"}},
        _entry("b", "waiting", "Lee", by="Somebody"),
        _entry("c", "waiting", "Sam", song="  ", by="Somebody"),
    ]

    saved = _save(client, 0, queue)

    for entry in saved["queue"]:
        assert "song" not in entry["source"] and "by" not in entry["source"]


def test_a_skipped_song_and_one_first_seen_done_are_not_counted(client):
    _save(client, 0, [_entry("a", "playing"), _entry("old", "done", "Lee")])
    _save(client, 1, [_entry("a", "skipped"), _entry("old", "done", "Lee")])

    assert _read(client)["songs"] == 0


def test_taking_the_end_of_a_song_back_does_not_count_it_twice(client):
    _save(client, 0, [_entry("a", "playing")])
    _save(client, 1, [_entry("a", "done")])
    # Undo: the singer is called next again, goes back on and finishes
    _save(client, 2, [_entry("a", "waiting")], put_back=["a"])
    _save(client, 3, [_entry("a", "playing")])
    _save(client, 4, [_entry("a", "done")])

    assert _read(client)["songs"] == 1


def test_a_song_signed_up_for_from_a_phone_is_counted_as_one(client):
    night = _save(client, 0, [], signup={"open": True, "auto": False})
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = night["signup"]["code"]
    source = {"kind": "youtube", "videoId": "WHayJZ3eMcE", "title": "Halo", "artist": "Sing King"}
    source = {**source, "song": "Halo\n", "by": " Beyoncé "}
    signed = phone.post(
        "/api/show/signups", json={"singer": "Dana", "device": "phone-0001", "source": source}
    )
    assert signed.status_code == 200, signed.text
    # The recording the phone's search named comes along, as typed words are kept
    inbox = client.get("/api/show/night", params={"host": "bar"}).json()["inbox"]
    assert (inbox[0]["source"]["song"], inbox[0]["source"]["by"]) == ("Halo", "Beyoncé")
    signup_id = signed.json()["signup"]["id"]
    taken = client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup_id]})
    assert taken.status_code == 200, taken.text
    _save(client, 1, [_entry(signup_id, "playing"), _entry("typed", "waiting", "Lee")])

    _save(client, 2, [_entry(signup_id, "done"), _entry("typed", "done", "Lee")])

    numbers = _read(client)
    assert (numbers["songs"], numbers["from_phones"]) == (2, 1)
    assert numbers["by_night"][0]["from_phones"] == 1


def test_a_song_sung_as_a_new_night_starts_still_counts_as_from_a_phone(client):
    night = _save(client, 0, [], signup={"open": True, "auto": True})
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = night["signup"]["code"]
    source = {"kind": "youtube", "videoId": "WHayJZ3eMcE", "title": "Halo", "artist": "Sing King"}
    signup_id = phone.post(
        "/api/show/signups", json={"singer": "Dana", "device": "phone-0001", "source": source}
    ).json()["signup"]["id"]
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup_id]})
    _save(client, 1, [_entry(signup_id, "playing")])

    _save(client, 2, [_entry(signup_id, "done")], new_night=True)

    assert _read(client)["from_phones"] == 1


def test_each_rooms_songs_are_its_own(client):
    _save(client, 0, [_entry("a", "playing")], room="home")
    _save(client, 1, [_entry("a", "done")], room="home")

    assert _read(client)["songs"] == 0
    assert _read(client, room="home")["songs"] == 1


def test_a_night_is_saved_whether_or_not_the_song_can_be_written_down(client):
    # A folder where the log would be: nothing can be appended to it
    activity_log.log_file().mkdir()

    _save(client, 0, [_entry("a", "playing")])
    saved = _save(client, 1, [_entry("a", "done")])

    assert saved["rev"] == 2
    assert _read(client)["songs"] == 0


# --- Asking -----------------------------------------------------------------------------------


def test_the_page_asks_for_a_stretch_of_nights_by_its_own_clock(client, monkeypatch):
    monkeypatch.setattr(show_stats.time, "time", lambda: FRIDAY_9PM + 7 * HOUR)
    _sung(FRIDAY_9PM + 6 * HOUR, "Dana", "Halo")
    _sung(FRIDAY_9PM - 10 * DAY, "Lee", "Jolene")

    assert _read(client, tz=-300)["tonight"] == "2025-12-05"
    assert _read(client, tz=-300)["songs"] == 1
    assert _read(client, tz=540)["tonight"] == "2025-12-06"
    assert _read(client, days=30, tz=-300)["songs"] == 2
    assert _read(client, days=0)["days"] == 0


@pytest.mark.parametrize(
    "params", [{"days": -1}, {"days": 99999}, {"tz": 5000}, {"room": "Not A Room"}, {"tz": "x"}]
)
def test_what_is_not_a_stretch_a_clock_or_a_room_is_refused(client, params):
    assert client.get("/api/show/stats", params=params).status_code == 422


# --- Who reads it -----------------------------------------------------------------------------


def test_a_venues_show_sign_in_reads_its_numbers(client, monkeypatch):
    monkeypatch.setattr(config, "SHOW_PASSWORD", "host-of-the-night")
    _sung(FRIDAY_9PM, "Dana", "Halo")
    venue = TestClient(app)
    token = venue.post("/api/auth/show-login", json={"password": "host-of-the-night"}).json()
    venue.cookies.clear()
    venue.headers["X-Show-Token"] = token["token"]

    res = venue.get("/api/show/stats", params={"days": 0})

    assert res.status_code == 200, res.text
    assert res.json()["songs"] == 1
    # It reads; there is nothing to change or take away
    assert venue.delete("/api/show/stats").status_code == 403
    assert venue.post("/api/show/stats", json={}).status_code == 403


def test_nobody_reads_them_without_signing_in(unauth_client):
    assert unauth_client.get("/api/show/stats").status_code == 401


def test_a_guest_does_not_read_the_venues_numbers(client):
    night = _save(client, 0, [], signup={"open": True, "auto": False})
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = night["signup"]["code"]

    assert phone.get("/api/show/line").status_code == 200
    assert phone.get("/api/show/stats").status_code == 401
