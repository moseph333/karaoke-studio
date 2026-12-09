"""How many songs one phone may have waiting, which the host sets for the night, and last
call: from a moment the host names, sign-up takes no new songs, while the venue's code keeps
working for everything else (the line, a song taken back or changed). The host screen tells
the server the seconds left; the server counts them by its own clock and tells the phones."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.routers import show as show_router
from backend.services import show_night

PHONE = "phone-0001"
OTHER_PHONE = "phone-0002"


def _source(title="Dancing Queen", video="aaaaaaaaaa1") -> dict:
    return {
        "kind": "youtube",
        "videoId": video,
        "title": title,
        "artist": "KaraFun",
        "duration": 200,
    }


def _rev(client) -> int:
    return client.get("/api/show/night?host=bar").json()["rev"]


def _save(client, queue=(), **more):
    res = client.put(
        "/api/show/night",
        json={
            "host": "bar",
            "rev": more.pop("rev", None) or _rev(client),
            "title": "Friday",
            "queue": list(queue),
            **more,
        },
    )
    assert res.status_code == 200, res.text
    return res.json()


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in the room, holding the code of a night with sign-up open."""
    saved = _save(client, signup={"open": True})
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved["signup"]["code"]
    return phone


def _sign_up(phone, singer="Dana", device=PHONE, **more):
    return phone.post(
        "/api/show/signups",
        json={"singer": singer, "device": device, "source": _source(), **more},
    )


def _line(phone, device=PHONE) -> dict:
    res = phone.get(f"/api/show/line?device={device}")
    assert res.status_code == 200, res.text
    return res.json()


@pytest.fixture
def clock(monkeypatch):
    """The server's clock, which a test moves on."""
    now = {"t": 1_800_000_000.0}
    monkeypatch.setattr(show_night.time, "time", lambda: now["t"])

    def move(seconds: float) -> None:
        now["t"] += seconds

    return move


# --- How many songs one phone may have waiting ------------------------------------------------


def test_a_night_starts_with_three_songs_a_phone(client, guest):
    assert client.get("/api/show/night?host=bar").json()["signup"]["limit"] == 3
    assert _line(guest)["limit"] == 3


def test_the_host_sets_the_limit_and_the_phones_are_told(client, guest):
    saved = _save(client, signup={"limit": 1})

    assert saved["signup"]["limit"] == 1
    assert _line(guest)["limit"] == 1
    # A save that does not speak of it keeps it
    assert _save(client, signup={"auto": True})["signup"]["limit"] == 1
    assert _save(client)["signup"]["limit"] == 1


def test_a_phone_is_held_to_the_limit_the_host_set(client, guest):
    _save(client, signup={"limit": 1})

    assert _sign_up(guest).status_code == 200
    full = _sign_up(guest, singer="Dana again")

    assert full.status_code == 409
    assert full.json()["detail"] == (
        "You have 1 song waiting already. Sign up for another once you have sung one."
    )
    # Another phone has its own
    assert _sign_up(guest, singer="Lee", device=OTHER_PHONE).status_code == 200


def test_a_higher_limit_lets_a_phone_have_more_songs_waiting(client, guest):
    _save(client, signup={"limit": 5})

    answers = [_sign_up(guest, singer=f"Dana {n}").status_code for n in range(6)]

    assert answers == [200, 200, 200, 200, 200, 409]


def test_the_limit_is_held_to_what_a_host_can_set(client):
    assert _save(client, signup={"limit": 0})["signup"]["limit"] == show_night.PHONE_SONGS_MIN
    assert _save(client, signup={"limit": 99})["signup"]["limit"] == show_night.PHONE_SONGS_MAX


def test_a_limit_that_is_no_number_does_not_fail_the_save(client):
    """The night is the room's: a save never fails over one setting."""
    _save(client, signup={"limit": 2})

    for odd in ("4", 2.5, True, None, [3], {"songs": 3}):
        assert _save(client, signup={"limit": odd})["signup"]["limit"] == 2


def test_the_default_refusal_names_three_songs():
    assert show_router.TOO_MANY_DETAIL.startswith("You have 3 songs waiting already.")


# --- Last call --------------------------------------------------------------------------------


def test_a_night_has_no_last_call_until_the_host_calls_it(client, guest):
    assert client.get("/api/show/night?host=bar").json()["signup"]["last_call"] is None
    assert "last_call" not in _line(guest)


def test_last_call_is_counted_down_by_the_servers_clock(client, guest, clock):
    saved = _save(client, signup={"last_call": 600})

    assert saved["signup"]["last_call"] == 600
    assert "closes_at" not in saved["signup"]
    assert _line(guest)["last_call"] == 600

    clock(240)
    assert _line(guest)["last_call"] == 360
    assert client.get("/api/show/night?host=bar").json()["signup"]["last_call"] == 360
    assert client.post("/api/show/host", json={"host": "bar"}).json()["signup"]["last_call"] == 360


def test_phones_sign_up_until_last_call_and_not_after(client, guest, clock):
    _save(client, signup={"last_call": 300})

    assert _sign_up(guest).status_code == 200
    clock(301)
    late = _sign_up(guest, singer="Lee", device=OTHER_PHONE)

    assert late.status_code == 409
    assert late.json()["detail"] == show_router.LAST_CALL_DETAIL
    line = _line(guest)
    # The code still works, and the line is as it was
    assert (line["open"], line["last_call"]) == (True, 0)
    assert [signup["singer"] for signup in line["pending"]] == ["Dana"]


def test_last_call_now_refuses_the_next_sign_up(client, guest):
    _save(client, signup={"last_call": 0})

    assert _sign_up(guest).status_code == 409
    assert _line(guest)["last_call"] == 0


def test_a_song_in_the_line_can_still_be_taken_back_and_changed_after_last_call(client, guest):
    kept = _sign_up(guest).json()["signup"]["id"]
    dropped = _sign_up(guest, singer="Dana again").json()["signup"]["id"]
    _save(client, signup={"last_call": 0})

    changed = guest.put(
        f"/api/show/signups/{kept}",
        json={"device": PHONE, "source": _source("Halo", "aaaaaaaaaa2")},
    )
    taken_back = guest.delete(f"/api/show/signups/{dropped}?device={PHONE}")

    assert changed.status_code == 200, changed.text
    assert taken_back.status_code == 200, taken_back.text
    assert [signup["title"] for signup in _line(guest)["pending"]] == ["Halo"]


def test_the_host_cancels_last_call_and_phones_sign_up_again(client, guest):
    _save(client, signup={"last_call": 0})
    assert _sign_up(guest).status_code == 409

    saved = _save(client, signup={"last_call": -1})

    assert saved["signup"]["last_call"] is None
    assert _sign_up(guest).status_code == 200
    assert "last_call" not in _line(guest)


def test_each_save_tells_the_time_left_again_and_the_latest_stands(client, guest, clock):
    """The host screen's clock is the one the host reads: every save restates it."""
    _save(client, signup={"last_call": 600})
    clock(100)

    saved = _save(client, signup={"last_call": 480})

    assert saved["signup"]["last_call"] == 480


def test_a_save_that_says_nothing_of_last_call_keeps_it(client, guest, clock):
    """A host tab from before last call sends none: the one that was called stands."""
    _save(client, signup={"last_call": 600})
    clock(60)

    assert _save(client, signup={"auto": True})["signup"]["last_call"] == 540
    assert _save(client)["signup"]["last_call"] == 540


def test_closing_or_opening_sign_up_ends_a_last_call(client, guest):
    _save(client, signup={"last_call": 0})

    assert _save(client, signup={"open": False})["signup"]["last_call"] is None
    assert _save(client, signup={"open": True})["signup"]["last_call"] is None
    assert _sign_up(guest).status_code == 200


def test_a_new_night_is_not_at_last_call(client, guest):
    _save(client, signup={"last_call": 0})

    saved = _save(client, signup={"last_call": 0}, new_night=True)

    assert saved["signup"]["last_call"] is None
    assert _sign_up(guest).status_code == 200


def test_a_last_call_is_never_set_further_ahead_than_a_night_is_long(client):
    saved = _save(client, signup={"last_call": 10**9})

    assert saved["signup"]["last_call"] <= show_night.LAST_CALL_MAX_SEC


def test_a_last_call_that_is_no_number_does_not_fail_the_save(client, guest):
    _save(client, signup={"last_call": 600})

    for odd in ("300", True, [5], {"in": 5}):
        saved = _save(client, signup={"last_call": odd})
        assert saved["signup"]["last_call"] is not None

    assert _sign_up(guest).status_code == 200


def test_the_limit_and_last_call_outlast_a_restart(client, guest, clock):
    _save(client, signup={"limit": 2, "last_call": 600})
    clock(100)

    # A server that has just started reads the night from its file
    show_night._rooms.clear()
    show_night.forget_hosts()
    read = client.get("/api/show/night?host=bar").json()["signup"]

    assert (read["limit"], read["last_call"]) == (2, 500)
    assert _line(guest)["last_call"] == 500
