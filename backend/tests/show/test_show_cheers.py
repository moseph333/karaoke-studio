"""Cheers from the room (``services/show_cheers``): guests tap shapes on their phones while
somebody sings, the host screen collects them for the stage window. A phone is told it may
cheer only while a host screen is collecting; one phone and one room get a share; and
nothing of it is kept."""

import pytest
from fastapi.testclient import TestClient

from backend import config, show_auth, show_join
from backend.main import app
from backend.routers import show as show_router
from backend.services import show_cheers

SHOW = "the-venue-passphrase"
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"
VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "Ch"}


def _night(client, on_stage: bool = True, room: str = "main") -> str:
    """Saves a night with sign-up open (and somebody singing) and answers its code."""
    queue = [
        {"id": "a", "singer": "Bo", "status": "playing" if on_stage else "waiting", "source": VIDEO}
    ]
    saved = client.put(
        "/api/show/night",
        json={
            "host": "bar",
            "room": room,
            "rev": 0,
            "title": "Friday",
            "queue": queue,
            "signup": {"open": True},
        },
    )
    assert saved.status_code == 200, saved.text
    return saved.json()["signup"]["code"]


def _phone(code: str) -> TestClient:
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = code
    return phone


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in a room where somebody is singing."""
    return _phone(_night(client))


@pytest.fixture
def clock(monkeypatch):
    """The time the cheers go by, to be moved by hand."""
    now = [1_700_000_000.0]
    monkeypatch.setattr(show_cheers.time, "time", lambda: now[0])
    return now


def _cheer(phone, cheers: dict, device: str = PHONE):
    return phone.post("/api/show/cheers", json={"device": device, "cheers": cheers})


def _collect(client, host: str = "bar", room: str = "main") -> dict:
    res = client.post("/api/show/cheers/collect", json={"host": host, "room": room})
    assert res.status_code == 200, res.text
    return res.json()["cheers"]


# --- From the phone to the host screen -----------------------------------------------------


def test_cheers_wait_for_the_host_screen_which_takes_them_once(client, guest):
    assert _collect(client) == {}

    res = _cheer(guest, {"heart": 3, "star": 1})

    assert res.status_code == 200, res.text
    assert res.json() == {"taken": 4}
    assert _collect(client) == {"heart": 3, "star": 1}
    # Taken, they are gone: the stage window shows each once
    assert _collect(client) == {}


def test_cheers_from_several_phones_add_up(client, guest):
    _collect(client)

    _cheer(guest, {"fire": 2})
    _cheer(guest, {"fire": 1, "note": 2}, device=OTHER_PHONE)

    assert _collect(client) == {"fire": 3, "note": 2}


def test_a_kind_nobody_offers_and_a_count_that_is_none_are_not_counted(client, guest):
    _collect(client)

    res = _cheer(guest, {"heart": 2, "rocket": 5, "star": -3, "fire": 0})

    assert res.json() == {"taken": 2}
    assert _collect(client) == {"heart": 2}


def test_cheers_sent_while_no_host_screen_collects_are_dropped(client, guest, clock):
    # Nobody has collected yet: the host turned cheers off, or its screen is an older one
    assert _cheer(guest, {"heart": 2}).json() == {"taken": 0}

    _collect(client)
    clock[0] += show_cheers.LISTENING_SEC + 1
    # The host screen stopped collecting: the song is over
    assert _cheer(guest, {"heart": 2}).json() == {"taken": 0}

    assert _collect(client) == {}


def test_a_screen_that_is_not_the_host_collects_nothing_and_opens_nothing(client, guest):
    assert _collect(client, host="laptop") == {}

    # Its asking did not make the room listen
    assert _cheer(guest, {"heart": 1}).json() == {"taken": 0}
    _collect(client)
    _cheer(guest, {"heart": 1})
    assert _collect(client, host="laptop") == {}
    assert _collect(client) == {"heart": 1}


def test_cheers_stay_in_their_room(client, guest):
    side = _phone(_night(client, room="patio"))
    _collect(client)
    _collect(client, room="patio")

    _cheer(guest, {"heart": 1})
    _cheer(side, {"star": 2})

    assert _collect(client) == {"heart": 1}
    assert _collect(client, room="patio") == {"star": 2}


# --- A phone's share, and a room's ---------------------------------------------------------


def test_one_request_brings_no_more_than_a_dozen(client, guest):
    _collect(client)

    assert _cheer(guest, {"heart": 40}).json() == {"taken": show_cheers.PER_SEND}


def test_a_phone_gets_its_share_and_then_waits(client, guest, clock):
    _collect(client)

    taken = [_cheer(guest, {"heart": 10}).json()["taken"] for _ in range(3)]

    assert sum(taken) == show_cheers.PHONE_CHEERS
    assert taken[-1] == 0
    # Another phone is not held to the first one's share
    assert _cheer(guest, {"star": 1}, device=OTHER_PHONE).json() == {"taken": 1}
    # And the first cheers again once its window has passed
    clock[0] += show_cheers.PHONE_WINDOW_SEC
    _collect(client)
    assert _cheer(guest, {"heart": 1}).json() == {"taken": 1}


def test_a_room_keeps_only_so_many_for_one_collection(client, guest, monkeypatch):
    monkeypatch.setattr(show_cheers, "WAITING_MAX", 10)
    _collect(client)

    for phone in range(3):
        _cheer(guest, {"note": 6}, device=f"phone-10{phone:02d}")

    assert _collect(client) == {"note": 10}


def test_an_address_is_held_to_its_share_of_requests(client, guest, monkeypatch):
    monkeypatch.setattr(show_router, "CHEER_SENDS_PER_ADDRESS", 2)
    _collect(client)

    assert [_cheer(guest, {"heart": 1}).status_code for _ in range(3)] == [200, 200, 429]


@pytest.mark.parametrize(
    "body",
    [
        {"cheers": {"heart": 1}},
        {"device": "short", "cheers": {"heart": 1}},
        {"device": PHONE},
        {"device": PHONE, "cheers": {"heart": "many"}},
        {"device": PHONE, "cheers": ["heart"]},
    ],
)
def test_a_cheer_that_is_not_one_is_refused(guest, body):
    assert guest.post("/api/show/cheers", json=body).status_code == 422


# --- What a phone is told ------------------------------------------------------------------


def test_a_phone_is_told_it_may_cheer_only_while_the_host_screen_collects(client, guest, clock):
    line = guest.get(f"/api/show/line?device={PHONE}").json()
    assert line["now"] == {"singer": "Bo", "title": "Dancing Queen"}
    assert line["cheers"] is False

    _collect(client)
    assert guest.get(f"/api/show/line?device={PHONE}").json()["cheers"] is True

    clock[0] += show_cheers.LISTENING_SEC + 1
    assert guest.get(f"/api/show/line?device={PHONE}").json()["cheers"] is False


def test_nobody_is_cheered_while_nobody_sings(client):
    phone = _phone(_night(client, on_stage=False))
    _collect(client)

    assert phone.get(f"/api/show/line?device={PHONE}").json()["cheers"] is False


def test_the_line_a_sign_up_answers_says_whether_to_cheer_too(client, guest):
    _collect(client)

    res = guest.post("/api/show/signups", json={"singer": "Dana", "device": PHONE, "source": VIDEO})

    assert res.status_code == 200, res.text
    assert res.json()["line"]["cheers"] is True


# --- Who may do which ----------------------------------------------------------------------


def test_cheering_needs_the_venues_code(client):
    _night(client)
    stranger = TestClient(app)

    assert stranger.post(
        "/api/show/cheers", json={"device": PHONE, "cheers": {"heart": 1}}
    ).status_code in (401, 403)


def test_a_guests_code_does_not_collect(guest):
    res = guest.post("/api/show/cheers/collect", json={"host": "bar"})

    assert res.status_code in (401, 403)
    assert show_join.allows("POST", "/api/show/cheers") is True
    assert show_join.allows("POST", "/api/show/cheers/collect") is False


def test_a_venues_show_sign_in_collects(monkeypatch):
    monkeypatch.setattr(config, "SHOW_PASSWORD", SHOW)
    venue = TestClient(app)
    token = venue.post("/api/auth/show-login", json={"password": SHOW}).json()["token"]
    venue.headers["X-Show-Token"] = token
    code = _night(venue)
    _collect(venue)

    _cheer(_phone(code), {"heart": 2})

    assert _collect(venue) == {"heart": 2}
    assert show_auth.allows("POST", "/api/show/cheers/collect") is True
    # Cheering is the guests': the venue's sign-in has no use for it
    assert show_auth.allows("POST", "/api/show/cheers") is False


def test_the_kinds_are_the_ones_the_phones_are_given():
    assert show_cheers.KINDS == ("heart", "star", "fire", "note")
    assert show_cheers.PER_SEND == 12
