"""A guest's own song on stage. The line tells a phone who is singing; the phone that signed
up for that song is told it is its own (``yours``), so its page can say "You are on" and
does not ask the singer to cheer for themselves. No other phone is told whose it is."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "KaraFun"}
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in a room whose host has opened sign-up."""
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "title": "Friday", "queue": [], "signup": {"open": True}},
    )
    assert saved.status_code == 200, saved.text
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]
    return phone


def _in_the_queue(client, guest, status: str) -> str:
    """Dana signs up from PHONE and the host screen adds her; her entry then has ``status``."""
    signed_up = guest.post(
        "/api/show/signups", json={"singer": "Dana", "device": PHONE, "source": VIDEO}
    )
    signup = signed_up.json()["signup"]
    rev = client.get("/api/show/night?host=bar").json()["rev"]
    entry = {"id": signup["id"], "singer": "Dana", "status": "waiting", "source": VIDEO}
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": rev, "title": "Friday", "queue": [entry]},
    )
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup["id"]]})
    if status != "waiting":
        saved = client.put(
            "/api/show/night",
            json={
                "host": "bar",
                "rev": saved.json()["rev"],
                "title": "Friday",
                "queue": [{**entry, "status": status}],
            },
        )
        assert saved.status_code == 200, saved.text
    return signup["id"]


def _line(guest, device: str) -> dict:
    return guest.get(f"/api/show/line?device={device}").json()


def test_the_phone_that_signed_up_is_told_the_song_on_stage_is_its_own(client, guest):
    _in_the_queue(client, guest, "playing")

    assert _line(guest, PHONE)["now"] == {"singer": "Dana", "title": "Dancing Queen", "yours": True}


def test_no_other_phone_is_told_whose_song_is_on(client, guest):
    _in_the_queue(client, guest, "playing")

    assert _line(guest, OTHER_PHONE)["now"] == {"singer": "Dana", "title": "Dancing Queen"}
    # Nor a page that names no phone at all
    assert guest.get("/api/show/line").json()["now"] == {"singer": "Dana", "title": "Dancing Queen"}


def test_a_song_the_host_typed_in_is_nobodys(client, guest):
    queue = [{"id": "b", "singer": "Bo", "status": "playing", "source": VIDEO}]
    client.put("/api/show/night", json={"host": "bar", "rev": 1, "title": "Friday", "queue": queue})

    assert _line(guest, PHONE)["now"] == {"singer": "Bo", "title": "Dancing Queen"}


def test_it_is_only_said_while_the_song_is_on(client, guest):
    _in_the_queue(client, guest, "waiting")
    assert _line(guest, PHONE)["now"] is None

    signup = _line(guest, PHONE)["waiting"][0]["id"]
    night = client.get("/api/show/night?host=bar").json()
    done = {"id": signup, "singer": "Dana", "status": "done", "source": VIDEO}
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": night["rev"], "title": "Friday", "queue": [done]},
    )
    assert _line(guest, PHONE)["now"] is None
