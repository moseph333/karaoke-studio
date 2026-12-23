"""Songs a server restart cut off while they were being made start again by themselves
(backend.intake_restart), keeping their owner, stem quality and pasted lyrics: songs from a
link, songs from an uploaded file the server kept, and songs picked from an album. Old
failures and songs already restarted twice stay failed."""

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
        {"album_track": {"album_id": "gone", "number": 1}},
        {"intake_restarts": intake_restart.MAX_RESTARTS},
        {"status": "ready"},
    ],
    ids=[
        "earlier restart",
        "no time",
        "other error",
        "album song with no number",
        "song of an album that is gone",
        "restarted twice",
        "ready",
    ],
)
def test_songs_that_are_left_failed(started, fields):
    _cut_off(**fields)

    ids, bg = _run()

    assert ids == []
    assert bg.tasks == []
    assert projects[VIDEO].get("status") == fields.get("status", "error")


def test_an_uploaded_song_whose_file_is_gone_is_left_failed(started):
    _cut_off(id="local_abc", track_id="local_abc")

    assert _run()[0] == []
    assert projects["local_abc"]["status"] == "error"


@pytest.fixture
def local_runs(monkeypatch):
    runs = []
    monkeypatch.setattr(main_mod, "run_local_pipeline", lambda *args: runs.append(args))
    return runs


def test_an_uploaded_song_starts_again_from_the_file_the_server_kept(started, local_runs):
    """The upload was left failed after every update that restarted the server mid-song,
    for its owner to find the file and send it again."""
    kept = main_mod.DOWNLOADS_DIR / "local_abc.wav"
    kept.write_bytes(b"RIFF" + b"\0" * 64)
    _cut_off(
        id="local_abc",
        track_id="local_abc",
        title="My Demo",
        artist="Me",
        separation_quality="balanced",
        intake_lyrics="first line\nsecond line",
    )

    ids, bg = _run()

    assert ids == ["local_abc"]
    song = projects["local_abc"]
    assert (song["status"], song["title"], song["artist"]) == ("queued", "My Demo", "Me")
    assert song["created_by"] == "Maya"
    assert song["separation_quality"] == "balanced"
    assert song["intake_restarts"] == 1
    assert song["status_detail"] == intake_restart.RESTARTED_DETAIL
    # Its pipeline is queued with the kept file and the lyrics pasted with the upload
    (task,) = bg.tasks
    assert str(kept) in [str(arg) for arg in task.args]
    assert "first line" in str(task.args)
    kept.unlink()


def test_an_uploaded_song_is_not_started_a_third_time(started, local_runs):
    kept = main_mod.DOWNLOADS_DIR / "local_abc.wav"
    kept.write_bytes(b"RIFF" + b"\0" * 64)
    _cut_off(id="local_abc", track_id="local_abc", intake_restarts=1)
    assert _run()[0] == ["local_abc"]
    assert projects["local_abc"]["intake_restarts"] == 2

    projects["local_abc"].update(status="error", error=INTERRUPTED_BY_RESTART, interrupted_at=NOW)
    active_cancellations.pop("local_abc", None)
    assert _run()[0] == []
    kept.unlink()


ALBUM = "albumBBBBBB"


@pytest.fixture
def album():
    projects[ALBUM] = {
        "id": ALBUM,
        "status": "album",
        "title": "The Record",
        "artist": "The Band",
        "created_by": "Somebody Else",
        "album": {
            "kind": "link",
            "title": "The Record",
            "artist": "The Band",
            "url": f"https://www.youtube.com/watch?v={ALBUM}",
            "duration": 720.0,
            "tracks": [
                {"number": n, "title": f"Song {n}", "start": (n - 1) * 180.0, "end": n * 180.0}
                for n in range(1, 5)
            ],
        },
    }
    save_projects()
    yield ALBUM
    for pid in [ALBUM, *(f"{ALBUM}-t0{n}" for n in range(1, 5))]:
        projects.pop(pid, None)
        active_cancellations.pop(pid, None)


def _album_song(number: int, **fields) -> dict:
    pid = f"{ALBUM}-t0{number}"
    return _cut_off(
        id=pid,
        track_id=pid,
        title=f"Song {number}",
        album_track={"album_id": ALBUM, "number": number, "start": 0.0, "end": 180.0},
        **fields,
    )


def test_songs_picked_from_an_album_are_cut_out_of_it_again(started, album):
    """They were left failed: an album long enough to outlast an update's wait for running
    songs lost every song that had not been made yet."""
    _album_song(3, separation_quality="best", intake_restarts=1)
    _album_song(2, separation_quality="best")
    projects[f"{ALBUM}-t01"] = {"id": f"{ALBUM}-t01", "status": "ready", "lines": []}

    ids, bg = _run()

    assert ids == [f"{ALBUM}-t02", f"{ALBUM}-t03"]  # the album's order
    for pid, restarts in ((f"{ALBUM}-t02", 1), (f"{ALBUM}-t03", 2)):
        song = projects[pid]
        assert song["status"] == "queued"
        assert song["created_by"] == "Maya"  # whoever picked the song, not the album's owner
        assert song["separation_quality"] == "best"
        assert song["album_track"]["album_id"] == ALBUM
        assert song["intake_restarts"] == restarts
        assert song["status_detail"] == intake_restart.RESTARTED_DETAIL
    # One task for the album's songs, so they are made side by side and not in turn
    assert len(bg.tasks) == 1
    assert projects[f"{ALBUM}-t01"]["status"] == "ready"


def test_each_person_s_album_songs_start_again_as_theirs(started, album):
    _album_song(1)
    _album_song(2, created_by="Noor", separation_quality="fast")

    ids, _bg = _run()

    assert sorted(ids) == [f"{ALBUM}-t01", f"{ALBUM}-t02"]
    assert projects[f"{ALBUM}-t01"]["created_by"] == "Maya"
    assert projects[f"{ALBUM}-t02"]["created_by"] == "Noor"
    assert projects[f"{ALBUM}-t02"]["separation_quality"] == "fast"


def test_an_album_song_restarted_twice_is_left_failed(started, album):
    _album_song(1, intake_restarts=intake_restart.MAX_RESTARTS)

    assert _run()[0] == []
    assert projects[f"{ALBUM}-t01"]["status"] == "error"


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
