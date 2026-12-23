"""A song's heartbeat goes on while a step has nothing new to say.

The heartbeat is written with the song's progress, and the song's screen says "No update
from the server" once it has seen the same one for 15 seconds. A step that waits (for a
cloud GPU, for its audio to go up) says its last update again every few seconds
(services/still_going); this is what that does to the song."""

import threading
import time

from backend import pipeline
from backend.main import projects
from backend.project_store import find_project, save_projects
from backend.services import still_going


def _song(status="separating"):
    projects["hb"] = {"id": "hb", "status": status, "progress": 0, "separation_quality": "best"}
    save_projects()
    return pipeline._progress_updater("hb", threading.Event(), time.time())


def test_the_last_update_said_again_moves_the_heartbeat_and_nothing_else(monkeypatch):
    update = _song()
    clock = [1000.0]
    monkeypatch.setattr(pipeline.time, "time", lambda: clock[0])
    update("separating", 37, "Waiting for a cloud GPU for Best…", eta_s=None)
    first = dict(find_project("hb"))

    clock[0] += 5
    update("separating", 37, "Waiting for a cloud GPU for Best…", eta_s=None)
    again = find_project("hb")

    assert again["heartbeat"] == first["heartbeat"] + 5000
    assert (again["status"], again["progress"], again["status_detail"]) == (
        first["status"],
        first["progress"],
        first["status_detail"],
    )
    # No figure went with it: the time left counts down, it does not start over
    assert again["eta_seconds"] <= first["eta_seconds"]


def test_ticking_calls_for_as_long_as_the_step_runs_and_no_longer():
    ticks = []
    with still_going.ticking(lambda: ticks.append(1), every=0.02):
        time.sleep(0.2)
    said = len(ticks)
    assert said >= 4

    time.sleep(0.1)
    assert len(ticks) == said


def test_a_tick_that_fails_neither_ends_the_ticking_nor_the_step():
    ticks = []

    def tick():
        ticks.append(1)
        raise RuntimeError("Processing cancelled by user")

    with still_going.ticking(tick, every=0.02):
        time.sleep(0.15)

    assert len(ticks) >= 3


def test_a_step_with_nobody_to_tell_runs_as_it_did():
    with still_going.ticking(None):
        assert threading.active_count() >= 1
