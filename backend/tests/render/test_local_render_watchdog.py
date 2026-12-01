"""A local render that hangs is stopped: on a cancel, at the time limit, or when FFmpeg stops
reporting progress. Before, the render only looked at the cancel when FFmpeg printed a line,
so a hung FFmpeg kept its job slot and the song's render for good."""

import subprocess
import sys
import threading
import time

import pytest

from backend.services import video_renderer
from backend.services.video_renderer import VideoRenderer

# Reports once, then says nothing more and never ends
_HANGS = "import sys, time; print('out_time_ms=500000', flush=True); time.sleep(600)"
# Keeps reporting, and never ends either
_NEVER_ENDS = (
    "import time\nwhile True:\n    print('out_time_ms=500000', flush=True)\n    time.sleep(0.05)\n"
)


def _render(tmp_path, monkeypatch, script, cancel_event=None):
    ass = tmp_path / "song.ass"
    ass.write_text("[Script Info]\nPlayResX: 1920\nPlayResY: 1080\n", encoding="utf-8")
    audio = tmp_path / "song.wav"
    audio.write_bytes(b"RIFF")
    real_popen = subprocess.Popen
    started: list[subprocess.Popen] = []

    def fake_ffmpeg(_cmd, *args, **kwargs):
        started.append(real_popen([sys.executable, "-c", script], *args, **kwargs))
        return started[-1]

    monkeypatch.setattr("subprocess.Popen", fake_ffmpeg)
    began = time.monotonic()
    try:
        VideoRenderer(output_dir=tmp_path).render_video(
            audio_path=str(audio),
            ass_subtitles_path=str(ass),
            output_mp4_path=tmp_path / "song.mp4",
            duration=1.0,
            cancel_event=cancel_event,
        )
    finally:
        assert started[0].poll() is not None  # never left running
        assert time.monotonic() - began < 20
    return started[0]


def test_a_render_that_stops_reporting_is_stopped(tmp_path, monkeypatch):
    monkeypatch.setenv("RENDER_STALL_SEC", "1")

    with pytest.raises(RuntimeError, match="no progress for 1 seconds"):
        _render(tmp_path, monkeypatch, _HANGS)

    assert not (tmp_path / "song.mp4").exists()


def test_a_render_that_runs_past_the_limit_is_stopped(tmp_path, monkeypatch):
    monkeypatch.setenv("RENDER_TIMEOUT_SEC", "1")

    with pytest.raises(RuntimeError, match=r"stopped after 1 seconds \(RENDER_TIMEOUT_SEC\)"):
        _render(tmp_path, monkeypatch, _NEVER_ENDS)


def test_a_cancel_stops_a_render_that_prints_nothing(tmp_path, monkeypatch):
    cancel = threading.Event()
    threading.Timer(0.5, cancel.set).start()

    with pytest.raises(RuntimeError, match="cancelled by user"):
        _render(tmp_path, monkeypatch, _HANGS, cancel_event=cancel)


@pytest.mark.parametrize(
    ("value", "expected"),
    [("", 600.0), ("abc", 600.0), ("-5", 600.0), ("90", 90.0), ("0", float("inf"))],
)
def test_the_stall_limit_is_read_from_the_environment(monkeypatch, value, expected):
    monkeypatch.setenv("RENDER_STALL_SEC", value)

    assert video_renderer.render_stall_seconds() == expected


def test_the_time_limit_defaults_to_four_hours(monkeypatch):
    monkeypatch.delenv("RENDER_TIMEOUT_SEC", raising=False)

    assert video_renderer.render_timeout_seconds() == 4 * 3600
