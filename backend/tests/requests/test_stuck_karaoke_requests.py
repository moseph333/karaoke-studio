"""A karaoke request left making must settle after a restart or a poll.

Watchers live in memory. A request stored as making, whose song is already ready
and whose video was never rendered, used to stay making forever once the process
that started it was gone.
"""

import json
import time

from fastapi.testclient import TestClient

import backend.main as main_mod
from backend.project_store import save_projects
from backend.services import karaoke_requests


def _ready_song(project_id: str, tmp_path, **extra) -> dict:
    inst = tmp_path / f"{project_id}-inst.wav"
    inst.write_bytes(b"RIFF")
    proj = {
        "id": project_id,
        "track_id": project_id,
        "status": "ready",
        "progress": 100,
        "title": "Mr. Brightside",
        "artist": "The Killers",
        "semitones": 0,
        "instrumental_path": str(inst),
        "lines": [{"text": "Coming out of my cage"}],
        **extra,
    }
    main_mod.projects[project_id] = proj
    save_projects()
    return proj


def _persist_making_request(request_id: str, project_id: str) -> None:
    path = karaoke_requests.store_path()
    path.write_text(
        json.dumps(
            {
                "requests": {
                    request_id: {
                        "id": request_id,
                        "created_at": int(time.time()),
                        "updated_at": int(time.time()),
                        "status": "making",
                        "progress": 95,
                        "detail": "Making the video",
                        "text": "Mr. Brightside by the Killers",
                        "make_video": True,
                        "project_id": project_id,
                        "semitones": 0,
                        "callback_sent": False,
                    }
                },
                "idempotency": {},
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    karaoke_requests.forget()


def _wait_until_settled(request_id: str, timeout: float = 4.0) -> dict:
    deadline = time.time() + timeout
    row = karaoke_requests.get_request(request_id) or {}
    while time.time() < deadline:
        row = karaoke_requests.get_request(request_id) or {}
        if row.get("status") in karaoke_requests.TERMINAL:
            return row
        time.sleep(0.05)
    return row


def test_a_making_request_settles_after_startup(client, monkeypatch, tmp_path):
    """The pre-fix leftover: making, song ready, no render queued, watchers gone."""
    project_id = "deezer-brightside"
    request_id = "req_6d1ece7bdd6a"
    _ready_song(project_id, tmp_path)
    _persist_making_request(request_id, project_id)

    renders = []

    def fake_render(pid, req):
        renders.append(pid)
        proj = main_mod.projects[pid]
        proj["render_status"] = "completed"
        proj["video_url"] = f"/static/output/{pid}_karaoke.mp4"
        main_mod.active_cancellations.pop(f"{pid}_render", None)

    monkeypatch.setattr("backend.main.run_video_render", fake_render)
    monkeypatch.setattr(karaoke_requests, "WATCH_EVERY_SEC", 0.05)

    stored = karaoke_requests.get_request(request_id)
    assert stored is not None
    assert stored["status"] == "making"
    assert stored["detail"] == "Making the video"

    with TestClient(main_mod.app):
        row = _wait_until_settled(request_id)
        assert row["status"] in karaoke_requests.TERMINAL, row
        assert row["status"] == "ready", row
        assert renders, "startup should queue the missing video render"
        # A second startup pass must not start another render of a finished video
        karaoke_requests.sync_from_project(request_id)
        karaoke_requests.resume_watches()
        assert renders == [project_id]


def test_startup_retries_a_render_the_restart_cut_off(client, monkeypatch, tmp_path):
    """A leftover queued render is marked interrupted at startup; the request still needs the video."""
    project_id = "deezer-brightside-cut"
    request_id = "req_stuckcutoff01"
    _ready_song(project_id, tmp_path, render_status="queued", render_progress=5)
    _persist_making_request(request_id, project_id)

    renders = []

    def fake_render(pid, req):
        renders.append(pid)
        proj = main_mod.projects[pid]
        proj["render_status"] = "completed"
        proj["video_url"] = f"/static/output/{pid}_karaoke.mp4"
        main_mod.active_cancellations.pop(f"{pid}_render", None)

    monkeypatch.setattr("backend.main.run_video_render", fake_render)
    monkeypatch.setattr(karaoke_requests, "WATCH_EVERY_SEC", 0.05)

    with TestClient(main_mod.app):
        row = _wait_until_settled(request_id)
        assert row["status"] == "ready", row
        assert renders, "an interrupted render should be queued again"


def test_poll_queues_a_render_left_marked_queued_with_no_job(client, monkeypatch, tmp_path):
    """render_status queued with no job in flight must not keep the request making."""
    project_id = "deezer-brightside-queued"
    request_id = "req_stuckqueued01"
    _ready_song(project_id, tmp_path, render_status="queued", render_progress=5)
    _persist_making_request(request_id, project_id)

    renders = []

    def fake_render(pid, req):
        renders.append(pid)
        proj = main_mod.projects[pid]
        proj["render_status"] = "completed"
        proj["video_url"] = f"/static/output/{pid}_karaoke.mp4"
        main_mod.active_cancellations.pop(f"{pid}_render", None)

    monkeypatch.setattr("backend.main.run_video_render", fake_render)
    monkeypatch.setattr(karaoke_requests, "WATCH_EVERY_SEC", 0.05)

    polled = client.get(f"/api/karaoke-requests/{request_id}")
    assert polled.status_code == 200, polled.text
    row = _wait_until_settled(request_id)
    assert row["status"] == "ready", row
    assert renders, "a leftover queued flag with no job should start the render"
