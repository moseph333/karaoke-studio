"""A song waiting for a job slot stops waiting when it is cancelled or deleted.

It used to block on the slot. The cancel showed at once, but the job and its cancel event
stayed until a running song ended: the server went on counting the song as work in progress,
and an update that waits for the jobs to end waited for it too."""

import threading
import time

import pytest

import backend.main as main_mod
from backend.main import active_cancellations, projects
from backend.project_store import save_projects

SONG = "queued-song"


@pytest.fixture
def busy_server(monkeypatch):
    """Every job slot is taken, and stays taken."""
    monkeypatch.setattr(main_mod, "WORKER_SEMAPHORE", threading.Semaphore(0))

    def never(*_args, **_kwargs):
        raise AssertionError("a song that was never given a slot must not start")

    monkeypatch.setattr(main_mod.downloader, "extract_info_and_download", never)
    yield
    projects.pop(SONG, None)
    active_cancellations.pop(SONG, None)


def _queue(run, *args) -> threading.Thread:
    """A queued song with its cancel event registered, as the routes leave it, and its
    job waiting for a slot."""
    projects[SONG] = {"id": SONG, "status": "queued", "progress": 0, "lines": []}
    save_projects()
    active_cancellations[SONG] = threading.Event()
    job = threading.Thread(target=run, args=(SONG, *args), daemon=True)
    job.start()
    time.sleep(0.4)
    assert job.is_alive() and projects[SONG]["status"] == "queued"
    return job


RUNS = {
    "a link": (lambda: main_mod.run_pipeline, ("https://youtu.be/dQw4w9WgXcQ",)),
    "an upload": (lambda: main_mod.run_local_pipeline, ("/nowhere/song.mp3", "Song", "Singer")),
}


@pytest.mark.parametrize("kind", list(RUNS))
def test_a_cancelled_queued_song_lets_go_while_the_slots_are_still_taken(client, busy_server, kind):
    run, args = RUNS[kind]
    job = _queue(run(), *args)

    res = client.post(f"/api/project/{SONG}/cancel")

    assert res.json() == {"status": "ok", "cancelled": True}
    job.join(timeout=3)
    assert not job.is_alive(), "the job went on waiting for a slot after the cancel"
    assert projects[SONG]["status"] == "cancelled"
    # Nothing of the song is left for the server to count as work in progress
    assert SONG not in active_cancellations


@pytest.mark.parametrize("kind", list(RUNS))
def test_a_deleted_queued_song_lets_go_too(busy_server, kind):
    run, args = RUNS[kind]
    job = _queue(run(), *args)

    projects.pop(SONG)
    save_projects()

    job.join(timeout=3)
    assert not job.is_alive()
    assert SONG not in projects and SONG not in active_cancellations


def test_a_queued_song_still_starts_when_a_slot_frees(monkeypatch):
    slots = threading.Semaphore(0)
    monkeypatch.setattr(main_mod, "WORKER_SEMAPHORE", slots)
    started = threading.Event()

    def download(*_args, **_kwargs):
        started.set()
        raise RuntimeError("stop here")

    monkeypatch.setattr(main_mod.downloader, "extract_info_and_download", download)
    job = _queue(main_mod.run_pipeline, "https://youtu.be/dQw4w9WgXcQ")
    try:
        slots.release()

        assert started.wait(timeout=3)
        job.join(timeout=3)
        assert slots._value == 1  # and it gave the slot back
    finally:
        projects.pop(SONG, None)
        active_cancellations.pop(SONG, None)
