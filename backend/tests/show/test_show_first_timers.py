"""A first-timers night: the host's switch among the sign-up settings, kept with the night
and told to a guest's phone, which may then say it is its singer's first time singing here;
and that word, the guest's or the host's, kept on the queue entry it was said of."""

import json

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import show_night

PHONE = "phone-0001"


def _source(title="Shallow", video="aaaaaaaaaa1") -> dict:
    return {
        "kind": "youtube",
        "videoId": video,
        "title": title,
        "artist": "KaraFun",
        "duration": 200,
    }


def _entry(entry_id, singer, status="waiting", **more) -> dict:
    return {"id": entry_id, "singer": singer, "status": status, "source": _source(), **more}


def _save(client, queue, rev=0, **more):
    res = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": rev, "title": "Friday", "queue": queue, **more},
    )
    assert res.status_code == 200, res.text
    return res.json()


def _beat(client) -> dict:
    res = client.post("/api/show/host", json={"host": "bar"})
    assert res.status_code == 200, res.text
    return res.json()


def _stored(room: str = "main") -> dict:
    return json.loads(show_night.state_file().read_text(encoding="utf-8"))["rooms"][room]


def _phone(code: str) -> TestClient:
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = code
    return phone


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in the room, on a first-timers night with sign-up open."""
    saved = _save(client, [], signup={"open": True, "first_timers": True})
    return _phone(saved["signup"]["code"])


def _sign_up(phone, singer="Dana", **more):
    return phone.post(
        "/api/show/signups",
        json={"singer": singer, "device": PHONE, "source": _source(), **more},
    )


# --- The switch -------------------------------------------------------------------------------


def test_a_night_is_no_first_timers_night_until_the_host_says_so(client):
    assert client.get("/api/show/night?host=bar").json()["signup"]["first_timers"] is False


def test_the_switch_is_saved_with_the_night_and_another_computer_finds_it(client):
    saved = _save(client, [], signup={"first_timers": True})

    assert saved["signup"]["first_timers"] is True
    assert _stored()["signup"]["first_timers"] is True
    # Written down: a restart, or another host screen, opens on it
    show_night.forget_hosts()
    assert client.get("/api/show/night?host=laptop").json()["signup"]["first_timers"] is True


def test_the_host_turns_it_off_again(client):
    _save(client, [], signup={"first_timers": True})

    assert _save(client, [], rev=1, signup={"first_timers": False})["signup"]["first_timers"] is (
        False
    )


def test_a_host_screen_from_before_it_leaves_the_switch_alone(client):
    """A tab still open on the older studio saves the sign-up settings without it."""
    _save(client, [], signup={"open": True, "first_timers": True})

    saved = _save(client, [], rev=1, signup={"open": True, "auto": True, "on_stage": False})

    assert saved["signup"]["first_timers"] is True
    assert _save(client, [], rev=2)["signup"]["first_timers"] is True


def test_a_switch_that_is_no_yes_or_no_does_not_fail_the_save(client):
    res = client.put(
        "/api/show/night",
        json={"host": "bar", "rev": 0, "queue": [], "signup": {"first_timers": "tonight"}},
    )

    assert res.status_code in (200, 422)
    assert client.get("/api/show/night?host=bar").json()["signup"]["first_timers"] is False


def test_a_stored_night_from_before_it_is_no_first_timers_night():
    night = show_night._as_night({"signup": {"open": True, "auto": False, "on_stage": True}})

    assert night["signup"]["first_timers"] is False
    assert show_night._as_night({"signup": {"first_timers": "yes"}})["signup"]["first_timers"] is (
        False
    )
    assert show_night._as_night({"signup": {"first_timers": True}})["signup"]["first_timers"]


# --- The word on an entry ---------------------------------------------------------------------


def test_what_was_said_of_a_singer_is_saved_with_the_queue_and_read_back(client):
    saved = _save(
        client,
        [_entry("a", "Ana", first=True), _entry("b", "Bo", first=False), _entry("c", "Cy")],
    )

    assert [entry.get("first") for entry in saved["queue"]] == [True, False, None]
    assert "first" not in saved["queue"][2]
    read = client.get("/api/show/night?host=bar").json()
    assert [entry.get("first") for entry in read["queue"]] == [True, False, None]


def test_a_word_that_is_no_yes_or_no_is_left_out_and_does_not_fail_the_save(client):
    """The night is the room's: a save never fails over one field of one entry."""
    saved = _save(client, [_entry("a", "Ana", first="maybe"), _entry("b", "Bo", first=[1])])

    assert ["first" in entry for entry in saved["queue"]] == [False, False]


def test_the_word_stays_with_a_singer_who_has_sung(client):
    """Whether they are welcomed twice is the host screen's rule; the server keeps what it
    is given."""
    saved = _save(client, [_entry("a", "Ana", "done", first=True)])

    assert saved["queue"][0]["first"] is True


# --- A guest's phone --------------------------------------------------------------------------


def test_the_line_tells_a_phone_whether_it_is_a_first_timers_night(client, guest):
    assert guest.get(f"/api/show/line?device={PHONE}").json()["first_timers"] is True

    _save(client, [], rev=1, signup={"first_timers": False})

    assert guest.get(f"/api/show/line?device={PHONE}").json()["first_timers"] is False


def test_a_phone_says_it_is_its_singers_first_time_and_the_host_is_handed_that(client, guest):
    res = _sign_up(guest, first=True)

    assert res.status_code == 200, res.text
    assert res.json()["line"]["first_timers"] is True
    [waiting] = _beat(client)["inbox"]
    assert (waiting["singer"], waiting["first"]) == ("Dana", True)
    assert _stored()["inbox"][0]["first"] is True


def test_a_phone_that_says_nothing_leaves_no_word(client, guest):
    assert _sign_up(guest).status_code == 200
    assert _sign_up(guest, singer="Eli", first=False).status_code == 200

    assert ["first" in signup for signup in _beat(client)["inbox"]] == [False, False]


def test_only_a_plain_yes_counts(client, guest):
    for said in ("true", 1, ["yes"]):
        assert _sign_up(guest, first=said).status_code == 200, said

        assert "first" not in _beat(client)["inbox"][-1], said


def test_on_any_other_night_a_phones_word_is_not_kept(client):
    """The phone asks only on a first-timers night: one that says so anyway (an old page, or
    somebody trying it on) is signed up like anybody."""
    saved = _save(client, [], signup={"open": True})
    phone = _phone(saved["signup"]["code"])

    res = _sign_up(phone, first=True)

    assert res.status_code == 200, res.text
    assert res.json()["line"]["first_timers"] is False
    assert "first" not in _beat(client)["inbox"][0]
