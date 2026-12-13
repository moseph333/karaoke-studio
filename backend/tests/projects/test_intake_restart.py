"""Songs a server restart cut off while they were being made start again by themselves
(backend.intake_restart), keeping their owner, stem quality and pasted lyrics. Old failures,
uploads, album songs and songs already restarted twice stay failed."""

import time

import pytest
from fastapi import BackgroundTasks, HTTPException

import backend.main as main_mod
import backend.routers.projects as projects_router
from backend import background_jobs, intake_restart
from backend.background_jobs import INTERRUPTED_BY_RESTART, settle_orphaned_intake
from backend.main import active_cancellations, projects
from backend.project_store import save_projects
from backend.services.media_links import parse_media_link

VIDEO = "dQw4w9WgXcQ"
NOW = background_jobs.PROCESS_STARTED_AT_MS / 1000 + 5


@pytest.fixture
def started(client, monkeypatch):
    runs = []
    monkeypatch.setattr(main_mod, "run_pipeline", lambda *args: runs.append(args))
    yield runs
    for key in (VIDEO, "local_abc", "s1"):
        projects.pop(key, None)
        active_cancellations.pop(key, None)


def _cut_off(**fields) -> dict:
    """A song this process found cut off by the restart."""
    proj = {
        "id": VIDEO,
        "track_id": VIDEO,
        "title": "Cut Off",
        "status": "error",
        "error": INTERRUPTED_BY_RESTART,
        "status_detail": f"Error: {INTERRUPTED_BY_RESTART}",
        "interrupted_at": NOW,
        "created_by": "Maya",
        "lines": [],
        **fields,
    }
    projects[proj["id"]] = proj
    save_projects()
    return proj


def _run(bg: BackgroundTasks | None = None) -> tuple[list[str], BackgroundTasks]:
    bg = bg or BackgroundTasks()
    return intake_restart.restart_interrupted(bg), bg


def test_settling_a_cut_off_intake_records_when(client):
    proj = {"id": "s1", "status": "separating", "heartbeat": 0, "lines": []}
    before = time.time()
    assert settle_orphaned_intake(proj, {})
    assert proj["error"] == INTERRUPTED_BY_RESTART
    assert proj["interrupted_at"] >= int(before)


def test_a_cut_off_song_starts_again_as_its_owner_with_its_quality(started):
    _cut_off(separation_quality="best")

    ids, bg = _run()

    assert ids == [VIDEO]
    assert len(bg.tasks) == 1
    song = projects[VIDEO]
    assert song["status"] == "queued"
    assert song["created_by"] == "Maya"
    assert song["separation_quality"] == "best"
    assert song["intake_restarts"] == 1
    assert song["status_detail"] == intake_restart.RESTARTED_DETAIL


def test_a_song_from_a_link_starts_again_from_its_link(started):
    link = "https://soundcloud.com/artist/a-song"
    _cut_off(id="s1", track_id=None, url=link)

    assert intake_restart.restart_input(projects["s1"]) == link


def test_pasted_lyrics_go_with_the_restarted_song(started):
    _cut_off(intake_lyrics="la la la\nsecond line")

    _, bg = _run()
    bg_task = bg.tasks[0]

    assert "la la la" in str(bg_task.args)


@pytest.mark.parametrize(
    "fields",
    [
        {"interrupted_at": background_jobs.PROCESS_STARTED_AT_MS / 1000 - 3600},
        {"interrupted_at": None},
        {"error": "Download failed"},
        {"album_track": {"album_id": "a1", "index": 0}},
        {"intake_restarts": intake_restart.MAX_RESTARTS},
        {"status": "ready"},
    ],
    ids=["earlier restart", "no time", "other error", "album song", "restarted twice", "ready"],
)
def test_songs_that_are_left_failed(started, fields):
    _cut_off(**fields)

    ids, bg = _run()

    assert ids == []
    assert bg.tasks == []
    assert projects[VIDEO].get("status") == fields.get("status", "error")


def test_an_uploaded_song_is_left_for_its_file_to_be_sent_again(started):
    _cut_off(id="local_abc", track_id="local_abc")

    assert _run()[0] == []


def test_a_second_restart_is_counted_and_a_third_does_not_come(started):
    _cut_off(intake_restarts=1)
    _run()
    assert projects[VIDEO]["intake_restarts"] == 2

    projects[VIDEO].update(status="error", error=INTERRUPTED_BY_RESTART, interrupted_at=NOW)
    active_cancellations.pop(VIDEO, None)
    assert _run()[0] == []


def test_a_full_disk_leaves_the_song_failed_and_the_rest_still_start(started, monkeypatch):
    _cut_off()
    calls = []

    def full():
        calls.append(1)
        if len(calls) == 1:
            raise HTTPException(status_code=507, detail="The disk is full")

    monkeypatch.setattr(projects_router, "ensure_free_space", full)
    link = parse_media_link("https://soundcloud.com/artist/a-song")
    _cut_off(id=link.track_id, track_id=link.track_id, url=link.url)

    ids, _ = _run()

    assert ids == [link.track_id]
    assert projects[link.track_id]["status"] == "queued"
    assert projects[VIDEO]["status"] == "error"
    projects.pop(link.track_id, None)
    active_cancellations.pop(link.track_id, None)


def test_it_can_be_turned_off(started, monkeypatch):
    monkeypatch.setenv("INTAKE_RESTART", "0")
    _cut_off()

    assert _run()[0] == []
    assert projects[VIDEO]["status"] == "error"


def test_a_song_stored_under_two_keys_starts_once(started):
    proj = _cut_off(id="s1", track_id=VIDEO)
    projects[VIDEO] = proj

    ids, bg = _run()

    assert len(ids) == 1
    assert len(bg.tasks) == 1


def test_startup_starts_a_cut_off_song_again(started, monkeypatch):
    from fastapi.testclient import TestClient

    projects[VIDEO] = {
        "id": VIDEO,
        "track_id": VIDEO,
        "title": "Cut Off",
        "status": "separating",
        "heartbeat": background_jobs.PROCESS_STARTED_AT_MS - 60_000,
        "created_by": "Maya",
        "lines": [],
    }
    save_projects()

    with TestClient(main_mod.app):
        deadline = time.time() + 5
        while not started and time.time() < deadline:
            time.sleep(0.02)
        song = projects[VIDEO]
        assert song["status"] == "queued"
        assert song["intake_restarts"] == 1
        assert song["created_by"] == "Maya"
    assert [run[0] for run in started] == [VIDEO]
