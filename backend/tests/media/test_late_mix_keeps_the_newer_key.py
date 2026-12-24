"""An older mix that finishes after a newer one must not store the key the person left."""

import threading
import time

import backend.main as main_mod
from backend.main import projects


def test_a_late_mix_does_not_store_the_key_that_was_left(client, monkeypatch, tmp_path):
    inst = tmp_path / "instrumental.wav"
    inst.write_bytes(b"RIFF" + (36).to_bytes(4, "little") + b"WAVEfmt " + bytes(64))
    song = "late-mix"
    projects[song] = {
        "id": song,
        "status": "ready",
        "instrumental_path": str(inst),
        "semitones": 0,
        "guide_volume": 0.0,
        "master_audio_url": "/static/output/old.wav",
    }

    started = threading.Event()
    release_first = threading.Event()
    calls = {"n": 0}

    def slow_mix(proj, semitones, guide_volume, vocal_levels):
        calls["n"] += 1
        n = calls["n"]
        path = tmp_path / f"mix-{semitones}-{n}.wav"
        path.write_bytes(b"mix")
        if n == 1:
            started.set()
            release_first.wait(5)
        return str(path)

    monkeypatch.setattr("backend.routers.projects.make_master_mix", slow_mix)
    monkeypatch.setattr(
        "backend.routers.projects.master_fields",
        lambda path: {"master_audio_path": path, "master_audio_url": f"/static/output/{path}"},
    )
    monkeypatch.setattr("backend.routers.projects.prune_mix_cache", lambda *a, **k: None)
    monkeypatch.setattr(main_mod, "OUTPUT_DIR", tmp_path)

    first_status = {}

    def first():
        first_status["res"] = client.post(
            f"/api/project/{song}/mix", json={"semitones": 2, "guide_volume": 0}
        )

    worker = threading.Thread(target=first)
    worker.start()
    assert started.wait(5)
    second = client.post(f"/api/project/{song}/mix", json={"semitones": 5, "guide_volume": 0})
    assert second.status_code == 200
    assert projects[song]["semitones"] == 5
    release_first.set()
    worker.join(5)
    assert first_status["res"].status_code == 200
    assert first_status["res"].json().get("superseded") is True
    assert projects[song]["semitones"] == 5
    # Give the late write a moment if the guard failed
    time.sleep(0.05)
    assert projects[song]["semitones"] == 5
