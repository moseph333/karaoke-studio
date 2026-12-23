"""A song has its name from the moment it is asked for.

The start request carried only the link, so a song picked from the search by its title and
artist had no name until its download ended: the waiting screen showed none, the library row
none, and a song that failed before the download answered never got one."""

import pytest

import backend.main as main_mod
from backend.main import active_cancellations, projects

VIDEO = "dQw4w9WgXcQ"


@pytest.fixture
def started(monkeypatch):
    runs = []
    monkeypatch.setattr(main_mod, "run_pipeline", lambda *args: runs.append(args))
    yield runs
    projects.pop(VIDEO, None)
    active_cancellations.pop(VIDEO, None)


def test_a_picked_song_is_named_as_soon_as_it_is_queued(client, started):
    res = client.post(
        "/api/process",
        json={"url_or_id": VIDEO, "title": "  Never Gonna Give You Up ", "artist": "Rick Astley"},
    )

    assert res.status_code == 200
    song = client.get(f"/api/project/{VIDEO}").json()
    assert song["status"] == "queued"
    assert (song["title"], song["artist"]) == ("Never Gonna Give You Up", "Rick Astley")


def test_the_library_row_of_a_queued_song_has_its_name(client, started):
    client.post("/api/process", json={"url_or_id": VIDEO, "title": "Africa", "artist": "Toto"})

    row = client.get("/api/projects?summary=1").json()[VIDEO]
    assert (row["title"], row["artist"]) == ("Africa", "Toto")


def test_a_pasted_link_starts_without_a_name(client, started):
    client.post("/api/process", json={"url_or_id": VIDEO, "title": "   "})

    song = client.get(f"/api/project/{VIDEO}").json()
    assert "title" not in song and "artist" not in song


def test_a_name_longer_than_a_title_may_be_is_refused(client, started):
    res = client.post("/api/process", json={"url_or_id": VIDEO, "title": "x" * 301})

    assert res.status_code == 422
    assert started == []
