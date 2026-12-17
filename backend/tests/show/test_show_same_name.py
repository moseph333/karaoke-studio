"""Two people with one name in a night. A phone whose name somebody else already sings under
tonight is asked whether that is them (409 with `name_taken`) and nothing is written; the
answer `same: true` goes through. The host is never asked, and another name is never asked."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app

VIDEO = {"kind": "youtube", "videoId": "dQw4w9WgXcQ", "title": "Dancing Queen", "artist": "KaraFun"}
OTHER_VIDEO = {"kind": "youtube", "videoId": "a3vO3thiYV4", "title": "Jolene", "artist": "KaraFun"}
PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"
ASKED = (
    "Somebody else is already singing as Chris tonight. Add something to your name, "
    "like an initial, so the host can tell you apart."
)


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in a room whose host has opened sign-up, three songs to a phone."""
    saved = client.put(
        "/api/show/night",
        json={
            "host": "bar",
            "rev": 0,
            "title": "Friday",
            "queue": [],
            "signup": {"open": True, "limit": 3},
        },
    )
    assert saved.status_code == 200, saved.text
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved.json()["signup"]["code"]
    return phone


def _sign_up(phone, singer="Chris", device=PHONE, same=None, source=VIDEO, request=None):
    body = {"singer": singer, "device": device, "source": source}
    if same is not None:
        body["same"] = same
    if request is not None:
        body["request"] = request
    return phone.post("/api/show/signups", json=body)


def _host_saves(client, rev, queue, **extra):
    saved = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": rev, "title": "Friday", "queue": queue, **extra},
    )
    assert saved.status_code == 200, saved.text
    return saved


def _inbox(client) -> list[dict]:
    return client.get("/api/show/night").json()["inbox"]


def _entry(entry_id, singer, status="waiting", **more):
    return {"id": entry_id, "singer": singer, "status": status, "source": VIDEO, **more}


def test_a_second_phone_under_the_same_name_is_asked(client, guest):
    assert _sign_up(guest, device=PHONE).status_code == 200
    asked = _sign_up(guest, device=OTHER_PHONE, source=OTHER_VIDEO)
    assert asked.status_code == 409
    assert asked.json()["name_taken"] == "Chris"
    assert asked.json()["detail"] == ASKED
    assert len(_inbox(client)) == 1


def test_that_is_me_goes_through_and_is_not_asked_again(client, guest):
    assert _sign_up(guest, device=PHONE).status_code == 200
    assert _sign_up(guest, device=OTHER_PHONE, same=True, source=OTHER_VIDEO).status_code == 200
    assert _sign_up(guest, device=OTHER_PHONE).status_code == 200
    assert len(_inbox(client)) == 3


def test_capitals_and_spacing_do_not_make_another_name(client, guest):
    assert _sign_up(guest, device=PHONE).status_code == 200
    asked = _sign_up(guest, singer="  chris ", device=OTHER_PHONE)
    assert asked.status_code == 409
    assert asked.json()["name_taken"] == "Chris"
    assert len(_inbox(client)) == 1


def test_a_phone_is_never_asked_about_its_own_name(client, guest):
    assert _sign_up(guest, device=PHONE, request="request-0001").status_code == 200
    assert (
        _sign_up(guest, device=PHONE, request="request-0002", source=OTHER_VIDEO).status_code == 200
    )
    assert len(_inbox(client)) == 2


def test_a_singer_the_host_typed_holds_the_name(client, guest):
    _host_saves(client, 1, [_entry("h1", "Chris")])
    asked = _sign_up(guest)
    assert asked.status_code == 409
    assert asked.json()["name_taken"] == "Chris"
    assert _inbox(client) == []


def test_a_duet_partner_holds_the_name(client, guest):
    _host_saves(client, 1, [_entry("h1", "Dana", partners=["Chris"])])
    assert _sign_up(guest).status_code == 409


def test_a_singer_who_sang_and_was_cleared_still_holds_the_name(client, guest):
    _host_saves(client, 1, [_entry("h1", "Chris")])
    _host_saves(client, 2, [_entry("h1", "Chris", status="done")])
    _host_saves(client, 3, [])
    asked = _sign_up(guest)
    assert asked.status_code == 409
    assert asked.json()["name_taken"] == "Chris"


def test_a_phone_is_not_asked_about_a_name_only_its_own_cleared_song_holds(client, guest):
    signup = _sign_up(guest, device=PHONE).json()["signup"]["id"]
    # The host collects the sign-up, so the night knows whose phone it came from
    _host_saves(client, 1, [_entry(signup, "Chris")])
    taken = client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signup]})
    assert taken.status_code == 200, taken.text
    # Nothing of the phone's is waiting in the inbox any more: only the history knows it
    assert _inbox(client) == []
    _host_saves(client, 2, [_entry(signup, "Chris", status="done")])
    _host_saves(client, 3, [])

    # Its own song is the only one that held the name: no question for that phone
    assert _sign_up(guest, device=PHONE, source=OTHER_VIDEO).status_code == 200
    # Another phone is asked, as for any singer who sang and was cleared
    asked = _sign_up(guest, device=OTHER_PHONE)
    assert asked.status_code == 409
    assert asked.json()["name_taken"] == "Chris"


def test_another_name_is_not_asked(client, guest):
    assert _sign_up(guest, device=PHONE).status_code == 200
    assert _sign_up(guest, singer="Chris B", device=OTHER_PHONE).status_code == 200


def test_a_new_night_forgets_the_name(client, guest):
    assert _sign_up(guest, device=PHONE).status_code == 200
    night = client.get("/api/show/night").json()
    _host_saves(client, night["rev"], [], new_night=True, signup={"open": True})
    assert _sign_up(guest, device=OTHER_PHONE).status_code == 200


def test_the_question_comes_after_every_other_refusal(client, guest):
    night = client.get("/api/show/night").json()
    _host_saves(client, night["rev"], [], signup={"open": True, "limit": 1})
    assert _sign_up(guest, singer="Bo", device=OTHER_PHONE).status_code == 200
    assert _sign_up(guest, device=PHONE).status_code == 200
    refused = _sign_up(guest, device=OTHER_PHONE, source=OTHER_VIDEO)
    assert refused.status_code == 409
    assert "name_taken" not in refused.json()


def test_anything_but_true_is_not_that_is_me(client, guest):
    assert _sign_up(guest, device=PHONE).status_code == 200
    asked = _sign_up(guest, device=OTHER_PHONE, same="yes")
    assert asked.status_code == 409
    assert asked.json()["name_taken"] == "Chris"
