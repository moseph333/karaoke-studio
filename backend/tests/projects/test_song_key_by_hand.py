"""Setting a song's key by hand: PATCH /api/project/{id} with `key`."""

import pytest

from backend.main import projects

CHORDS = [
    {"start": 0.0, "end": 4.0, "chord": "C"},
    {"start": 4.0, "end": 8.0, "chord": "F"},
    {"start": 8.0, "end": 12.0, "chord": "G"},
]


@pytest.fixture
def song():
    projects["keyed"] = {
        "id": "keyed",
        "track_id": "keyed",
        "title": "Keyed",
        "artist": "Hand",
        "status": "ready",
        "lines": [],
        "chords": [dict(c) for c in CHORDS],
    }
    return "keyed"


def reported_key(client, song):
    return client.get(f"/api/project/{song}/chords").json()["estimated_key"]


def test_the_key_is_read_from_the_chords_until_somebody_sets_it(client, song):
    assert reported_key(client, song) == "C Major"

    res = client.patch(f"/api/project/{song}", json={"key": "F Major"})

    assert res.status_code == 200
    assert res.json()["chosen_key"] == "F Major"
    assert projects[song]["chosen_key"] == "F Major"
    assert reported_key(client, song) == "F Major"


def test_a_key_is_kept_as_a_player_writes_it(client, song):
    client.patch(f"/api/project/{song}", json={"key": "a# major"})
    assert projects[song]["chosen_key"] == "Bb Major"

    client.patch(f"/api/project/{song}", json={"key": "F#m"})
    assert projects[song]["chosen_key"] == "F# Minor"


def test_an_empty_key_takes_the_choice_back(client, song):
    client.patch(f"/api/project/{song}", json={"key": "F Major"})

    res = client.patch(f"/api/project/{song}", json={"key": ""})

    assert res.status_code == 200
    assert "chosen_key" not in projects[song]
    assert reported_key(client, song) == "C Major"


@pytest.mark.parametrize("key", ["loud", "H Major", "C Lydian", "x" * 30])
def test_what_is_not_a_key_is_refused(client, song, key):
    res = client.patch(f"/api/project/{song}", json={"key": key})

    assert res.status_code == 422
    assert "chosen_key" not in projects[song]


def test_setting_the_key_leaves_the_title_and_the_chords_alone(client, song):
    client.patch(f"/api/project/{song}", json={"key": "G Major"})

    assert projects[song]["title"] == "Keyed"
    assert projects[song]["chords"] == CHORDS


def test_a_title_edit_leaves_the_chosen_key_alone(client, song):
    client.patch(f"/api/project/{song}", json={"key": "G Major"})

    client.patch(f"/api/project/{song}", json={"title": "Renamed"})

    assert projects[song]["chosen_key"] == "G Major"


def test_a_key_that_could_not_be_saved_is_not_kept(client, song, monkeypatch):
    import errno

    import backend.project_store as project_store

    def no_space(_fd):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(project_store.os, "fsync", no_space)

    res = client.patch(f"/api/project/{song}", json={"key": "G Major"})

    assert res.status_code == 507
    assert "chosen_key" not in projects[song]
