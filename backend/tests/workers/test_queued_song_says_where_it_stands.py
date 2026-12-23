"""A song waiting for a job slot says how many songs are ahead of it and about when it
starts.

It used to say nothing: the pipeline blocked on the slot without a word, so a third song
sat at "Waiting to start" on a server that looked idle, for as long as two other people's
songs took."""

import threading
import time

import pytest

import backend.main as main_mod
from backend import config, intake_queue
from backend.intake_queue import wait_seconds, waiting_words
from backend.main import active_cancellations, projects
from backend.project_store import save_projects

OTHER_WORK = "Waiting for the server to finish other work."


@pytest.mark.parametrize(
    "slots, running, ahead, expected",
    [
        # Next in line: when the song that ends first ends
        (2, [120, 300], [], 120),
        # One song ahead takes the first slot to free, for its usual time
        (2, [120, 300], [200], 300),
        (2, [120, 300], [100], 220),
        (2, [120, 300], [100, 100], 300),
        (1, [90], [60, 60], 210),
        # A slot held by work that has no time to give is not waited for, if another frees
        (2, [120, None], [], 120),
        (2, [120, None], [200], 320),
        # ... but the answer cannot hang on a time nobody knows
        (2, [None, None], [], None),
        (1, [None], [], None),
        (1, [60], [None], None),
        # A slot nobody holds is free now
        (2, [300], [], 0),
        (2, [], [], 0),
    ],
)
def test_the_wait_is_worked_out_from_what_is_known(slots, running, ahead, expected):
    assert wait_seconds(slots, running, ahead) == expected


def test_what_a_waiting_song_says():
    start = "until this song starts."
    assert waiting_words(0, None) == OTHER_WORK
    assert waiting_words(0, 20) == f"{OTHER_WORK} Less than a minute {start}"
    assert waiting_words(1, 61) == f"Waiting behind 1 other song. About 2 minutes {start}"
    assert waiting_words(3, 600) == f"Waiting behind 3 other songs. About 10 minutes {start}"
    assert waiting_words(2, None) == "Waiting behind 2 other songs."


@pytest.fixture
def busy(monkeypatch):
    """Both of the server's slots are taken, and waiting songs speak at once."""
    slots = threading.Semaphore(0)
    monkeypatch.setattr(main_mod, "WORKER_SEMAPHORE", slots)
    monkeypatch.setattr(config, "MAX_CONCURRENT_JOBS", 2)
    monkeypatch.setattr(intake_queue, "SAY_EVERY_SECONDS", 0.05)
    intake_queue.forget()
    made: list[str] = []
    jobs: list[tuple[threading.Thread, threading.Event]] = []

    def song(pid: str, **fields) -> dict:
        projects[pid] = {"id": pid, "status": "queued", "progress": 0, "lines": [], **fields}
        made.append(pid)
        return projects[pid]

    def wait(pid: str, usual: float | None = 100.0) -> list[bool]:
        """Queues the song and has it wait for a slot; the list gets what the wait answers."""
        song(pid)
        event = active_cancellations.setdefault(pid, threading.Event())
        got: list[bool] = []
        job = threading.Thread(
            target=lambda: got.append(intake_queue.wait_for_slot(pid, event, lambda: usual)),
            daemon=True,
        )
        job.start()
        jobs.append((job, event))
        time.sleep(0.3)
        return got

    yield type("Busy", (), {"slots": slots, "song": staticmethod(song), "wait": staticmethod(wait)})
    for job, event in jobs:
        event.set()
        job.join(timeout=3)
    for pid in made:
        projects.pop(pid, None)
        active_cancellations.pop(pid, None)
    intake_queue.forget()
    save_projects()


def _being_made(busy, pid: str, left: int) -> None:
    busy.song(pid, status="separating", eta_seconds=left, heartbeat=int(time.time() * 1000))


def test_the_next_song_says_when_the_first_running_song_ends(busy):
    _being_made(busy, "a", 120)
    _being_made(busy, "b", 300)

    busy.wait("c", usual=100.0)

    song = projects["c"]
    assert song["status"] == "queued"
    assert song["status_detail"] == f"{OTHER_WORK} About 2 minutes until this song starts."
    # The whole song's time left, as at every later step: the wait and then the song itself
    assert 215 <= song["eta_seconds"] <= 220
    # And a heartbeat, so its screen does not take the wait for a server gone quiet
    assert abs(song["heartbeat"] - time.time() * 1000) < 2000


def test_a_song_further_back_counts_the_songs_ahead_of_it(busy):
    _being_made(busy, "a", 120)
    _being_made(busy, "b", 300)

    busy.wait("c", usual=100.0)
    busy.wait("d", usual=100.0)

    # "c" takes the slot that frees at 120 s for 100 s; "d" then gets the first of 220 and 300
    assert projects["d"]["status_detail"] == (
        "Waiting behind 1 other song. About 4 minutes until this song starts."
    )
    assert projects["c"]["status_detail"].startswith(OTHER_WORK)


def test_no_time_is_said_when_the_slots_are_held_by_other_work(busy):
    # A video being made and stems being re-made hold the slots: neither has a time to give
    busy.wait("c")

    assert projects["c"]["status_detail"] == OTHER_WORK
    assert "eta_seconds" not in projects["c"]


def test_songs_start_in_the_order_they_began_to_wait(busy):
    first = busy.wait("c")
    second = busy.wait("d")

    busy.slots.release()
    time.sleep(0.6)

    assert first == [True] and second == []
    time.sleep(0.2)
    # The line moved up: the song that was behind one is next
    assert projects["d"]["status_detail"].startswith(OTHER_WORK)


def test_a_song_that_gets_a_slot_at_once_says_nothing_about_waiting(busy):
    busy.slots.release()

    assert busy.wait("c") == [True]
    assert "status_detail" not in projects["c"]


def test_a_song_started_from_a_link_says_it_while_it_is_queued(busy, monkeypatch):
    _being_made(busy, "a", 90)
    _being_made(busy, "b", 400)
    busy.song("c")
    event = active_cancellations.setdefault("c", threading.Event())
    job = threading.Thread(
        target=main_mod.run_pipeline, args=("c", "https://youtu.be/dQw4w9WgXcQ"), daemon=True
    )
    job.start()
    time.sleep(0.5)
    try:
        assert projects["c"]["status_detail"] == (
            f"{OTHER_WORK} About 2 minutes until this song starts."
        )
        assert projects["c"]["eta_seconds"] > 90
    finally:
        event.set()
        job.join(timeout=3)
