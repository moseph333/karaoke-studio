"""Lyrics somebody marked as right: the lyric check's warning stays off until their words
change (services/lyrics_review, PUT /api/project/{id}/lyrics-reviewed)."""

import json

import pytest

import backend.main as main_mod
from backend.main import projects
from backend.project_store import save_projects
from backend.routers.projects import lyrics_flag
from backend.services.lyrics_review import fnv1a32, lyrics_fingerprint, lyrics_reviewed
from backend.shared_assets import load

LINES = [
    {"id": 1, "text": "City lights are calling", "start_time": 1.0, "end_time": 3.0},
    {"id": 2, "text": "We run until the morning", "start_time": 3.5, "end_time": 6.0},
]


@pytest.mark.parametrize(
    "case", load("lyrics_fingerprint_cases")["cases"], ids=lambda case: case["name"]
)
def test_the_fingerprint_is_the_shared_one(case):
    assert lyrics_fingerprint(case["lines"]) == case["fingerprint"]


def test_fnv1a_matches_the_published_values():
    assert fnv1a32("") == "811c9dc5"
    assert fnv1a32("a") == "e40c292c"
    assert fnv1a32("foobar") == "bf9cf968"


def test_re_timing_keeps_the_fingerprint_and_other_words_change_it():
    moved = [{**line, "start_time": line["start_time"] + 2} for line in LINES]
    retyped = [LINES[0], {**LINES[1], "text": "We ran until the morning"}]

    assert lyrics_fingerprint(moved) == lyrics_fingerprint(LINES)
    assert lyrics_fingerprint(retyped) != lyrics_fingerprint(LINES)
    assert lyrics_fingerprint(LINES[:1]) != lyrics_fingerprint(LINES)


def _doubted(**fields) -> dict:
    return {
        "id": "rev",
        "status": "ready",
        "lines": [dict(line) for line in LINES],
        "sync_report": {
            "lyrics_check": {"lyrics_heard": 0.7, "doubt": False, "other_version": True}
        },
        **fields,
    }


def test_marked_lyrics_lose_the_flag_until_their_words_change():
    proj = _doubted()
    assert lyrics_flag(proj) == "other_version"

    proj["lyrics_reviewed"] = lyrics_fingerprint(proj["lines"])
    assert lyrics_reviewed(proj)
    assert lyrics_flag(proj) is None

    proj["lines"][1]["text"] = "Something else entirely"
    assert not lyrics_reviewed(proj)
    assert lyrics_flag(proj) == "other_version"


def test_a_mark_that_is_not_a_fingerprint_counts_for_nothing():
    assert not lyrics_reviewed(_doubted(lyrics_reviewed=True))
    assert not lyrics_reviewed(_doubted(lyrics_reviewed=None))


@pytest.fixture
def song():
    projects["rev"] = _doubted()
    save_projects()
    yield "rev"
    projects.pop("rev", None)


def _stored(song: str) -> dict:
    return json.loads(main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8"))[song]


def test_the_route_marks_the_saved_words_and_the_library_stops_flagging(client, song):
    res = client.put(f"/api/project/{song}/lyrics-reviewed", json={"reviewed": True})

    fingerprint = lyrics_fingerprint(LINES)
    assert res.status_code == 200
    assert res.json() == {"project_id": song, "lyrics_reviewed": fingerprint}
    assert _stored(song)["lyrics_reviewed"] == fingerprint
    assert "lyrics_flag" not in client.get("/api/projects?summary=1").json()[song]
    assert client.get(f"/api/project/{song}").json()["lyrics_reviewed"] == fingerprint


def test_saving_other_words_brings_the_flag_back(client, song):
    client.put(f"/api/project/{song}/lyrics-reviewed", json={"reviewed": True})
    retyped = [LINES[0], {**LINES[1], "text": "We ran until the evening"}]

    client.post(f"/api/project/{song}/lyrics", json={"lines": retyped})

    assert client.get("/api/projects?summary=1").json()[song]["lyrics_flag"] == "other_version"


def test_the_mark_can_be_taken_off(client, song):
    client.put(f"/api/project/{song}/lyrics-reviewed", json={"reviewed": True})

    res = client.put(f"/api/project/{song}/lyrics-reviewed", json={"reviewed": False})

    assert res.json() == {"project_id": song, "lyrics_reviewed": None}
    assert "lyrics_reviewed" not in _stored(song)
    assert client.get("/api/projects?summary=1").json()[song]["lyrics_flag"] == "other_version"


def test_an_unknown_song_is_404(client):
    assert client.put("/api/project/nope/lyrics-reviewed", json={}).status_code == 404


def test_a_line_keeps_the_mark_that_it_looks_right_when_saved(client, song):
    marked = [{**LINES[0], "reviewed": "1a2b3c4d"}, {**LINES[1], "reviewed": None}]

    res = client.post(f"/api/project/{song}/lyrics", json={"lines": marked})

    assert res.status_code == 200
    saved = _stored(song)["lines"]
    assert saved[0]["reviewed"] == "1a2b3c4d"
    assert "reviewed" not in saved[1]
