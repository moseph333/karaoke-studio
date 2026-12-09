"""A singer on hold: called by the host, and not there. The host screen decides it and saves
it with the queue; the server keeps it, tells the phones, leaves the singer out of everybody
else's wait, and carries the phone remote's request for it to the host screen."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import show_wait

PHONE = "phone-0001"


def _source(title="Dancing Queen", duration=200) -> dict:
    return {
        "kind": "youtube",
        "videoId": "aaaaaaaaaa1",
        "title": title,
        "artist": "KaraFun",
        "duration": duration,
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


def _beat(client, **said) -> dict:
    res = client.post("/api/show/host", json={"host": "bar", **said})
    assert res.status_code == 200, res.text
    return res.json()


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in the room, holding the code of a night with sign-up open."""
    saved = _save(client, [], signup={"open": True})
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved["signup"]["code"]
    return phone


def _line(phone, device=PHONE) -> dict:
    return phone.get(f"/api/show/line?device={device}").json()


# --- The night keeps it -----------------------------------------------------------------------


def test_a_hold_is_saved_with_the_queue_and_read_back(client):
    saved = _save(client, [_entry("a", "Ana", hold=True), _entry("b", "Bo")])

    assert [entry.get("hold") for entry in saved["queue"]] == [True, None]
    read = client.get("/api/show/night?host=bar").json()
    assert [entry.get("hold") for entry in read["queue"]] == [True, None]


def test_only_somebody_waiting_is_on_hold(client):
    saved = _save(
        client,
        [
            _entry("a", "Ana", "playing", hold=True),
            _entry("b", "Bo", "done", hold=True),
            _entry("c", "Cy", "skipped", hold=True),
            _entry("d", "Dana", hold=False),
        ],
    )

    assert all("hold" not in entry for entry in saved["queue"])


def test_a_hold_that_is_no_yes_or_no_does_not_fail_the_save(client):
    """The night is the room's: a save never fails over one field of one entry."""
    saved = _save(client, [_entry("a", "Ana", hold={"since": 5}), _entry("b", "Bo")])

    assert [entry["singer"] for entry in saved["queue"]] == ["Ana", "Bo"]
    assert "hold" not in saved["queue"][0]


def test_a_song_sung_by_somebody_who_was_on_hold_is_written_down(client):
    """Starting a held singer ends the hold on the host screen: the history sees a song."""
    _save(client, [_entry("a", "Ana", hold=True)])
    _save(client, [_entry("a", "Ana", "playing")], rev=1)
    _save(client, [_entry("a", "Ana", "done")], rev=2)

    nights = client.get("/api/show/history").json()["nights"]
    assert [night["songs"] for night in nights] == [1]


# --- What the phones are told -------------------------------------------------------------------


def test_the_line_says_who_is_on_hold(client, guest):
    _save(client, [_entry("a", "Ana", hold=True), _entry("b", "Bo")], rev=1)

    waiting = _line(guest)["waiting"]

    assert [(entry["singer"], entry.get("hold")) for entry in waiting] == [
        ("Ana", True),
        ("Bo", None),
    ]


def test_a_singer_on_hold_adds_nothing_to_the_wait_of_those_behind(client, guest):
    signed = guest.post(
        "/api/show/signups", json={"singer": "Cy", "device": PHONE, "source": _source()}
    ).json()["signup"]["id"]
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signed]})
    queue = [
        _entry("p", "Pat", "playing"),
        _entry("a", "Ana", hold=True),
        _entry("b", "Bo"),
        _entry(signed, "Cy"),
    ]
    _save(client, queue, rev=client.get("/api/show/night?host=bar").json()["rev"])
    _beat(
        client, playing=True, status={"entry": "p", "playing": True, "time": 150, "duration": 200}
    )

    own = [entry for entry in _line(guest)["waiting"] if entry["yours"]]

    # The rest of Pat's song and Bo's, each with its changeover: not Ana's
    assert own[0]["wait"] == round(50 + show_wait.BETWEEN_SEC + 200 + show_wait.BETWEEN_SEC)


def test_a_phone_whose_singer_is_on_hold_is_given_no_wait(client, guest):
    signed = guest.post(
        "/api/show/signups", json={"singer": "Ana", "device": PHONE, "source": _source()}
    ).json()["signup"]["id"]
    client.post("/api/show/signups/taken", json={"host": "bar", "ids": [signed]})
    queue = [_entry("p", "Pat", "playing"), _entry(signed, "Ana", hold=True), _entry("b", "Bo")]
    _save(client, queue, rev=client.get("/api/show/night?host=bar").json()["rev"])
    _beat(client, playing=True)

    own = [entry for entry in _line(guest)["waiting"] if entry["yours"]]

    assert own[0]["hold"] is True
    assert "wait" not in own[0]


def test_the_wait_skips_the_singers_on_hold():
    queue = [
        _entry("p", "Pat", "playing"),
        _entry("a", "Ana", hold=True),
        _entry("b", "Bo"),
        _entry("c", "Cy"),
    ]

    waits = show_wait.waits(queue, ("p", 20.0))

    assert waits == {
        "b": round(20 + show_wait.BETWEEN_SEC),
        "c": round(20 + show_wait.BETWEEN_SEC + 200 + show_wait.BETWEEN_SEC),
    }


# --- The phone remote ---------------------------------------------------------------------------


def _send(client, command_id, **fields):
    return client.post("/api/show/remote/commands", json={"id": command_id, **fields})


def test_the_remote_asks_the_host_screen_for_a_hold_and_for_its_end(client):
    _beat(client)

    assert _send(client, "cmd-hold-1", name="hold", entry="a", on=True).status_code == 200
    assert _send(client, "cmd-hold-2", name="hold", entry="a", on=False).status_code == 200

    assert _beat(client)["commands"] == [
        {"id": "cmd-hold-1", "name": "hold", "entry": "a", "on": True},
        {"id": "cmd-hold-2", "name": "hold", "entry": "a", "on": False},
    ]


def test_a_hold_names_its_singer_and_says_which_way(client):
    _beat(client)

    assert _send(client, "cmd-hold-3", name="hold", entry="a").status_code == 422
    assert _send(client, "cmd-hold-4", name="hold", on=True).status_code == 422
