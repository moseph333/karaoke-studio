"""A song can be kept among somebody's favourites. They are kept on the song under the
nickname (`favorited_by`), like the songs a person made, so they follow the nickname to
another device; the library's short entries carry them."""

import json

import pytest

import backend.main as main_mod
from backend.main import projects
from backend.project_store import save_projects
from backend.schemas import FAVORITES_MAX


@pytest.fixture
def song():
    projects["fav"] = {
        "id": "fav",
        "track_id": "fav",
        "title": "Neon Skyline",
        "artist": "The Midnight Static",
        "status": "ready",
        "created_by": "Alex",
        "lines": [],
    }
    save_projects()
    yield "fav"
    projects.pop("fav", None)


def _stored(song: str) -> dict:
    return json.loads(main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8"))[song]


def test_a_song_is_kept_under_the_nickname_and_saved(client, song):
    res = client.put(f"/api/project/{song}/favorite", json={"user": "Sam", "favorite": True})

    assert res.status_code == 200
    assert res.json() == {"project_id": song, "favorite": True, "favorited_by": ["Sam"]}
    assert _stored(song)["favorited_by"] == ["Sam"]


def test_each_person_keeps_their_own(client, song):
    client.put(f"/api/project/{song}/favorite", json={"user": "Sam"})
    client.put(f"/api/project/{song}/favorite", json={"user": "Alex"})

    res = client.put(f"/api/project/{song}/favorite", json={"user": "Sam", "favorite": False})

    assert res.json()["favorited_by"] == ["Alex"]
    assert _stored(song)["favorited_by"] == ["Alex"]


def test_a_nickname_is_told_apart_whatever_its_capitals(client, song):
    client.put(f"/api/project/{song}/favorite", json={"user": "Sam"})

    again = client.put(f"/api/project/{song}/favorite", json={"user": " sam "})
    assert again.json()["favorited_by"] == ["Sam"]

    dropped = client.put(f"/api/project/{song}/favorite", json={"user": "SAM", "favorite": False})
    assert dropped.json()["favorited_by"] == []


def test_the_last_favourite_dropped_leaves_no_field_behind(client, song):
    client.put(f"/api/project/{song}/favorite", json={"user": "Sam"})
    client.put(f"/api/project/{song}/favorite", json={"user": "Sam", "favorite": False})

    assert "favorited_by" not in projects[song]
    assert "favorited_by" not in _stored(song)


def test_dropping_a_song_that_was_never_kept_changes_nothing(client, song):
    res = client.put(f"/api/project/{song}/favorite", json={"user": "Sam", "favorite": False})

    assert res.status_code == 200
    assert res.json()["favorited_by"] == []


def test_the_library_entries_say_whose_favourite_a_song_is(client, song):
    client.put(f"/api/project/{song}/favorite", json={"user": "Sam"})

    entry = client.get("/api/projects?summary=1").json()[song]

    assert entry["favorited_by"] == ["Sam"]
    assert client.get(f"/api/project/{song}").json()["favorited_by"] == ["Sam"]


@pytest.mark.parametrize("user", ["", "   ", "S" * 65])
def test_a_missing_or_overlong_nickname_is_refused(client, song, user):
    res = client.put(f"/api/project/{song}/favorite", json={"user": user})

    assert res.status_code == 422
    assert "favorited_by" not in projects[song]


def test_a_request_without_a_nickname_is_refused(client, song):
    assert client.put(f"/api/project/{song}/favorite", json={"favorite": True}).status_code == 422


def test_a_song_that_is_not_there_answers_404(client):
    res = client.put("/api/project/nowhere/favorite", json={"user": "Sam"})

    assert res.status_code == 404


def test_a_full_list_refuses_one_more_and_still_lets_people_leave(client, song):
    projects[song]["favorited_by"] = [f"Singer {n}" for n in range(FAVORITES_MAX)]

    full = client.put(f"/api/project/{song}/favorite", json={"user": "Sam"})
    assert full.status_code == 409
    assert len(projects[song]["favorited_by"]) == FAVORITES_MAX

    # Somebody already on it can still be on it, and can leave
    assert client.put(f"/api/project/{song}/favorite", json={"user": "singer 3"}).status_code == 200
    left = client.put(f"/api/project/{song}/favorite", json={"user": "Singer 3", "favorite": False})
    assert len(left.json()["favorited_by"]) == FAVORITES_MAX - 1
