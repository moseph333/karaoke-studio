"""How a phone's sign-up reaches the line in a room nobody has set up. A night at home has no
tickets and a host busy with the room: a new room adds sign-ups to the line by themselves,
and a venue that wants to add each singer itself switches that off. A room that was saved
before keeps what it had."""

import json

from fastapi.testclient import TestClient

from backend.main import app
from backend.services import show_night

PHONE = "phone-0001"


def _save(client, rev: int, **more):
    body = {"host": "bar", "rev": rev, "title": "Friday", "queue": [], **more}
    saved = client.put("/api/show/night", json=body)
    assert saved.status_code == 200, saved.text
    return saved.json()


def _line(code: str) -> dict:
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = code
    return phone.get(f"/api/show/line?device={PHONE}").json()


def _stored_signup(change) -> None:
    """Rewrite the main room's sign-up settings in the file, as an older server left them,
    and have the server read the file again."""
    path = show_night.state_file()
    stored = json.loads(path.read_text(encoding="utf-8"))
    change(stored["rooms"]["main"]["signup"])
    path.write_text(json.dumps(stored), encoding="utf-8")
    show_night.forget_hosts()


def test_a_room_nobody_has_saved_adds_sign_ups_by_themselves(client):
    assert client.get("/api/show/night?host=bar").json()["signup"]["auto"] is True


def test_a_new_rooms_phones_are_not_sent_to_the_host(client):
    night = _save(client, 0, signup={"open": True})

    assert night["signup"]["auto"] is True
    assert _line(night["signup"]["code"])["held"] is False


def test_a_venue_that_adds_each_singer_itself_says_so_and_it_stays(client):
    night = _save(client, 0, signup={"open": True, "auto": False})
    assert night["signup"]["auto"] is False

    # A save that says nothing of it, and a new night, keep the venue's choice
    assert _save(client, 1)["signup"]["auto"] is False
    assert _save(client, 2, new_night=True)["signup"]["auto"] is False
    assert _line(night["signup"]["code"])["held"] is True


def test_a_room_saved_while_sign_ups_waited_for_the_host_keeps_them_waiting(client):
    night = _save(client, 0, signup={"open": True})
    _stored_signup(lambda signup: signup.update(auto=False))

    assert client.get("/api/show/night?host=bar").json()["signup"]["auto"] is False
    assert _line(night["signup"]["code"])["held"] is True


def test_a_stored_room_that_does_not_say_is_one_where_they_waited(client):
    """Every room saved before this was written held its sign-ups: a file that leaves the
    setting out must not hand that venue's sign-ups to the line."""
    night = _save(client, 0, signup={"open": True})
    _stored_signup(lambda signup: signup.pop("auto"))

    assert client.get("/api/show/night?host=bar").json()["signup"]["auto"] is False
    assert _line(night["signup"]["code"])["held"] is True
