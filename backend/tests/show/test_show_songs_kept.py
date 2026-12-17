"""A song a karaoke night is about to sing is left as it is: the studio may not delete it or
re-make its stems while a show that is on has it on stage, waiting in its queue or signed up
for, and may again once it has been sung or the show is over."""

import threading

import pytest

import backend.main as main_mod
from backend import realignment
from backend.services import show_night


@pytest.fixture
def song():
    """A finished song in the library, and one beside it that no show has asked for."""
    main_mod.projects["song1"] = {"id": "song1", "status": "ready", "title": "Neon Skyline"}
    main_mod.projects["other"] = {"id": "other", "status": "ready", "title": "Paper Boats"}
    return main_mod.projects["song1"]


def _entry(entry_id: str, singer: str, status: str = "waiting", project: str = "song1") -> dict:
    source = {"kind": "library", "projectId": project, "title": "Neon Skyline", "artist": "Ch"}
    return {"id": entry_id, "singer": singer, "status": status, "source": source}


def _host_saves(client, queue: list[dict], rev: int = 0, room: str = "main", **extra):
    """A host screen says it is there and saves its queue, as one does when the night changes."""
    client.post("/api/show/host", json={"host": "bar", "room": room})
    body = {"host": "bar", "rev": rev, "title": "Friday", "turns": True, "queue": queue, **extra}
    saved = client.put("/api/show/night", json={**body, "room": room})
    assert saved.status_code == 200, saved.text
    return saved.json()


# --- Deleting -----------------------------------------------------------------------------


def test_a_song_a_singer_is_waiting_for_cannot_be_deleted(client, song):
    _host_saves(client, [_entry("a", "Dana")])

    refused = client.delete("/api/project/song1")

    assert refused.status_code == 409
    assert refused.json()["detail"] == (
        "A singer is waiting to sing this song at a karaoke night. Delete it when it has been "
        "sung, or take it off the show's queue first."
    )
    assert client.get("/api/project/song1").status_code == 200


def test_the_song_on_stage_cannot_be_deleted(client, song):
    _host_saves(client, [_entry("a", "Dana", "playing"), _entry("b", "Sam")])

    refused = client.delete("/api/project/song1")

    assert refused.status_code == 409
    assert refused.json()["detail"] == (
        "This song is being sung at a karaoke night right now. Delete it when it has been sung."
    )
    assert "song1" in main_mod.projects


def test_a_song_a_guest_signed_up_for_cannot_be_deleted_before_the_host_collects_it(client, song):
    _host_saves(client, [], signup={"open": True})
    source = {"kind": "library", "projectId": "song1", "title": "Neon Skyline"}
    show_night.sign_up("Ana", source, "phone-1")

    assert client.delete("/api/project/song1").status_code == 409


def test_a_song_in_another_room_s_queue_is_kept_too(client, song):
    _host_saves(client, [_entry("a", "Dana")], room="back-room")

    assert client.delete("/api/project/song1").status_code == 409


def test_a_song_is_kept_under_its_track_id_as_well(client, song):
    song["track_id"] = "yt-neon"
    _host_saves(client, [_entry("a", "Dana", project="yt-neon")])

    assert client.delete("/api/project/song1").status_code == 409


def test_a_song_no_show_asked_for_is_deleted_as_before(client, song):
    _host_saves(client, [_entry("a", "Dana")])

    assert client.delete("/api/project/other").status_code == 200
    assert "other" not in main_mod.projects


def test_a_song_can_be_deleted_once_it_has_been_sung(client, song):
    _host_saves(client, [_entry("a", "Dana", "playing")])
    _host_saves(client, [_entry("a", "Dana", "done")], rev=1)

    assert client.delete("/api/project/song1").status_code == 200


def test_a_skipped_song_is_not_kept(client, song):
    _host_saves(client, [_entry("a", "Dana", "skipped")])

    assert client.delete("/api/project/song1").status_code == 200


def test_a_queue_whose_host_screen_was_closed_keeps_nothing(client, song, monkeypatch):
    _host_saves(client, [_entry("a", "Dana")])
    later = show_night.time.time() + show_night.HOST_AWAY_SEC + 1
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    assert client.delete("/api/project/song1").status_code == 200


def test_a_queue_left_on_a_screen_nobody_touches_keeps_nothing(client, song, monkeypatch):
    """The night ended and the host screen stayed open, its last singers still listed."""
    clock = [show_night.time.time()]
    monkeypatch.setattr(show_night.time, "time", lambda: clock[0])
    _host_saves(client, [_entry("a", "Dana")])
    clock[0] += show_night.ACTIVE_AFTER_SEC + 5
    client.post("/api/show/host", json={"host": "bar"})

    assert client.delete("/api/project/song1").status_code == 200


def test_a_queue_nobody_runs_after_a_restart_keeps_nothing(client, song):
    _host_saves(client, [_entry("a", "Dana")])
    show_night.forget_hosts()

    assert client.delete("/api/project/song1").status_code == 200


# --- Re-making the stems ------------------------------------------------------------------


def test_the_stems_of_a_song_a_singer_is_waiting_for_cannot_be_re_made(client, song):
    _host_saves(client, [_entry("a", "Dana")])

    refused = client.post("/api/project/song1/reseparate", json={"quality": "fast"})

    assert refused.status_code == 409
    assert refused.json()["detail"] == (
        "A singer is waiting to sing this song at a karaoke night. Re-make its stems when it "
        "has been sung, or take it off the show's queue first."
    )
    assert "separation_job" not in song


def test_the_stems_of_the_song_on_stage_cannot_be_re_made(client, song):
    _host_saves(client, [_entry("a", "Dana", "playing")])

    refused = client.post("/api/project/song1/reseparate", json={"quality": "fast"})

    assert refused.status_code == 409
    assert refused.json()["detail"] == (
        "This song is being sung at a karaoke night right now. Re-make its stems when it has "
        "been sung."
    )


def test_a_job_already_running_is_still_the_reason_given_first(client, song, monkeypatch):
    song["sync_job"] = {"id": "j1", "status": "running"}
    monkeypatch.setitem(
        main_mod.active_cancellations, realignment.cancel_key("song1"), threading.Event()
    )
    _host_saves(client, [_entry("a", "Dana")])

    refused = client.post("/api/project/song1/reseparate", json={"quality": "fast"})

    assert refused.status_code == 409
    assert refused.json()["detail"] == "Wait for the lyric re-alignment to finish first"
