"""Duets and groups: one song sung by more than one person. The entry names who signed up
(``singer``) and who sings with them (``partners``). The server keeps both with the night,
takes them from a guest's phone and from the phone remote, calls the entry by all its names
where a phone reads the line, and writes the song down for each of its singers: in the
room's history, in a singer's setlist and in the venue's numbers."""

import datetime

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import activity_log, show_singers, show_stats

PHONE = "phone-0001"
# Friday 5 December 2025, 21:00 UTC
FRIDAY_9PM = int(datetime.datetime(2025, 12, 5, 21, 0, tzinfo=datetime.UTC).timestamp())


def _source(title="Shallow", video="aaaaaaaaaa1") -> dict:
    return {
        "kind": "youtube",
        "videoId": video,
        "title": title,
        "artist": "KaraFun",
        "duration": 200,
    }


def _entry(entry_id, singer, status="waiting", **more) -> dict:
    source = more.pop("source", None) or _source()
    return {"id": entry_id, "singer": singer, "status": status, "source": source, **more}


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


def _sing(client, entries) -> None:
    """Each entry waits, then is sung: three saves, as a host screen makes them."""
    rev = client.get("/api/show/night?host=bar").json()["rev"]
    done: list[dict] = []
    for entry in entries:
        rev = _save(client, [*done, {**entry, "status": "waiting"}], rev=rev)["rev"]
        rev = _save(client, [*done, {**entry, "status": "playing"}], rev=rev)["rev"]
        done.append({**entry, "status": "done"})
        rev = _save(client, done, rev=rev)["rev"]


@pytest.fixture
def guest(client) -> TestClient:
    """A phone in the room, holding the code of a night with sign-up open."""
    saved = _save(client, [], signup={"open": True})
    phone = TestClient(app)
    phone.headers["X-Join-Code"] = saved["signup"]["code"]
    return phone


# --- The names --------------------------------------------------------------------------------


def test_partners_are_names_each_once_and_never_the_singers_own():
    clean = show_singers.clean_partners

    assert clean(["Sam", "  Lee  Ann ", "sam", "DANA", "", 7, None], "Dana") == ["Sam", "Lee Ann"]
    assert clean("Sam", "Dana") == []
    assert clean(None, "Dana") == []
    assert len(clean(["A", "B", "C", "D", "E"], "Dana")) == show_singers.PARTNERS_MAX


def test_an_entry_is_called_by_all_its_names():
    assert show_singers.billed({"singer": "Dana"}) == "Dana"
    assert show_singers.billed({"singer": "Dana", "partners": ["Sam"]}) == "Dana & Sam"
    assert show_singers.billed({"singer": "Dana", "partners": ["Sam", "Lee"]}) == "Dana, Sam & Lee"
    assert show_singers.singers_of({"singer": "Dana", "partners": ["Sam", "dana"]}) == [
        "Dana",
        "Sam",
    ]


# --- The night keeps them ---------------------------------------------------------------------


def test_partners_are_saved_with_the_queue_and_read_back(client):
    saved = _save(client, [_entry("a", "Dana", partners=["Sam"]), _entry("b", "Bo")])

    assert saved["queue"][0]["partners"] == ["Sam"]
    assert "partners" not in saved["queue"][1]
    read = client.get("/api/show/night?host=bar").json()
    assert read["queue"][0]["partners"] == ["Sam"]


def test_partners_that_are_no_names_do_not_fail_the_save(client):
    """The night is the room's: a save never fails over one field of one entry."""
    saved = _save(
        client,
        [
            _entry("a", "Dana", partners={"with": "Sam"}),
            _entry("b", "Bo", partners=["bo", " ", 3]),
            _entry("c", "Cy", partners=["Lee", "lee", "Mo"]),
        ],
    )

    assert [entry.get("partners") for entry in saved["queue"]] == [None, None, ["Lee", "Mo"]]


# --- A guest's phone --------------------------------------------------------------------------


def test_a_phone_signs_up_a_duet_and_the_host_is_handed_both_names(client, guest):
    res = guest.post(
        "/api/show/signups",
        json={"singer": "Dana", "partners": ["Sam", "dana"], "device": PHONE, "source": _source()},
    )

    assert res.status_code == 200, res.text
    assert res.json()["signup"]["singer"] == "Dana & Sam"
    assert [s["singer"] for s in res.json()["line"]["pending"]] == ["Dana & Sam"]
    [waiting] = _beat(client)["inbox"]
    assert (waiting["singer"], waiting["partners"]) == ("Dana", ["Sam"])


def test_a_phone_signing_up_alone_leaves_no_partners(client, guest):
    res = guest.post(
        "/api/show/signups", json={"singer": "Dana", "device": PHONE, "source": _source()}
    )

    assert res.json()["signup"]["singer"] == "Dana"
    assert "partners" not in _beat(client)["inbox"][0]


def test_the_line_calls_a_duet_by_both_names(client, guest):
    _save(
        client,
        [_entry("p", "Pat", "playing", partners=["Quinn"]), _entry("a", "Dana", partners=["Sam"])],
        rev=1,
    )

    line = guest.get(f"/api/show/line?device={PHONE}").json()

    assert line["now"]["singer"] == "Pat & Quinn"
    assert [entry["singer"] for entry in line["waiting"]] == ["Dana & Sam"]


# --- The phone remote -------------------------------------------------------------------------


def test_the_remote_adds_a_duet(client):
    _beat(client)

    res = client.post(
        "/api/show/remote/commands",
        json={
            "id": "cmd-duet-1",
            "name": "add",
            "entry": "e-duet",
            "singer": "Dana",
            "partners": ["Sam", "Sam", 5],
            "source": _source(),
        },
    )

    assert res.status_code == 200, res.text
    [command] = _beat(client)["commands"]
    assert (command["singer"], command["partners"]) == ("Dana", ["Sam"])


def test_the_remote_adds_a_song_sung_alone_without_partners(client):
    _beat(client)

    client.post(
        "/api/show/remote/commands",
        json={
            "id": "cmd-solo-1",
            "name": "add",
            "entry": "e-solo",
            "singer": "Dana",
            "source": _source(),
        },
    )

    assert "partners" not in _beat(client)["commands"][0]


# --- What the room has sung -------------------------------------------------------------------


def test_a_duet_is_written_down_once_as_a_song_of_each_of_its_singers(client):
    _sing(
        client,
        [
            _entry("a", "Dana", partners=["Sam"]),
            _entry("b", "Sam", source=_source("Halo", "aaaaaaaaaa2")),
        ],
    )

    history = client.get("/api/show/history").json()

    [night] = history["nights"]
    assert (night["songs"], night["singers"]) == (2, 2)
    assert {singer["name"]: singer["songs"] for singer in history["singers"]} == {
        "Dana": 1,
        "Sam": 2,
    }
    songs = client.get(f"/api/show/history/nights/{night['id']}").json()["night"]["songs"]
    assert [(song["singer"], song.get("partners")) for song in songs] == [
        ("Dana", ["Sam"]),
        ("Sam", None),
    ]


def test_a_partners_songs_include_the_duet_under_their_own_name(client):
    _sing(client, [_entry("a", "Dana", partners=["Sam"])])

    theirs = client.get("/api/show/history/singer", params={"name": "sam"}).json()

    assert theirs["singer"] == "Sam"
    assert [song["source"]["title"] for song in theirs["songs"]] == ["Shallow"]
    lead = client.get("/api/show/history/singer", params={"name": "Dana"}).json()
    assert [song["source"]["title"] for song in lead["songs"]] == ["Shallow"]


def test_a_duet_is_in_the_setlist_of_the_partner_who_did_not_sign_up(client, guest):
    _sing(client, [_entry("a", "Dana", partners=["Sam"])])

    res = guest.get("/api/show/setlist", params={"device": "phone-9999", "name": "Sam"})

    assert res.status_code == 200, res.text
    assert res.json()["singer"] == "Sam"
    assert [song["title"] for song in res.json()["songs"]] == ["Shallow"]


# --- The venue's numbers ----------------------------------------------------------------------


def _summary() -> dict:
    return show_stats.summary("main", now=FRIDAY_9PM + 3 * 3600)


def test_a_duet_is_one_song_and_two_singers_in_the_numbers():
    show_stats.sung("main", {**_entry("a", "Dana", partners=["Sam"]), "status": "done"}, "Friday")
    show_stats.sung("main", _entry("b", "sam", source=_source("Halo", "aaaaaaaaaa2")), "Friday")

    numbers = show_stats.summary("main")

    assert (numbers["songs"], numbers["singers"]) == (2, 2)
    assert {row["singer"].casefold(): row["songs"] for row in numbers["top_singers"]} == {
        "sam": 2,
        "dana": 1,
    }
    shallow = next(row for row in numbers["top_songs"] if row["title"] == "Shallow")
    assert (shallow["count"], shallow["singers"]) == (1, 2)
    assert numbers["by_night"][0]["singers"] == 2


def test_a_song_counted_before_duets_reads_as_sung_alone():
    activity_log.record(
        "sung",
        at=FRIDAY_9PM,
        room="main",
        entry="e1",
        singer="Dana",
        title="Shallow",
        artist="KaraFun",
        source="youtube",
        ref="aaaaaaaaaa1",
        night="Friday",
        phone=False,
    )

    numbers = _summary()

    assert (numbers["songs"], numbers["singers"]) == (1, 1)
    assert [row["singer"] for row in numbers["top_singers"]] == ["Dana"]
