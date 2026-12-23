"""Listening on the server's own CPU (backend.services.local_listening): the setting, when it
runs, what it keeps, and that a failure never stops a song. The worker is a stand-in script,
so no model runs here."""

import json
import sys
import threading
import time

import pytest

from backend.services import local_listening, still_going, transcript_cache
from backend.tests.helpers.heard import REAL

# Stands in for backend.workers.transcribe_worker: reports a stage, then writes REAL
_GOOD = """
import json, sys, time
out = sys.argv[1]
print(json.dumps({"event": "stage", "detail": "Listening...", "done": 1, "total": 2}),
      file=sys.stderr, flush=True)
with open(out, "w") as handle:
    handle.write(sys.argv[2])
print(json.dumps({"event": "stage", "detail": "Done", "done": 2, "total": 2}),
      file=sys.stderr, flush=True)
"""
_BROKEN = """
import json, sys
print(json.dumps({"event": "error", "detail": "no model"}), file=sys.stderr, flush=True)
sys.exit(3)
"""
_SLOW = """
import time
time.sleep(30)
"""


@pytest.fixture(autouse=True)
def _fresh():
    local_listening.forget_failures()
    yield
    local_listening.forget_failures()


@pytest.fixture
def can_listen(monkeypatch):
    monkeypatch.setenv("LISTEN_ON_SERVER", "small")
    monkeypatch.setattr(local_listening, "package_available", lambda name: True)


def _worker(monkeypatch, script: str) -> list[str]:
    """Runs ``script`` in the worker's place; the models it was asked for."""
    asked: list[str] = []

    def command(vocals_path, out, model):
        asked.append(model)
        return [sys.executable, "-c", script, str(out), json.dumps(REAL)]

    monkeypatch.setattr(local_listening, "worker_command", command)
    return asked


def _vocals(tmp_path, data=b"RIFF-vocals"):
    path = tmp_path / "vocals.wav"
    path.write_bytes(data)
    return str(path)


def test_the_setting_names_a_model_or_off(monkeypatch):
    for value, model in (
        ("small", "small"),
        ("BASE", "base"),
        (" base ", "base"),
        ("off", "off"),
        ("0", "off"),
        ("large-v3", "small"),  # only the two a home server can run
        ("", "small"),
    ):
        monkeypatch.setenv("LISTEN_ON_SERVER", value)
        assert local_listening.chosen_model() == model, value
    monkeypatch.delenv("LISTEN_ON_SERVER")
    assert local_listening.chosen_model() == "small"


def test_it_listens_only_when_the_owner_lets_it_and_it_can(monkeypatch, can_listen):
    assert local_listening.status() == (True, None)
    monkeypatch.setattr(local_listening, "package_available", lambda name: False)
    ready, why = local_listening.status()
    assert not ready and "faster-whisper" in why
    monkeypatch.setattr(local_listening, "package_available", lambda name: True)
    monkeypatch.setenv("LISTEN_ON_SERVER", "off")
    assert local_listening.status() == (False, "Listening on this server is off")
    monkeypatch.setenv("LISTEN_ON_SERVER", "base")
    monkeypatch.setenv("LYRIC_CHECK", "0")
    assert not local_listening.status()[0]


def test_the_worker_listens_on_the_cpu_with_the_chosen_model(monkeypatch, tmp_path):
    monkeypatch.setenv("LISTEN_MODEL_DIR", str(tmp_path / "whisper"))
    monkeypatch.setenv("LISTEN_ALLOW_DOWNLOAD", "0")
    cmd = local_listening.worker_command(str(tmp_path / "v.wav"), tmp_path / "t.json", "base")
    assert cmd[1:4] == ["-u", "-m", "backend.workers.transcribe_worker"]
    assert cmd[cmd.index("--model") + 1] == "base"
    assert cmd[cmd.index("--device") + 1] == "cpu"
    assert cmd[cmd.index("--allow-download") + 1] == "0"
    assert cmd[cmd.index("--model-dir") + 1] == str((tmp_path / "whisper").resolve())
    assert int(cmd[cmd.index("--cpu-threads") + 1]) >= 1


def test_what_it_hears_is_kept_like_a_cloud_transcript(monkeypatch, tmp_path, can_listen):
    asked = _worker(monkeypatch, _GOOD)
    vocals = _vocals(tmp_path)
    seen = []

    assert local_listening.ensure(vocals, lambda pct, detail: seen.append((pct, detail)))
    assert transcript_cache.load(vocals) == REAL
    assert asked == ["small"]
    assert seen == [(50.0, "Listening..."), (100.0, "Done")]
    # Heard once: the same stem is not listened to again
    assert local_listening.ensure(vocals)
    assert asked == ["small"]


def test_a_stem_the_cloud_listened_to_is_left_alone(monkeypatch, tmp_path, can_listen):
    asked = _worker(monkeypatch, _GOOD)
    vocals = _vocals(tmp_path)
    transcript_cache.store(b"RIFF-vocals", json.dumps(REAL).encode())
    assert local_listening.ensure(vocals)
    assert asked == []


def test_nothing_runs_when_it_may_not(monkeypatch, tmp_path):
    asked = _worker(monkeypatch, _GOOD)
    assert not local_listening.ensure(_vocals(tmp_path))  # off in the test environment
    assert asked == []


def test_a_failed_listen_is_not_tried_again_until_restart(monkeypatch, tmp_path, can_listen):
    asked = _worker(monkeypatch, _BROKEN)
    vocals = _vocals(tmp_path)
    assert not local_listening.ensure(vocals)
    assert not local_listening.ensure(vocals)
    assert asked == ["small"]
    assert transcript_cache.load(vocals) is None
    # New stems are tried, and so is the old one once the failures are forgotten
    other = tmp_path / "other.wav"
    other.write_bytes(b"RIFF-other")
    assert not local_listening.ensure(str(other))
    local_listening.forget_failures()
    assert not local_listening.ensure(vocals)
    assert asked == ["small", "small", "small"]


def test_a_transcript_it_cannot_read_counts_as_a_failure(monkeypatch, tmp_path, can_listen):
    def command(vocals_path, out, model):
        return [sys.executable, "-c", _GOOD, str(out), "<html>not a transcript</html>"]

    monkeypatch.setattr(local_listening, "worker_command", command)
    vocals = _vocals(tmp_path)
    assert not local_listening.ensure(vocals)
    assert transcript_cache.load(vocals) is None


def test_errors_never_reach_the_song(monkeypatch, tmp_path, can_listen):
    def broken(*args, **kwargs):
        raise OSError("no such interpreter")

    monkeypatch.setattr(local_listening, "listen", broken)
    assert not local_listening.ensure(_vocals(tmp_path))
    assert not local_listening.ensure(str(tmp_path / "missing.wav"))


def test_a_cancel_stops_the_worker(monkeypatch, tmp_path, can_listen):
    _worker(monkeypatch, _SLOW)
    cancel = threading.Event()
    threading.Timer(0.3, cancel.set).start()
    started = time.monotonic()
    with pytest.raises(local_listening.ListeningCancelled):
        local_listening.ensure(_vocals(tmp_path), cancel_event=cancel)
    assert time.monotonic() - started < 10


_LOADS_FIRST = """
import json, sys, time
time.sleep(0.4)  # the model loads: nothing is said
print(json.dumps({"event": "stage", "detail": "Listening...", "done": 1, "total": 2}),
      file=sys.stderr, flush=True)
time.sleep(0.4)
with open(sys.argv[1], "w") as handle:
    handle.write(sys.argv[2])
"""


def test_a_quiet_listen_says_its_last_progress_again(monkeypatch, tmp_path, can_listen):
    """The song's heartbeat is written with its progress, and the model loads for a while
    before the worker's first word: the song's screen said the server had gone quiet."""
    monkeypatch.setattr(still_going, "EVERY_SECONDS", 0.05)
    _worker(monkeypatch, _LOADS_FIRST)
    seen = []

    assert local_listening.ensure(_vocals(tmp_path), lambda pct, detail: seen.append((pct, detail)))

    first_word = seen.index((50.0, "Listening..."))
    # Before the worker's first word there is no figure to repeat, only "still at it"
    assert first_word >= 3 and set(seen[:first_word]) == {(None, "")}
    # And after it, that word again until the transcript is written
    assert seen[first_word:].count((50.0, "Listening...")) >= 3
    said = len(seen)
    time.sleep(0.15)
    assert len(seen) == said


def test_waiting_for_another_songs_listening_is_not_silence(monkeypatch, tmp_path, can_listen):
    monkeypatch.setattr(still_going, "EVERY_SECONDS", 0.05)
    _worker(monkeypatch, _GOOD)
    seen = []
    with local_listening.LISTEN_SEMAPHORE:
        listener = threading.Thread(
            target=local_listening.ensure,
            args=(_vocals(tmp_path), lambda pct, detail: seen.append((pct, detail))),
        )
        listener.start()
        time.sleep(0.3)
        assert len(seen) >= 3 and set(seen) == {(None, "")}
    listener.join(timeout=10)
    assert not listener.is_alive()


def test_a_stalled_worker_is_stopped_and_remembered(monkeypatch, tmp_path, can_listen):
    _worker(monkeypatch, _SLOW)
    monkeypatch.setenv("LISTEN_STALL_SEC", "0.5")
    vocals = _vocals(tmp_path)
    started = time.monotonic()
    assert not local_listening.ensure(vocals)
    assert time.monotonic() - started < 10
    assert not local_listening.ensure(vocals)  # without waiting again
    assert time.monotonic() - started < 10


def test_the_intake_listens_before_it_chooses_the_lyrics(monkeypatch, tmp_path, can_listen):
    from backend import pipeline

    _worker(monkeypatch, _GOOD)
    vocals = _vocals(tmp_path)
    steps = []
    pipeline.listen_to_vocals(vocals, lambda *args: steps.append(args))
    assert transcript_cache.load(vocals) == REAL
    assert steps[0] == ("fetching_lyrics", 72, "Listening to the words that are sung...")
    assert [step[1] for step in steps] == [72, 74, 76]
    # Heard already: no step at all
    steps.clear()
    pipeline.listen_to_vocals(vocals, lambda *args: steps.append(args))
    assert steps == []


def test_a_cancelled_listen_cancels_the_intake(monkeypatch, tmp_path, can_listen):
    from backend import pipeline

    def cancelled(*args, **kwargs):
        raise local_listening.ListeningCancelled("cancelled")

    monkeypatch.setattr(local_listening, "ensure", cancelled)
    with pytest.raises(RuntimeError, match="cancelled by user"):
        pipeline.listen_to_vocals(_vocals(tmp_path), lambda *args: None)


def test_a_resync_listens_to_a_song_made_before(monkeypatch, tmp_path, can_listen):
    from backend import realignment

    _worker(monkeypatch, _GOOD)
    vocals = _vocals(tmp_path)
    details = []
    realignment._listen(vocals, lambda **fields: details.append(fields), threading.Event())
    assert transcript_cache.load(vocals) == REAL
    assert details[0] == {"detail": "Listening to the words that are sung…"}

    def cancelled(*args, **kwargs):
        raise local_listening.ListeningCancelled("cancelled")

    monkeypatch.setattr(local_listening, "ensure", cancelled)
    with pytest.raises(realignment.RealignmentCancelled):
        realignment._listen(_vocals(tmp_path, b"RIFF-new"), lambda **f: None, threading.Event())
