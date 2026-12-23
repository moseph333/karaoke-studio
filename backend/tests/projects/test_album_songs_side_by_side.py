"""Songs picked from an album are made as many at a time as the server has job slots.

The route added one background task a song, and a request's background tasks run in turn:
twelve picked songs were made one after another on a server with two slots, and all but the
first sat at "queued" without a word, because their jobs had not begun."""

import threading
import time

import anyio
import pytest

import backend.main as main_mod
from backend import background_jobs, intake_queue
from backend.main import projects
from backend.project_store import find_project, save_projects

ALBUM = "albumAAAAAA"


@pytest.fixture
def album():
    projects[ALBUM] = {
        "id": ALBUM,
        "status": "album",
        "title": "The Record",
        "artist": "The Band",
        "url": f"https://www.youtube.com/watch?v={ALBUM}",
        "album": {
            "kind": "link",
            "title": "The Record",
            "artist": "The Band",
            "url": f"https://www.youtube.com/watch?v={ALBUM}",
            "duration": 900.0,
            "tracks": [
                {"number": n, "title": f"Song {n}", "start": (n - 1) * 180.0, "end": n * 180.0}
                for n in range(1, 6)
            ],
        },
    }
    save_projects()
    yield ALBUM
    for pid in [ALBUM, *(f"{ALBUM}-t0{n}" for n in range(1, 6))]:
        projects.pop(pid, None)


def _pick(client, album, numbers):
    res = client.post(
        f"/api/project/{album}/album/songs", json={"songs": [{"number": n} for n in numbers]}
    )
    assert res.status_code == 200, res.text
    return [song["project_id"] for song in res.json()["projects"]]


def test_two_picked_songs_are_being_made_at_the_same_time(client, album, monkeypatch):
    together = threading.Barrier(2)
    made = []

    def pipeline(project_id, url, lyrics=None):
        # Each song waits here for another to be under way: made in turn, nobody comes
        together.wait(timeout=5)
        made.append(project_id)

    monkeypatch.setattr(main_mod, "run_pipeline", pipeline)

    picked = _pick(client, album, [1, 2])

    assert sorted(made) == sorted(picked) == [f"{ALBUM}-t01", f"{ALBUM}-t02"]


def test_the_songs_wait_for_the_servers_job_slots_like_any_other_song(client, album, monkeypatch):
    """Through the real wait for a slot: never more at once than the server allows, in the
    album's order, and a song that waits says where it stands."""
    monkeypatch.setattr(main_mod, "WORKER_SEMAPHORE", threading.Semaphore(2))
    lock = threading.Lock()
    state = {"now": 0, "most": 0, "order": [], "said": {}}

    def cut(mod, project_id, hook, update_pipe):
        with lock:
            state["now"] += 1
            state["most"] = max(state["most"], state["now"])
            state["order"].append(project_id)
            for pid in projects:
                detail = (find_project(pid) or {}).get("status_detail") or ""
                if detail.startswith("Waiting"):
                    state["said"][pid] = detail
        time.sleep(0.4)
        with lock:
            state["now"] -= 1
        raise RuntimeError("stop here: the rest of the pipeline is not what is tested")

    monkeypatch.setattr("backend.album_pipeline.song_audio", cut)
    monkeypatch.setattr("backend.intake_queue.SAY_EVERY_SECONDS", 0.05)

    picked = _pick(client, album, [1, 2, 3, 4, 5])

    assert state["most"] == 2
    # The album's order: the first two together, then the next two, then the last (two
    # songs that hold a slot at the same time reach their cut in either order)
    order = state["order"]
    assert [sorted(order[:2]), sorted(order[2:4]), order[4:]] == [
        picked[:2],
        picked[2:4],
        picked[4:],
    ]
    assert [find_project(pid)["status"] for pid in picked] == ["error"] * 5
    # The last song was still in the line when the third began, and had said so (what the
    # others had said by the moments this test looks depends on the threads)
    assert f"{ALBUM}-t05" in state["said"]
    assert all(words.startswith("Waiting") for words in state["said"].values())


def test_a_place_kept_for_a_job_that_never_begins_holds_nobody_back(monkeypatch):
    monkeypatch.setattr(main_mod, "WORKER_SEMAPHORE", threading.Semaphore(1))
    monkeypatch.setattr(intake_queue, "HELD_SECONDS", 0.3)
    projects["later"] = {"id": "later", "status": "queued"}
    intake_queue.line_up(["never-comes"])

    began = time.monotonic()
    try:
        assert intake_queue.wait_for_slot("later", threading.Event()) is True
    finally:
        projects.pop("later", None)

    assert 0.25 < time.monotonic() - began < 3


def test_jobs_started_together_each_run_as_a_job_of_their_own(monkeypatch):
    ended = []
    monkeypatch.setattr(
        "backend.services.server_stats.job_ended",
        lambda name, args, seconds: ended.append((name, args)),
    )

    def job(song, number):
        if number == 2:
            raise RuntimeError("this one fails")  # and does not take the others with it

    anyio.run(background_jobs.run_jobs_side_by_side, job, [("a", 1), ("b", 2), ("c", 3)])

    assert sorted(ended) == [("job", ("a", 1)), ("job", ("b", 2)), ("job", ("c", 3))]


def test_no_song_picked_starts_nothing(client, album, monkeypatch):
    for n in (1, 2):
        projects[f"{ALBUM}-t0{n}"] = {"id": f"{ALBUM}-t0{n}", "status": "ready", "lines": []}
    started = []
    monkeypatch.setattr(main_mod, "run_pipeline", lambda *a: started.append(a))

    _pick(client, album, [1, 2])  # both made already

    assert started == []
