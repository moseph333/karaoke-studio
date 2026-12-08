"""A guest takes a sign-up back from their phone. One the host has not collected is gone at
once. One that is in the queue is the host's to take off: the server tells the host screen,
which sets the singer aside and says it has; the queue itself is never changed by a guest."""

import errno

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.project_store import SAVE_FAILED_DETAIL
from backend.routers import show as show_router
from backend.services import show_files, show_night

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "KaraFun"}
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


def _sign_up(phone, singer="Dana", device=PHONE, title="Dancing Queen") -> str:
    body = {"singer": singer, "device": device, "source": {**VIDEO, "title": title}}
    res = phone.post("/api/show/signups", json=body)
    assert res.status_code == 200, res.text
    return res.json()["signup"]["id"]


def _take_back(phone, signup_id, device=PHONE):
    return phone.delete(f"/api/show/signups/{signup_id}?device={device}")


def _night(client) -> dict:
    return client.get("/api/show/night?host=bar").json()


def _beat(client) -> dict:
    return client.post("/api/show/host", json={"host": "bar"}).json()


def _line(phone, device=PHONE) -> dict:
    return phone.get(f"/api/show/line?device={device}").json()


def _collect(client, *ids, status="waiting") -> list[dict]:
    """The host screen puts these sign-ups in its queue and says it has."""
    night = _night(client)
    queue = night["queue"] + [
        {"id": s["id"], "singer": s["singer"], "status": status, "source": s["source"]}
        for s in night["inbox"]
        if s["id"] in ids
    ]
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": night["rev"], "title": "Friday", "queue": queue},
    )
    assert saved.status_code == 200, saved.text
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": list(ids)})
    return queue


# --- Before the host has it -----------------------------------------------------------------


def test_the_phone_is_given_the_id_its_own_song_is_taken_back_by(guest):
    signup = _sign_up(guest)

    assert _line(guest)["pending"] == [{"id": signup, "singer": "Dana", "title": "Dancing Queen"}]
    assert _line(guest, OTHER_PHONE)["pending"] == []


def test_a_sign_up_the_host_has_not_collected_is_gone_at_once(client, guest):
    signup = _sign_up(guest)
    kept = _sign_up(guest, title="Jolene")

    res = _take_back(guest, signup)

    assert res.status_code == 200, res.text
    assert [p["id"] for p in res.json()["line"]["pending"]] == [kept]
    assert [s["id"] for s in _night(client)["inbox"]] == [kept]
    assert _night(client)["queue"] == []


def test_the_host_is_told_of_it_all_the_same(client, guest):
    """A host screen that added the sign-up just before learning it was gone takes it off."""
    signup = _sign_up(guest)

    _take_back(guest, signup)

    beat = _beat(client)
    assert beat["inbox"] == []
    assert beat["cancels"] == [signup]
    # Until the host screen says it has heard
    client.post("/api/show/signups/taken", json={"host": "bar", "heard": [signup]})
    assert _beat(client)["cancels"] == []


def test_a_song_taken_back_makes_room_for_another(guest):
    ids = [_sign_up(guest) for _ in range(show_night.WAITING_PER_DEVICE)]
    body = {"singer": "Dana", "device": PHONE, "source": VIDEO}
    assert guest.post("/api/show/signups", json=body).status_code == 409

    _take_back(guest, ids[0])

    assert guest.post("/api/show/signups", json=body).status_code == 200


# --- Once it is in the queue ----------------------------------------------------------------


def test_a_song_in_the_queue_stays_there_until_the_host_takes_it_off(client, guest):
    signup = _sign_up(guest)
    queue = _collect(client, signup)
    assert _line(guest)["waiting"] == [
        {"singer": "Dana", "title": "Dancing Queen", "yours": True, "id": signup, "leaving": False}
    ]

    res = _take_back(guest, signup)

    assert res.status_code == 200, res.text
    assert res.json()["line"]["waiting"] == [
        {"singer": "Dana", "title": "Dancing Queen", "yours": True, "id": signup, "leaving": True}
    ]
    # The queue is the host's: the server has not touched it, only said what the singer wants
    assert _night(client)["queue"] == queue
    assert _beat(client)["cancels"] == [signup]


def test_the_host_screen_sets_the_singer_aside_and_says_it_has_heard(client, guest):
    signup = _sign_up(guest)
    queue = _collect(client, signup)
    _take_back(guest, signup)

    queue[0]["status"] = "skipped"
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": _night(client)["rev"], "title": "Friday", "queue": queue},
    )
    client.post("/api/show/signups/taken", json={"host": "bar", "heard": [signup]})

    assert _beat(client)["cancels"] == []
    assert _line(guest)["waiting"] == []


def test_a_host_who_puts_the_singer_back_is_not_told_again(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)
    _take_back(guest, signup)

    # Heard, and the host kept the singer in the line (Undo)
    client.post("/api/show/signups/taken", json={"host": "bar", "heard": [signup]})

    assert _beat(client)["cancels"] == []
    assert _line(guest)["waiting"][0]["leaving"] is False
    # The singer can still take it back, once more
    assert _take_back(guest, signup).status_code == 200
    assert _beat(client)["cancels"] == [signup]


def test_collecting_a_sign_up_does_not_stand_for_hearing_it_was_taken_back(client, guest):
    """The host screen added it in the seconds before it learned it was gone."""
    signup = _sign_up(guest)
    _take_back(guest, signup)

    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup]})

    assert _beat(client)["cancels"] == [signup]


def test_taking_it_back_twice_tells_the_host_once(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)

    assert _take_back(guest, signup).status_code == 200
    assert _take_back(guest, signup).status_code == 200

    assert _beat(client)["cancels"] == [signup]


def test_a_song_being_taken_off_no_longer_counts_against_the_phone(client, guest):
    ids = [_sign_up(guest) for _ in range(show_night.WAITING_PER_DEVICE)]
    _collect(client, *ids)
    body = {"singer": "Dana", "device": PHONE, "source": VIDEO}
    assert guest.post("/api/show/signups", json=body).status_code == 409

    _take_back(guest, ids[1])

    assert guest.post("/api/show/signups", json=body).status_code == 200


def test_a_song_collected_but_not_saved_with_the_queue_yet_is_still_told(client, guest):
    """The host screen says it has a sign-up a moment before it saves its queue."""
    signup = _sign_up(guest)
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup]})

    assert _take_back(guest, signup).status_code == 200

    assert _beat(client)["cancels"] == [signup]


# --- What cannot be taken back --------------------------------------------------------------


def test_the_song_being_sung_cannot_be_taken_back(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup, status="playing")

    res = _take_back(guest, signup)

    assert res.status_code == 409
    assert res.json()["detail"] == show_router.ON_STAGE_DETAIL
    assert _beat(client)["cancels"] == []


@pytest.mark.parametrize("status", ["done", "skipped"])
def test_a_song_that_was_sung_or_taken_off_is_not_there_to_take_back(client, guest, status):
    signup = _sign_up(guest)
    _collect(client, signup, status=status)

    res = _take_back(guest, signup)

    assert res.status_code == 404
    assert res.json()["detail"] == show_router.NOT_THEIRS_DETAIL
    assert _beat(client)["cancels"] == []


def test_another_phone_cannot_take_a_song_back(client, guest):
    waiting = _sign_up(guest)
    queued = _sign_up(guest, title="Jolene")
    _collect(client, queued)

    assert _take_back(guest, waiting, OTHER_PHONE).status_code == 404
    assert _take_back(guest, queued, OTHER_PHONE).status_code == 404

    night = _night(client)
    assert [s["id"] for s in night["inbox"]] == [waiting]
    assert _beat(client)["cancels"] == []
    # And it is never given the id to try with
    assert _line(guest, OTHER_PHONE)["waiting"] == [
        {"singer": "Dana", "title": "Jolene", "yours": False}
    ]


def test_a_singer_the_host_typed_in_cannot_be_taken_off_from_a_phone(client, guest):
    queue = [{"id": "typed", "singer": "Bo", "status": "waiting", "source": VIDEO}]
    client.put("/api/show/night", json={"host": "bar", "rev": 1, "title": "Friday", "queue": queue})

    assert _take_back(guest, "typed").status_code == 404
    assert _beat(client)["cancels"] == []


def test_taking_back_needs_the_code_and_the_phone(client, guest):
    signup = _sign_up(guest)

    assert TestClient(app).delete(f"/api/show/signups/{signup}?device={PHONE}").status_code == 401
    assert guest.delete(f"/api/show/signups/{signup}").status_code == 422
    assert len(_night(client)["inbox"]) == 1


def test_the_code_takes_nothing_back_while_sign_up_is_closed(client, guest):
    signup = _sign_up(guest)
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": _night(client)["rev"], "queue": [], "signup": {"open": False}},
    )

    assert _take_back(guest, signup).status_code == 403


def test_a_phone_may_only_take_back_so_often(guest):
    for _ in range(show_router.TAKE_BACKS_PER_PHONE):
        assert _take_back(guest, "nothing").status_code == 404

    assert _take_back(guest, "nothing").status_code == 429
    assert _take_back(guest, "nothing", OTHER_PHONE).status_code == 404


# --- The night it belongs to ----------------------------------------------------------------


def test_a_new_night_forgets_what_was_taken_back(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)
    _take_back(guest, signup)

    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": _night(client)["rev"], "queue": [], "new_night": True},
    )

    assert _beat(client)["cancels"] == []


def test_what_was_taken_back_is_there_after_a_restart(client, guest):
    signup = _sign_up(guest)
    _collect(client, signup)
    _take_back(guest, signup)

    show_night.forget_hosts()

    assert _beat(client)["cancels"] == [signup]
    assert _line(guest)["waiting"][0]["leaving"] is True


def test_a_full_disk_refuses_it_and_keeps_the_sign_up(client, guest, monkeypatch):
    signup = _sign_up(guest)

    def full(*_args, **_kwargs):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(show_files, "write_text_atomically", full)

    res = _take_back(guest, signup)

    assert res.status_code == 507
    assert res.json()["detail"] == SAVE_FAILED_DETAIL
    assert [s["id"] for s in _night(client)["inbox"]] == [signup]
