"""What a guest does with the place they hold in the line, from their phone: sing another
song in it, let the singer behind them go first, and read roughly how long the wait is.

As with a song taken back, the queue is the host's: the server says what the singer asked
for, the host screen does it to its own queue and says it has."""

import json

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.routers import show as show_router
from backend.services import show_night, show_remote, show_wait

DANCING_QUEEN = {
    "kind": "youtube",
    "videoId": "aaaaaaaaaa1",
    "title": "Dancing Queen",
    "artist": "KaraFun",
    "duration": 230,
}
JOLENE = {
    "kind": "youtube",
    "videoId": "aaaaaaaaaa2",
    "title": "Jolene",
    "artist": "Sing King",
    "duration": 160,
}
WATERLOO = {
    "kind": "youtube",
    "videoId": "aaaaaaaaaa3",
    "title": "Waterloo",
    "artist": "KaraFun",
    "duration": 170,
}
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in the room, holding the code of a night with sign-up open."""
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    )
    assert saved.status_code == 200, saved.text
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]
    return phone


def _sign_up(phone, singer="Dana", device=PHONE, source=DANCING_QUEEN) -> str:
    res = phone.post(
        "/api/show/signups", json={"singer": singer, "device": device, "source": source}
    )
    assert res.status_code == 200, res.text
    return res.json()["signup"]["id"]


def _change(phone, signup_id, source=JOLENE, device=PHONE):
    return phone.put(f"/api/show/signups/{signup_id}", json={"device": device, "source": source})


def _later(phone, signup_id, device=PHONE):
    return phone.post(f"/api/show/signups/{signup_id}/later", json={"device": device})


def _night(client) -> dict:
    return client.get("/api/show/night?host=bar").json()


def _beat(client, **said) -> dict:
    return client.post("/api/show/host", json={"host": "bar", **said}).json()


def _line(phone, device=PHONE) -> dict:
    return phone.get(f"/api/show/line?device={device}").json()


def _save(client, queue) -> None:
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": _night(client)["rev"], "title": "Friday", "queue": queue},
    )
    assert saved.status_code == 200, saved.text


def _collect(client, *ids, status="waiting") -> list[dict]:
    """The host screen puts these sign-ups in its queue and says it has."""
    night = _night(client)
    by_id = {s["id"]: s for s in night["inbox"]}
    queue = night["queue"] + [
        {
            "id": by_id[i]["id"],
            "singer": by_id[i]["singer"],
            "status": status,
            "source": by_id[i]["source"],
        }
        for i in ids
    ]
    _save(client, queue)
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": list(ids)})
    return queue


def _heard(client, *ids) -> None:
    client.post("/api/show/signups/taken", json={"host": "bar", "heard": list(ids)})


def _own(phone, device=PHONE) -> list[dict]:
    return [entry for entry in _line(phone, device)["waiting"] if entry["yours"]]


# --- Another song: before the host has the sign-up ------------------------------------------


def test_a_sign_up_the_host_has_not_collected_gets_its_new_song_at_once(client, guest):
    signup = _sign_up(guest)

    res = _change(guest, signup)

    assert res.status_code == 200, res.text
    assert res.json()["line"]["pending"] == [{"id": signup, "singer": "Dana", "title": "Jolene"}]
    inbox = _night(client)["inbox"]
    assert [(s["id"], s["source"]["videoId"]) for s in inbox] == [(signup, "aaaaaaaaaa2")]


def test_the_host_is_told_of_that_song_all_the_same(client, guest):
    """A host screen that added the sign-up just before learning of the new song changes it."""
    signup = _sign_up(guest)

    _change(guest, signup)

    changes = _beat(client)["changes"]
    assert [(c["entry"], c["kind"], c["source"]["title"]) for c in changes] == [
        (signup, "song", "Jolene")
    ]
    _heard(client, changes[0]["id"])
    assert _beat(client)["changes"] == []


# --- Another song: once it is in the queue --------------------------------------------------


def test_a_song_in_the_queue_keeps_its_song_until_the_host_screen_changes_it(client, guest):
    signup = _sign_up(guest)
    queue = _collect(client, signup)

    res = _change(guest, signup)

    assert res.status_code == 200, res.text
    assert res.json()["line"]["waiting"] == [
        {
            "singer": "Dana",
            "title": "Dancing Queen",
            "yours": True,
            "id": signup,
            "leaving": False,
            "changing": "Jolene",
        }
    ]
    # The queue is the host's: the server has not touched it, only said what the singer wants
    assert _night(client)["queue"] == queue
    change = _beat(client)["changes"][0]
    assert change["entry"] == signup
    assert change["kind"] == "song"
    assert change["source"]["videoId"] == "aaaaaaaaaa2"
    assert change["source"]["duration"] == 160


def test_nobody_else_is_shown_what_a_song_is_changing_to(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)
    _change(guest, signup)

    assert _line(guest, OTHER_PHONE)["waiting"] == [
        {"singer": "Dana", "title": "Dancing Queen", "yours": False}
    ]


def test_the_host_screen_changes_the_song_and_says_it_has_heard(client, guest):
    signup = _sign_up(guest)
    queue = _collect(client, signup)
    _change(guest, signup)
    change = _beat(client)["changes"][0]

    queue[0]["source"] = change["source"]
    _save(client, queue)
    # Changed on the host screen, which has yet to say so: the phone is not told it is
    # still changing to the song it is already sung to
    assert _own(guest) == [
        {"singer": "Dana", "title": "Jolene", "yours": True, "id": signup, "leaving": False}
    ]
    _heard(client, change["id"])

    assert _beat(client)["changes"] == []
    assert _own(guest)[0]["title"] == "Jolene"


def test_a_host_who_puts_the_old_song_back_is_not_told_again(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)
    _change(guest, signup)

    # Heard, and the host kept the old song (Undo)
    _heard(client, _beat(client)["changes"][0]["id"])

    assert _beat(client)["changes"] == []
    assert _own(guest) == [
        {"singer": "Dana", "title": "Dancing Queen", "yours": True, "id": signup, "leaving": False}
    ]


def test_a_second_change_of_mind_replaces_the_first(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)

    _change(guest, signup, JOLENE)
    _change(guest, signup, WATERLOO)

    assert [c["source"]["title"] for c in _beat(client)["changes"]] == ["Waterloo"]
    assert _own(guest)[0]["changing"] == "Waterloo"


def test_collecting_a_sign_up_does_not_stand_for_hearing_of_its_new_song(client, guest):
    signup = _sign_up(guest)
    _change(guest, signup)

    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup]})

    assert [c["entry"] for c in _beat(client)["changes"]] == [signup]


# --- Another song: what is refused ----------------------------------------------------------


def test_only_the_phone_that_signed_up_changes_the_song(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)

    res = _change(guest, signup, device=OTHER_PHONE)

    assert res.status_code == 404
    assert res.json()["detail"] == "That song is not waiting in the line any more."
    assert _beat(client)["changes"] == []


def test_the_song_being_sung_is_not_changed(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup, status="playing")

    res = _change(guest, signup)

    assert res.status_code == 409
    assert res.json()["detail"] == "That song is on now. Tell the host."


def test_a_song_that_was_sung_or_taken_back_is_not_changed(client, guest):
    sung = _sign_up(guest)
    leaving = _sign_up(guest, source=WATERLOO)
    _collect(client, sung, status="done")
    _collect(client, leaving)
    guest.delete(f"/api/show/signups/{leaving}?device={PHONE}")

    assert _change(guest, sung).status_code == 404
    assert _change(guest, leaving).status_code == 404
    assert _change(guest, "never-was").status_code == 404


def test_a_song_the_venue_does_not_take_is_refused(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)
    client.post("/api/show/blocklist", json={"kind": "song", "words": "Jolene"})

    res = _change(guest, signup)

    assert res.status_code == 409
    assert res.json()["detail"] == "This venue does not take “Jolene”. Pick another song."
    assert _beat(client)["changes"] == []


def test_a_library_song_that_is_gone_is_refused(client, guest):
    signup = _sign_up(guest)

    res = _change(guest, signup, {"kind": "library", "projectId": "no-such-song", "title": "X"})

    assert res.status_code == 404
    assert _night(client)["inbox"][0]["source"]["title"] == "Dancing Queen"


def test_the_code_changes_nothing_while_sign_up_is_closed(client, guest):
    signup = _sign_up(guest)
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": _night(client)["rev"], "queue": [], "signup": {"open": False}},
    )

    assert _change(guest, signup).status_code == 403
    assert _later(guest, signup).status_code == 403


def test_a_phone_may_only_change_so_often(guest):
    for _ in range(show_router.CHANGES_PER_PHONE):
        assert _later(guest, "nothing").status_code == 404

    assert _later(guest, "nothing").status_code == 429
    assert _change(guest, "nothing").status_code == 429
    assert _later(guest, "nothing", OTHER_PHONE).status_code == 404


# --- A place later --------------------------------------------------------------------------


def test_a_singer_lets_the_one_behind_them_go_first(client, guest):
    mine = _sign_up(guest)
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    queue = _collect(client, mine, theirs)

    res = _later(guest, mine)

    assert res.status_code == 200, res.text
    assert res.json()["line"]["waiting"][0] == {
        "singer": "Dana",
        "title": "Dancing Queen",
        "yours": True,
        "id": mine,
        "leaving": False,
        "later": True,
    }
    # Moved by the host screen, not here
    assert _night(client)["queue"] == queue
    changes = _beat(client)["changes"]
    assert [(c["entry"], c["kind"]) for c in changes] == [(mine, "later")]
    assert "source" not in changes[0]


def test_the_host_screen_moves_the_singer_and_says_it_has_heard(client, guest):
    mine = _sign_up(guest)
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    queue = _collect(client, mine, theirs)
    _later(guest, mine)

    _save(client, [queue[1], queue[0]])
    _heard(client, _beat(client)["changes"][0]["id"])

    assert _beat(client)["changes"] == []
    assert [(e["singer"], e.get("later")) for e in _line(guest)["waiting"]] == [
        ("Sam", None),
        ("Dana", None),
    ]


def test_asking_twice_moves_the_singer_once(client, guest):
    mine = _sign_up(guest)
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    _collect(client, mine, theirs)

    assert _later(guest, mine).status_code == 200
    assert _later(guest, mine).status_code == 200

    assert len(_beat(client)["changes"]) == 1


def test_the_last_in_the_line_has_nobody_to_let_go_first(client, guest):
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    mine = _sign_up(guest)
    _collect(client, theirs, mine)

    res = _later(guest, mine)

    assert res.status_code == 409
    assert res.json()["detail"] == "Nobody is waiting behind you."
    assert _beat(client)["changes"] == []


def test_a_sign_up_the_host_has_not_collected_holds_no_place_to_give_up(guest):
    signup = _sign_up(guest)

    assert _later(guest, signup).status_code == 404


def test_only_the_phone_that_signed_up_moves_the_song(client, guest):
    mine = _sign_up(guest)
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    _collect(client, mine, theirs)

    assert _later(guest, mine, OTHER_PHONE).status_code == 404
    assert _beat(client)["changes"] == []


def test_the_song_being_sung_is_not_moved(client, guest):
    mine = _sign_up(guest)
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    _collect(client, mine, status="playing")
    _collect(client, theirs)

    assert _later(guest, mine).status_code == 409


# --- The night the changes belong to --------------------------------------------------------


def test_a_new_night_forgets_what_singers_asked_for(client, guest):
    mine = _sign_up(guest)
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    _collect(client, mine, theirs)
    _change(guest, mine, WATERLOO)
    _later(guest, mine)
    assert len(_beat(client)["changes"]) == 2

    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": _night(client)["rev"], "queue": [], "new_night": True},
    )

    assert _beat(client)["changes"] == []


def test_what_singers_asked_for_outlasts_a_restart(client, guest):
    mine = _sign_up(guest)
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    _collect(client, mine, theirs)
    _change(guest, mine, WATERLOO)
    _later(guest, mine)

    show_night.forget_hosts()

    assert [(c["entry"], c["kind"]) for c in _beat(client)["changes"]] == [
        (mine, "song"),
        (mine, "later"),
    ]


def test_a_stored_change_that_is_not_one_is_dropped(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)
    path = show_night.state_file()
    stored = json.loads(path.read_text(encoding="utf-8"))
    stored["rooms"]["main"]["changes"] = [
        {"id": "c1", "entry": signup, "kind": "later"},
        {"id": "c2", "entry": signup, "kind": "song"},
        {"id": "c3", "entry": signup, "kind": "shuffle"},
        "nonsense",
    ]
    path.write_text(json.dumps(stored), encoding="utf-8")
    show_night.forget_hosts()

    assert [c["id"] for c in _beat(client)["changes"]] == ["c1"]


# --- How long the wait is -------------------------------------------------------------------


def _three_in_line(client, guest) -> tuple[str, str, str]:
    """Sam is on, Jo waits, then this phone's song."""
    on = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    ahead = _sign_up(guest, "Jo", OTHER_PHONE, WATERLOO)
    mine = _sign_up(guest)
    _collect(client, on, status="playing")
    _collect(client, ahead, mine)
    return on, ahead, mine


def test_the_wait_is_the_rest_of_the_song_on_stage_and_the_songs_ahead(client, guest):
    on, _ahead, mine = _three_in_line(client, guest)
    status = {"entry": on, "playing": False, "time": 60, "duration": 160}
    _beat(client, playing=True, status=status)

    own = _own(guest)

    # 100 s of Jolene are left, then Waterloo (170 s), with a changeover after each
    assert [entry["id"] for entry in own] == [mine]
    assert own[0]["wait"] == round(100 + show_wait.BETWEEN_SEC + 170 + show_wait.BETWEEN_SEC)


def test_only_the_phones_own_songs_are_given_a_wait(client, guest):
    on, _ahead, _mine = _three_in_line(client, guest)
    _beat(client, playing=True, status={"entry": on, "time": 60, "duration": 160})

    line = _line(guest)

    assert [("wait" in entry) for entry in line["waiting"]] == [False, True]
    assert all("wait" not in entry for entry in _line(guest, "phone-0003")["waiting"])


def test_half_the_song_on_stage_counts_when_the_host_screen_has_not_said_where_it_is(client, guest):
    _three_in_line(client, guest)
    _beat(client, playing=True)

    assert _own(guest)[0]["wait"] == round(80 + show_wait.BETWEEN_SEC + 170 + show_wait.BETWEEN_SEC)


def test_what_the_host_screen_said_of_another_song_is_not_counted(client, guest):
    _three_in_line(client, guest)
    _beat(client, playing=True, status={"entry": "another", "time": 150, "duration": 160})

    assert _own(guest)[0]["wait"] == round(80 + show_wait.BETWEEN_SEC + 170 + show_wait.BETWEEN_SEC)


def test_no_wait_is_guessed_for_a_line_nobody_is_singing_through(client, guest):
    mine = _sign_up(guest)
    _collect(client, mine)
    _beat(client)

    assert _own(guest) == [
        {"singer": "Dana", "title": "Dancing Queen", "yours": True, "id": mine, "leaving": False}
    ]


def test_the_wait_is_still_guessed_between_two_singers(client, guest):
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    mine = _sign_up(guest)
    _collect(client, theirs, mine)
    _beat(client, playing=True)
    _beat(client, playing=False)

    # Nobody is on: the head of the line is called now, and this phone's song after theirs
    assert _own(guest)[0]["wait"] == round(160 + show_wait.BETWEEN_SEC)


def test_a_song_taken_back_has_no_wait(client, guest):
    _on, _ahead, mine = _three_in_line(client, guest)
    _beat(client, playing=True)

    guest.delete(f"/api/show/signups/{mine}?device={PHONE}")

    assert "wait" not in _own(guest)[0]


def test_reading_the_line_does_not_stand_for_a_remote_being_there(client, guest):
    on, _ahead, _mine = _three_in_line(client, guest)
    status = {"entry": on, "time": 60, "duration": 160}
    _beat(client, playing=True, status=status)

    _line(guest)

    assert _beat(client, playing=True, status=status)["remote"] is False


# --- The rules by themselves ----------------------------------------------------------------


def _entry(entry_id, status, duration=None) -> dict:
    source = {"kind": "youtube", "videoId": "v", "title": "Song"}
    return {
        "id": entry_id,
        "singer": "S",
        "status": status,
        "source": {**source, **({"duration": duration} if duration is not None else {})},
    }


def test_a_song_of_unknown_or_unlikely_length_counts_as_an_ordinary_one():
    assert show_wait.song_sec(_entry("a", "waiting")) == show_wait.SONG_SEC
    assert show_wait.song_sec(_entry("a", "waiting", 36000)) == show_wait.SONG_SEC
    assert show_wait.song_sec(_entry("a", "waiting", 4)) == show_wait.SONG_SEC
    assert show_wait.song_sec(_entry("a", "waiting", True)) == show_wait.SONG_SEC
    assert show_wait.song_sec(_entry("a", "waiting", 201.5)) == 201.5


def test_the_head_of_the_line_waits_for_nothing_while_nobody_is_on():
    queue = [_entry("done", "done", 200), _entry("a", "waiting", 200), _entry("b", "waiting")]

    assert show_wait.waits(queue) == {"a": 0, "b": round(200 + show_wait.BETWEEN_SEC)}


def test_a_song_past_its_end_leaves_only_the_changeover():
    queue = [_entry("on", "playing", 200), _entry("a", "waiting", 200)]

    assert show_wait.waits(queue, ("on", -3.0)) == {"a": round(show_wait.BETWEEN_SEC)}


def test_a_playing_song_has_moved_on_since_the_host_screen_said_where_it_was(monkeypatch):
    show_remote.host_beat(
        "main", "bar", {"entry": "on", "playing": True, "time": 60, "duration": 160}, []
    )
    said_at = show_remote.time.time()
    monkeypatch.setattr(show_remote.time, "time", lambda: said_at + 10)

    entry, left = show_remote.song_left("main", "bar")

    assert entry == "on"
    assert left == pytest.approx(90, abs=0.5)
    # Another screen's word is not this host's, and an old word is nobody's
    assert show_remote.song_left("main", "other") is None
    monkeypatch.setattr(
        show_remote.time, "time", lambda: said_at + show_remote.STATUS_FRESH_SEC + 1
    )
    assert show_remote.song_left("main", "bar") is None


# --- With the room's cheers ----------------------------------------------------------------


def test_the_line_a_change_answers_says_whether_to_cheer_like_any_other(client, guest):
    opener = _sign_up(guest, "Bo", OTHER_PHONE, JOLENE)
    mine = _sign_up(guest)
    theirs = _sign_up(guest, "Sam", OTHER_PHONE, JOLENE)
    queue = _collect(client, opener, mine, theirs)
    queue[0]["status"] = "playing"
    _save(client, queue)
    # The host screen is taking cheers for the singer who is on
    client.post("/api/show/cheers/collect", json={"host": "bar", "room": "main"})

    assert _line(guest)["cheers"] is True
    assert _later(guest, mine).json()["line"]["cheers"] is True
    assert _change(guest, mine, source=JOLENE).json()["line"]["cheers"] is True


# --- Whether the singing has begun --------------------------------------------------------


def test_a_line_nobody_has_sung_through_is_not_moving(client, guest):
    """Doors open, house music on: the first to sign up is first in the line, not "up"."""
    client.post("/api/show/host", json={"host": "bar"})

    assert "moving" not in guest.get(f"/api/show/line?device={PHONE}").json()


def test_the_line_is_moving_while_a_song_is_on_and_for_a_while_after(client, guest, monkeypatch):
    client.post("/api/show/host", json={"host": "bar", "playing": True})
    assert guest.get(f"/api/show/line?device={PHONE}").json()["moving"] is True

    # Between two singers
    client.post("/api/show/host", json={"host": "bar", "playing": False})
    assert guest.get(f"/api/show/line?device={PHONE}").json()["moving"] is True

    # A long break is a night that has yet to start again
    later = show_night.time.time() + show_night.MOVING_AFTER_SONG_SEC + 1
    monkeypatch.setattr(show_night.time, "time", lambda: later)
    assert "moving" not in guest.get(f"/api/show/line?device={PHONE}").json()


def test_a_host_screen_that_misses_a_few_heartbeats_has_not_stopped_the_night(
    client, guest, monkeypatch
):
    client.post("/api/show/host", json={"host": "bar", "playing": True})
    later = show_night.time.time() + show_night.HOST_FRESH_SEC + 5
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    assert guest.get(f"/api/show/line?device={PHONE}").json()["moving"] is True


# --- Whether a host screen is there, as a guest is told -----------------------------------


def test_a_guest_is_told_when_no_host_screen_has_been_heard_from(client, guest, monkeypatch):
    # The night was saved by a host screen, which has since closed
    assert "host_away" not in guest.get(f"/api/show/line?device={PHONE}").json()

    later = show_night.time.time() + show_night.GUEST_HOST_AWAY_SEC + 1
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    assert guest.get(f"/api/show/line?device={PHONE}").json()["host_away"] is True


def test_a_host_screen_that_is_only_late_is_not_said_to_be_gone(client, guest, monkeypatch):
    """host_on goes false after a few missed heartbeats; a covered host window speaks about
    once a minute. Neither is a host who has left."""
    later = show_night.time.time() + show_night.HOST_FRESH_SEC + 30
    monkeypatch.setattr(show_night.time, "time", lambda: later)

    line = guest.get(f"/api/show/line?device={PHONE}").json()

    assert line["host_on"] is False
    assert "host_away" not in line


def test_a_server_that_has_heard_from_no_host_says_so(client, guest):
    show_night.forget_hosts()

    assert guest.get(f"/api/show/line?device={PHONE}").json()["host_away"] is True
