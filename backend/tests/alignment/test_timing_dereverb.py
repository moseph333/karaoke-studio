"""Keep de-reverbed lyric timing only when it scores better, and fall back on failure."""

import numpy as np
import soundfile as sf

from backend.services import timing_dereverb as timing

RATE = 8000


def _report(mean, low):
    return {"mean_confidence": mean, "low_confidence_lines": low, "engine": "ctc"}


def test_dry_timing_is_kept_only_when_confidence_rises_and_review_does_not():
    original = _report(0.73, 60)
    assert timing.prefer_dereverb(original, _report(0.81, 24))
    assert timing.prefer_dereverb(original, _report(0.81, 60))
    assert not timing.prefer_dereverb(original, _report(0.73, 24))
    assert not timing.prefer_dereverb(original, _report(0.70, 10))
    assert not timing.prefer_dereverb(original, _report(0.81, 61))
    assert not timing.prefer_dereverb(original, _report(None, 10))


def test_off_leaves_the_original_timing_alone(monkeypatch):
    monkeypatch.delenv("TIMING_DEREVERB", raising=False)
    lines = [{"text": "hello"}]
    report = _report(0.7, 2)
    kept = timing.maybe_improve("vocals.wav", {"lines": lines}, lines, report, "aligned")
    assert kept == (lines, report, "aligned", None)


def test_a_better_dry_pass_replaces_the_timing(monkeypatch, tmp_path):
    monkeypatch.setenv("TIMING_DEREVERB", "auto")
    vocals = tmp_path / "vocals.wav"
    sf.write(str(vocals), np.zeros((RATE, 2), dtype="float32"), RATE)
    original_lines = [{"text": "wet"}]
    dry_lines = [{"text": "dry"}]

    def fake_time(vocals_path, lyric_data, progress, cancel_event):
        return dry_lines, _report(0.81, 24), "aligned"

    monkeypatch.setattr(timing, "_time_dry_vocal", fake_time)
    lines, report, kind, note = timing.maybe_improve(
        str(vocals),
        {"lines": original_lines},
        original_lines,
        _report(0.73, 60),
        "aligned",
    )
    assert lines == dry_lines
    assert report["mean_confidence"] == 0.81
    assert kind == "aligned"
    assert note["chosen"] == "dereverb"
    assert note["original"] == {"mean_confidence": 0.73, "low_confidence_lines": 60}
    assert note["dereverb"] == {"mean_confidence": 0.81, "low_confidence_lines": 24}
    assert vocals.is_file()


def test_a_worse_dry_pass_keeps_the_original_timing(monkeypatch, tmp_path):
    monkeypatch.setenv("TIMING_DEREVERB", "auto")
    original_lines = [{"text": "dry song"}]

    monkeypatch.setattr(
        timing,
        "_time_dry_vocal",
        lambda *args, **kwargs: ([{"text": "wrecked"}], _report(0.42, 80), "aligned"),
    )
    lines, report, _, note = timing.maybe_improve(
        str(tmp_path / "vocals.wav"),
        {"lines": original_lines},
        original_lines,
        _report(0.865, 4),
        "aligned",
    )
    assert lines == original_lines
    assert report["mean_confidence"] == 0.865
    assert note["chosen"] == "original"
    assert note["dereverb"]["mean_confidence"] == 0.42


def test_a_de_reverb_failure_keeps_the_original_timing(monkeypatch):
    monkeypatch.setenv("TIMING_DEREVERB", "auto")
    original_lines = [{"text": "hello"}]
    report = _report(0.7, 3)

    def boom(*args, **kwargs):
        raise RuntimeError("weights missing")

    monkeypatch.setattr(timing, "_time_dry_vocal", boom)
    lines, kept, kind, note = timing.maybe_improve(
        "vocals.wav", {"lines": original_lines}, original_lines, report, "aligned"
    )
    assert (lines, kept, kind) == (original_lines, report, "aligned")
    assert note["chosen"] == "original"
    assert note["error"] == "weights missing"
    assert note["dereverb"] is None
