"""Alignment vocal-source benchmark: three stems, same lyrics, fake heavy steps."""

import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from backend.services.process_watchdog import PROJECT_ROOT
from backend.tools import benchmark_alignment as bench

RATE = 8000


def _wav(path: Path, value: float = 0.2) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), np.full((RATE, 2), value, dtype="float32"), RATE)
    return path


@pytest.fixture
def song(tmp_path):
    mix = _wav(tmp_path / "song.wav", 0.3)
    lyrics = tmp_path / "lyrics.txt"
    lyrics.write_text("hello world\nsecond line\n", encoding="utf-8")
    return mix, lyrics


def _fake_separate(plan, mix, out_dir):
    value = 0.4 if plan.engine == "roformer" else 0.5
    _wav(out_dir / "vocals.wav", value)
    _wav(out_dir / "no_vocals.wav", 0.1)
    return {"seconds": 1.5, "where": "local"}


def _fake_dereverb(vocals, out_dir, engine):
    _wav(out_dir / "vocals.wav", 0.6)
    return {"seconds": 0.8, "where": "local"}


def _fake_hear(vocals):
    return {"seconds": 0.2, "where": "local", "words": 4}


def _fake_emit(vocals):
    return {"seconds": 0.3, "where": "local"}


def _fake_align(vocals, lines):
    timed = []
    for i, line in enumerate(lines):
        timed.append(
            {
                **line,
                "start_time": float(i),
                "end_time": float(i) + 0.8,
                "confidence": 0.8,
                "words": [
                    {"word": w, "start_time": float(i), "end_time": float(i) + 0.4}
                    for w in str(line["text"]).split()
                ],
            }
        )
    report = {
        "engine": "ctc",
        "mean_confidence": 0.8,
        "low_confidence_lines": 1,
        "lines_total": len(timed),
        "lines_ctc": len(timed),
        "song_pass": "ok",
    }
    return timed, report, 0.4


def test_the_three_variants_are_timed_and_the_vocals_are_kept(song, tmp_path, monkeypatch, capsys):
    mix, lyrics = song
    monkeypatch.setattr(bench, "separate_vocals", _fake_separate)
    monkeypatch.setattr(bench, "dereverb_vocals", _fake_dereverb)
    monkeypatch.setattr(bench, "hear_vocals", _fake_hear)
    monkeypatch.setattr(bench, "emit_vocals", _fake_emit)
    monkeypatch.setattr(bench, "align_vocals", _fake_align)
    monkeypatch.setattr(
        bench, "lyrics_agreement", lambda vocals, lines: {"match": 0.91, "lyrics_heard": 0.9}
    )

    out = tmp_path / "out"
    code = bench.main(
        [
            "--mix",
            str(mix),
            "--lyrics",
            str(lyrics),
            "--out",
            str(out),
            "--json",
            str(out / "x.json"),
        ]
    )
    assert code == 0
    payload = json.loads((out / "results.json").read_text())
    names = [row["variant"] for row in payload["results"]]
    assert names == ["balanced", "stem-fission", "stem-fission-dereverb"]
    assert all(row["low_confidence_lines"] == 1 for row in payload["results"])
    assert all(row["lyrics_check"]["match"] == 0.91 for row in payload["results"])
    for name in names:
        assert (out / name / "vocals.wav").is_file()
    table = (out / "results.md").read_text()
    assert "needs review" in table and "balanced" in table
    printed = capsys.readouterr().out
    assert "stem-fission-dereverb" in printed
    saved = json.loads((out / "x.json").read_text())
    assert saved["results"][2]["dereverb_engine"] == "stem-fission"


def test_both_de_reverb_models_make_two_c_variants(song, tmp_path, monkeypatch):
    mix, lyrics = song
    engines: list[str] = []

    def dereverb(vocals, out_dir, engine):
        engines.append(engine)
        return _fake_dereverb(vocals, out_dir, engine)

    monkeypatch.setattr(bench, "separate_vocals", _fake_separate)
    monkeypatch.setattr(bench, "dereverb_vocals", dereverb)
    monkeypatch.setattr(bench, "hear_vocals", _fake_hear)
    monkeypatch.setattr(bench, "emit_vocals", _fake_emit)
    monkeypatch.setattr(bench, "align_vocals", _fake_align)
    monkeypatch.setattr(bench, "lyrics_agreement", lambda vocals, lines: None)

    out = tmp_path / "out"
    assert (
        bench.main(
            ["--mix", str(mix), "--lyrics", str(lyrics), "--out", str(out), "--dereverb", "both"]
        )
        == 0
    )
    names = [row["variant"] for row in json.loads((out / "results.json").read_text())["results"]]
    assert names == [
        "balanced",
        "stem-fission",
        "stem-fission-dereverb-stem-fission",
        "stem-fission-dereverb-roformer",
    ]
    assert engines == ["stem-fission", "roformer"]


def test_modal_off_runs_the_local_workers(tmp_path, monkeypatch):
    mix = _wav(tmp_path / "song.wav")
    seen: list[list[str]] = []

    def fake_run(cmd, label):
        seen.append(cmd)
        out = Path(cmd[cmd.index("--out") + 1])
        _wav(out / "vocals.wav")
        if "no_vocals.wav" not in str(cmd):
            _wav(out / "no_vocals.wav")

    monkeypatch.setattr(bench, "_on_modal", lambda: False)
    monkeypatch.setattr(bench, "_run_worker", fake_run)
    plan = bench._plan_balanced()
    bench.separate_vocals(plan, mix, tmp_path / "a")
    bench.separate_vocals(bench._plan_stem_fission(), mix, tmp_path / "b")
    bench.dereverb_vocals(tmp_path / "b" / "vocals.wav", tmp_path / "c", "stem-fission")
    workers = [" ".join(cmd) for cmd in seen]
    assert any("roformer_worker" in w for w in workers)
    assert any("stem_fission_worker" in w for w in workers)
    assert any("dereverb_worker" in w for w in workers)


def test_modal_on_asks_the_cloud_and_does_not_run_workers_here(tmp_path, monkeypatch):
    mix = _wav(tmp_path / "song.wav")
    called: list[str] = []

    def fake_separate(plan, audio_file, out_dir, on_line, cancel_event, **kwargs):
        called.append(plan.engine)
        _wav(out_dir / "vocals.wav")
        return type("Outcome", (), {"returncode": 0, "reason": None})()

    def fake_dereverb(vocals_file, out_dir, engine, on_line, cancel_event, **kwargs):
        called.append(f"dereverb:{engine}")
        _wav(out_dir / "vocals.wav")
        return type("Outcome", (), {"returncode": 0, "reason": None})()

    monkeypatch.setattr(bench, "_on_modal", lambda: True)
    monkeypatch.setattr(
        bench, "_run_worker", lambda cmd, label: (_ for _ in ()).throw(AssertionError(cmd))
    )
    monkeypatch.setattr("backend.services.remote_separation.run_remote", fake_separate)
    monkeypatch.setattr("backend.services.remote_dereverb.run_remote", fake_dereverb)

    bench.separate_vocals(bench._plan_balanced(), mix, tmp_path / "a")
    bench.dereverb_vocals(tmp_path / "a" / "vocals.wav", tmp_path / "c", "roformer")
    assert called == ["roformer", "dereverb:roformer"]


def test_the_module_loads_a_library_song_in_a_fresh_interpreter(tmp_path):
    """python -m must not import backend.main first: project_store used to import it
    while it was still loading, and the pipeline then asked for get_project_or_404."""
    env = os.environ.copy()
    env["KARAOKE_DATA_DIR"] = str(tmp_path / "data")
    done = subprocess.run(
        [
            sys.executable,
            "-m",
            "backend.tools.benchmark_alignment",
            "--project",
            "missing",
            "--out",
            str(tmp_path / "out"),
        ],
        cwd=PROJECT_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )
    assert "ImportError" not in done.stderr
    assert "get_project_or_404" not in done.stderr
    assert done.returncode != 0
    assert "No such song: missing" in done.stderr


def test_a_library_song_supplies_the_mix_and_the_lines(tmp_path, monkeypatch):
    from backend import config
    from backend.project_store import projects

    mix = _wav(config.DOWNLOADS_DIR / "song1.wav")
    projects["song1"] = {
        "id": "song1",
        "title": "Song",
        "audio_path": str(mix),
        "lines": [{"text": "hello world", "start_time": 1.0, "end_time": 2.0, "words": []}],
    }
    audio, lines, title = bench.load_project("song1")
    assert audio == mix and title == "Song"
    assert lines[0]["text"] == "hello world"
    assert "has_word_sync" not in lines[0]


def test_plain_lyrics_and_lrc_both_load(tmp_path):
    plain = tmp_path / "plain.txt"
    plain.write_text("hello world\nsecond line\n", encoding="utf-8")
    loaded = bench.load_lyrics(plain)
    assert [line["text"] for line in loaded] == ["hello world", "second line"]

    lrc = tmp_path / "song.lrc"
    lrc.write_text("[00:01.00] hello world\n[00:04.00] second line\n", encoding="utf-8")
    timed = bench.load_lyrics(lrc)
    assert timed[0]["start_time"] == pytest.approx(1.0)
    assert timed[1]["text"] == "second line"
