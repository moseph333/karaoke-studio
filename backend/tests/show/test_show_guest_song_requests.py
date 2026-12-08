"""A guest asks for a song they could not find, from their phone. It joins the list a host
files to, under the night's name, for the owner to make later. The venue's code is all a
guest holds, so what one phone and one address may ask is limited, and the last places on
the list are kept for the hosts."""

import errno

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.project_store import SAVE_FAILED_DETAIL
from backend.routers import show as show_router
from backend.services import show_files, show_requests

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


def _ask(phone, song, singer="Dana", device=PHONE):
    body = {"song": song, "singer": singer, "device": device}
    return phone.post("/api/show/guest-requests", json=body)


def _requests(client) -> list[dict]:
    return client.get("/api/show/requests").json()["requests"]


def test_a_guests_request_joins_the_list_under_the_nights_name(client, guest):
    res = _ask(guest, "  Total Eclipse   of the Heart ")

    assert res.status_code == 200, res.text
    # The guest is told what was kept and nothing of the list
    assert res.json() == {"song": "Total Eclipse of the Heart", "count": 1}
    (entry,) = _requests(client)
    assert (entry["song"], entry["singers"], entry["show"], entry["count"]) == (
        "Total Eclipse of the Heart",
        ["Dana"],
        "Friday",
        1,
    )


def test_a_request_needs_no_name(client, guest):
    assert _ask(guest, "Jolene", singer="").status_code == 200

    assert _requests(client)[0]["singers"] == []


def test_a_song_the_host_asked_for_is_counted_once_more(client, guest):
    client.post("/api/show/requests", json={"song": "Jolene", "singer": "Bo"})

    res = _ask(guest, "jolene")

    assert res.json() == {"song": "Jolene", "count": 2}
    (entry,) = _requests(client)
    assert entry["singers"] == ["Bo", "Dana"]


def test_a_request_without_a_song_is_refused(client, guest):
    res = _ask(guest, "   ")

    assert res.status_code == 422
    assert res.json()["detail"] == show_router.NO_SONG_DETAIL
    assert _requests(client) == []


def test_asking_needs_the_code(client):
    res = _ask(TestClient(app), "Jolene")

    assert res.status_code == 401
    assert _requests(client) == []


def test_the_code_asks_for_nothing_while_sign_up_is_closed(client, guest):
    client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 1, "title": "Friday", "queue": [], "signup": {"open": False}},
    )

    assert _ask(guest, "Jolene").status_code == 403
    assert _requests(client) == []


def test_the_code_still_does_not_read_or_remove_requests(client, guest):
    client.post("/api/show/requests", json={"song": "Jolene"})
    request_id = _requests(client)[0]["id"]

    assert guest.get("/api/show/requests").status_code == 401
    assert guest.post("/api/show/requests", json={"song": "Halo"}).status_code == 401
    assert guest.delete(f"/api/show/requests/{request_id}").status_code == 401
    assert len(_requests(client)) == 1


def test_a_phone_may_only_ask_so_often(guest):
    for n in range(show_router.REQUESTS_PER_PHONE):
        assert _ask(guest, f"Song {n}").status_code == 200

    assert _ask(guest, "One more").status_code == 429
    # Another phone in the room still can
    assert _ask(guest, "One more", device=OTHER_PHONE).status_code == 200


def test_an_address_may_only_ask_so_often(guest, monkeypatch):
    monkeypatch.setattr(show_router, "REQUESTS_PER_ADDRESS", 3)
    for n in range(3):
        assert _ask(guest, f"Song {n}", device=f"phone-{n:04d}").status_code == 200

    assert _ask(guest, "One more", device="phone-9999").status_code == 429


def test_the_last_places_on_the_list_are_kept_for_the_hosts(client, guest, monkeypatch):
    monkeypatch.setattr(show_requests, "MAX_REQUESTS", 5)
    monkeypatch.setattr(show_requests, "GUEST_RESERVE", 2)
    for n in range(3):
        assert _ask(guest, f"Song {n}", device=f"phone-{n:04d}").status_code == 200

    full = _ask(guest, "Song 3", device="phone-0003")

    assert full.status_code == 409
    assert full.json()["detail"] == show_router.GUESTS_FULL_DETAIL
    # A song already on it is still counted, and the host still has room
    assert _ask(guest, "song 0", device="phone-0004").json() == {"song": "Song 0", "count": 2}
    assert client.post("/api/show/requests", json={"song": "The host's"}).status_code == 200
    assert len(_requests(client)) == 4


def test_a_full_disk_refuses_the_request(client, guest, monkeypatch):
    def full(*_args, **_kwargs):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(show_files, "write_text_atomically", full)

    res = _ask(guest, "Jolene")

    assert res.status_code == 507
    assert res.json()["detail"] == SAVE_FAILED_DETAIL
    assert _requests(client) == []
