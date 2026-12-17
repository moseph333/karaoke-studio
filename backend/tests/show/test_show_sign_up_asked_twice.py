"""A sign-up asked for twice is one sign-up. A phone names each sign-up it asks for
(`request`), so a guest whose answer was lost on the venue's wifi, and who presses again,
is in the line once and still has the rest of their share of songs."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import show_night

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "KaraFun"}
OTHER_VIDEO = {"kind": "youtube", "videoId": "a3vO3thiYV4", "title": "Jolene", "artist": "KaraFun"}
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"
ASKED = "request-0001"


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in a room whose host has opened sign-up, one song to a phone."""
    saved = client.put(
        "/api/show/night",
        json={
            "host": "bar",
            "rev": 0,
            "title": "Friday",
            "queue": [],
            "signup": {"open": True, "limit": 1},
        },
    )
    assert saved.status_code == 200, saved.text
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]
    return phone


def _sign_up(phone, request=ASKED, device=PHONE, source=VIDEO, singer="Dana"):
    body = {"singer": singer, "device": device, "source": source}
    if request is not None:
        body["request"] = request
    return phone.post("/api/show/signups", json=body)


def _inbox(client) -> list[dict]:
    return client.get("/api/show/night").json()["inbox"]


def test_the_same_request_sent_again_answers_the_same_sign_up(client, guest):
    first = _sign_up(guest)
    again = _sign_up(guest)

    assert first.status_code == 200, first.text
    # Not "you have as many songs as one phone can have": the song it has is this one
    assert again.status_code == 200, again.text
    assert again.json()["signup"] == first.json()["signup"]
    assert [s["title"] for s in again.json()["line"]["pending"]] == ["Dancing Queen"]
    assert len(_inbox(client)) == 1


def test_another_request_is_another_sign_up_and_counts_against_the_phone(client, guest):
    assert _sign_up(guest).status_code == 200

    assert _sign_up(guest, request="request-0002", source=OTHER_VIDEO).status_code == 409
    assert len(_inbox(client)) == 1


def test_a_sign_up_without_a_request_is_never_taken_for_an_earlier_one(client, guest):
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 1, "title": "Friday", "queue": [], "signup": {"limit": 3}},
    )
    assert _sign_up(guest, request=None).status_code == 200
    assert _sign_up(guest, request=None).status_code == 200

    assert len(_inbox(client)) == 2


def test_another_phone_with_the_same_request_signs_up_for_itself(client, guest):
    assert _sign_up(guest).status_code == 200
    assert _sign_up(guest, device=OTHER_PHONE, singer="Dee").status_code == 200

    assert sorted(s["device"] for s in _inbox(client)) == [PHONE, OTHER_PHONE]


def test_it_is_still_the_same_sign_up_once_the_host_has_added_it(client, guest):
    signup = _sign_up(guest).json()["signup"]
    night = client.get("/api/show/night").json()
    entry = {**night["inbox"][0], "status": "waiting"}
    queue = [{key: entry[key] for key in ("id", "singer", "status", "source")}]
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": night["rev"], "title": "Friday", "queue": queue},
    )
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup["id"]]})

    again = _sign_up(guest)

    assert again.status_code == 200, again.text
    assert again.json()["signup"]["id"] == signup["id"]
    assert again.json()["line"]["pending"] == []
    assert [e["id"] for e in again.json()["line"]["waiting"]] == [signup["id"]]
    assert _inbox(client) == []


def test_a_sign_up_taken_back_can_be_asked_for_again_under_the_same_request(client, guest):
    signup = _sign_up(guest).json()["signup"]
    taken = guest.delete(f"/api/show/signups/{signup['id']}", params={"device": PHONE})
    assert taken.status_code == 200, taken.text

    again = _sign_up(guest)

    assert again.status_code == 200, again.text
    assert again.json()["signup"]["id"] != signup["id"]
    assert len(_inbox(client)) == 1


def test_a_request_is_not_a_way_in_once_sign_up_is_closed(client, guest):
    assert _sign_up(guest).status_code == 200
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 1, "title": "Friday", "queue": [], "signup": {"open": False}},
    )

    assert _sign_up(guest).status_code in (401, 403)


def test_a_request_too_short_to_tell_two_sign_ups_apart_is_refused(guest):
    assert _sign_up(guest, request="1").status_code == 422


def test_only_so_many_requests_are_remembered(client, guest, monkeypatch):
    monkeypatch.setattr(show_night, "ASKED_FOR_MAX", 2)
    for number in range(4):
        phone = f"phone-10{number:02d}"
        sent = _sign_up(
            guest, device=phone, request=f"request-10{number:02d}", singer=f"Dana {number}"
        )
        assert sent.status_code == 200

    assert len(show_night._asked_for) == 2
