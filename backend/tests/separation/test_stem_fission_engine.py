"""Stem Fission as an opt-in engine for Balanced and Best.

Default presets stay RoFormer. SEPARATION_STEM_FISSION names the presets that switch.
The worker runs against a stand-in stem_fission package; real weights never download.
"""

import json
import subprocess
import sys
import types
from pathlib import Path
from typing import ClassVar

import numpy as np
import pytest
import soundfile as sf

from backend.services import separation_presets as presets
from backend.services import separator as separator_mod
from backend.services.separator import AudioSeparator
from backend.workers import stem_fission_worker as worker

RATE = 8000


def _write_wav(path: Path, value: float = 0.2, frames: int = 400) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), np.full((frames, 2), value, dtype="float32"), RATE)
    return path


class FakeSeparator:
    overlap = 2
    loaded: ClassVar[list[tuple]] = []

    def __init__(self):
        self._separate_chunk = lambda chunk: chunk

    @classmethod
    def from_pretrained(cls, model="v1-Large", **kwargs):
        cls.loaded.append((model, kwargs))
        return cls()

    def separate(self, waveform, sample_rate):
        return {"vocals": waveform * 0.4}


@pytest.fixture
def fake_stem_fission(monkeypatch):
    FakeSeparator.loaded = []
    package = types.ModuleType("stem_fission")
    package.StemSeparator = FakeSeparator
    package.load_audio = lambda path: (_ for _ in ()).throw(RuntimeError("unused"))
    monkeypatch.setitem(sys.modules, "stem_fission", package)
    return FakeSeparator


def _events(capsys) -> list[dict]:
    err = capsys.readouterr().err
    return [json.loads(line) for line in err.splitlines() if line.startswith('{"event"')]


def test_default_presets_stay_roformer():
    assert presets.preset_plan("balanced").engine == "roformer"
    assert presets.preset_plan("best").engine == "roformer"
    assert presets.preset_plan("balanced").label == "Balanced · Mel-Band RoFormer"
    assert presets.preset_plan("best").label == "Best · RoFormer ensemble"
    assert presets.stem_fission_presets() == ()


def test_stem_fission_can_take_balanced_best_or_both(monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", " Balanced , best ")
    balanced = presets.preset_plan("balanced")
    best = presets.preset_plan("best")
    assert (balanced.engine, balanced.models, balanced.label) == (
        "stem_fission",
        ("v1-Small",),
        "Balanced · Stem Fission Small",
    )
    assert (best.engine, best.models, best.label) == (
        "stem_fission",
        ("v1-Large",),
        "Best · Stem Fission Large",
    )
    assert balanced.params["quality"] == "medium"
    assert best.params["quality"] == "highest"
    assert [p.preset for p in presets.fallback_chain(best)] == ["best", "balanced", "fast"]
    assert presets.fallback_chain(best)[1].engine == "stem_fission"

    monkeypatch.setenv("SEPARATION_STEM_FISSION", "best")
    assert presets.preset_plan("balanced").engine == "roformer"
    assert presets.preset_plan("best").engine == "stem_fission"
    assert presets.fallback_chain(presets.preset_plan("best"))[1].engine == "roformer"


def test_stem_fission_models_and_quality_are_read_from_the_environment(monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "balanced,best")
    monkeypatch.setenv("SEPARATION_STEM_FISSION_BALANCED", "v1-Large")
    monkeypatch.setenv("SEPARATION_STEM_FISSION_BEST", "v1-small")
    monkeypatch.setenv("SEPARATION_STEM_FISSION_QUALITY", "HIGH")
    assert presets.preset_plan("balanced").models == ("v1-Large",)
    assert presets.preset_plan("best").models == ("v1-Small",)
    assert presets.preset_plan("balanced").params["quality"] == "high"
    monkeypatch.setenv("SEPARATION_STEM_FISSION_BALANCED", "unknown")
    assert presets.stem_fission_model("balanced") == "v1-Small"


def test_stem_fission_availability_explains_what_is_missing(monkeypatch, tmp_path):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "balanced")
    monkeypatch.setenv("STEM_FISSION_MODEL_DIR", str(tmp_path))
    plan = presets.preset_plan("balanced")
    installed = {"stem_fission": False, "torch": True}
    monkeypatch.setattr(presets, "package_available", lambda name: installed.get(name, False))

    ready, why = presets.plan_status(plan)
    assert not ready
    assert "stem-fission is not installed" in why
    installed.update(stem_fission=True, torch=False)
    assert presets.plan_status(plan) == (False, "PyTorch is not installed")

    installed["torch"] = True
    monkeypatch.setenv("SEPARATION_ALLOW_DOWNLOAD", "0")
    ready, why = presets.plan_status(plan)
    assert not ready
    assert "automatic download is disabled" in why
    for name in presets.stem_fission_weights("v1-Small"):
        (tmp_path / name).write_bytes(b"weights")
    assert presets.plan_status(plan) == (True, None)

    # With Modal on, the cloud GPU runs Stem Fission: this server needs neither package nor weights
    monkeypatch.setenv("SEPARATION_REMOTE", "modal")
    monkeypatch.setattr(presets, "package_available", lambda name: False)
    monkeypatch.setattr(presets, "remote_status", lambda: (False, "no modal"))
    assert presets.plan_status(plan) == (False, "no modal")
    monkeypatch.setattr(presets, "remote_status", lambda: (True, None))
    assert presets.plan_status(plan) == (True, None)
    assert presets.estimate_seconds("balanced", 100) == presets.estimate_remote_seconds(
        "balanced", 100
    )


def test_estimates_follow_the_stem_fission_model(monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "balanced,best")
    small = presets.STEM_FISSION_CPU_REALTIME_FACTORS["v1-Small"]
    large = presets.STEM_FISSION_CPU_REALTIME_FACTORS["v1-Large"]
    assert presets.cpu_realtime_factor("balanced") == small
    assert presets.cpu_realtime_factor("best") == large
    assert presets.model_label("v1-Small") == "Stem Fission Small"
    assert presets.model_label("v1-Large") == "Stem Fission Large"


def test_worker_writes_vocals_and_the_mixture_minus_vocals(tmp_path, capsys, fake_stem_fission):
    audio = _write_wav(tmp_path / "song.wav", 0.5)
    args = [
        "--audio",
        str(audio),
        "--out",
        str(tmp_path / "out"),
        "--model",
        "v1-Small",
        "--quality",
        "medium",
        "--model-dir",
        str(tmp_path / "models"),
        "--allow-download",
        "1",
    ]
    assert worker.main(args) == worker.EXIT_OK
    vocals, rate = sf.read(str(tmp_path / "out" / "vocals.wav"), always_2d=True)
    instrumental, _ = sf.read(str(tmp_path / "out" / "no_vocals.wav"), always_2d=True)
    mix, _ = sf.read(str(audio), always_2d=True)
    assert rate == RATE
    np.testing.assert_allclose(vocals, mix * 0.4, atol=1e-5)
    np.testing.assert_allclose(instrumental, mix - vocals, atol=1e-5)
    assert fake_stem_fission.loaded[0][0] == "v1-Small"
    assert fake_stem_fission.loaded[0][1]["stems"] == ["vocals"]
    events = _events(capsys)
    assert events[-1] == {"event": "stage", "pct": 100, "detail": "Stems ready"}


def test_worker_never_downloads_when_downloads_are_disabled(tmp_path, capsys, fake_stem_fission):
    audio = _write_wav(tmp_path / "song.wav")
    args = [
        "--audio",
        str(audio),
        "--out",
        str(tmp_path / "out"),
        "--model",
        "v1-Large",
        "--model-dir",
        str(tmp_path / "models"),
        "--allow-download",
        "0",
    ]
    assert worker.main(args) == worker.EXIT_WEIGHTS_MISSING
    error = _events(capsys)[-1]
    assert (error["event"], error["code"]) == ("error", "weights_missing")
    assert fake_stem_fission.loaded == []


def test_worker_reports_a_missing_package(tmp_path, capsys, monkeypatch):
    monkeypatch.setitem(sys.modules, "stem_fission", None)
    audio = _write_wav(tmp_path / "song.wav")
    code = worker.main(
        [
            "--audio",
            str(audio),
            "--out",
            str(tmp_path / "out"),
            "--model",
            "v1-Small",
            "--model-dir",
            str(tmp_path / "models"),
        ]
    )
    assert code == worker.EXIT_IMPORT
    assert _events(capsys)[-1]["code"] == "import"


FAKE_STEM_FISSION = r"""
import json, os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
mode = os.environ.get("FAKE_STEM_FISSION_MODE", "ok")

def event(**fields):
    sys.stderr.write(json.dumps(fields) + "\n")
    sys.stderr.flush()

event(event="stage", detail="Loading Stem Fission")
event(event="stage", pct=0, detail="Stem Fission separating stems")
if mode == "fail":
    event(event="error", code="failed", detail="Stem Fission failed on purpose")
    sys.exit(5)
for name in ("vocals.wav", "no_vocals.wav"):
    with open(os.path.join(out, name), "wb") as f:
        f.write(b"RIFF" + b"S" * 200)
event(event="stage", pct=100, detail="Stems ready")
"""

FAKE_DEMUCS = r"""
import os, sys
args = sys.argv[1:]
out = args[args.index("-o") + 1]
dest = os.path.join(out, "htdemucs", "song")
os.makedirs(dest, exist_ok=True)
for name in ("vocals.wav", "no_vocals.wav"):
    with open(os.path.join(dest, name), "wb") as f:
        f.write(b"RIFF" + b"D" * 200)
"""

FAKE_ROFORMER = r"""
import json, os, sys
args = sys.argv[1:]
out = args[args.index("--out") + 1]
os.makedirs(out, exist_ok=True)
sys.stderr.write(json.dumps({"event": "stage", "pct": 100, "detail": "Stems ready"}) + "\n")
for name in ("vocals.wav", "no_vocals.wav"):
    with open(os.path.join(out, name), "wb") as f:
        f.write(b"RIFF" + b"R" * 200)
"""


@pytest.fixture
def engines(tmp_path, monkeypatch):
    scripts = tmp_path / "engines"
    scripts.mkdir()
    (scripts / "demucs.py").write_text(FAKE_DEMUCS)
    (scripts / "roformer.py").write_text(FAKE_ROFORMER)
    (scripts / "stem_fission.py").write_text(FAKE_STEM_FISSION)
    state = types.SimpleNamespace(calls=[])
    real_popen = subprocess.Popen

    def popen(cmd, *args, **kwargs):
        state.calls.append(list(cmd))
        if cmd[:4] == [sys.executable, "-u", "-m", "demucs"]:
            cmd = [sys.executable, str(scripts / "demucs.py"), *cmd[4:]]
        elif "backend.workers.roformer_worker" in cmd:
            cmd = [sys.executable, str(scripts / "roformer.py"), *cmd[4:]]
        elif "backend.workers.stem_fission_worker" in cmd:
            cmd = [sys.executable, str(scripts / "stem_fission.py"), *cmd[4:]]
        return real_popen(cmd, *args, **kwargs)

    monkeypatch.setattr(subprocess, "Popen", popen)
    monkeypatch.setattr(separator_mod, "plan_status", lambda plan: (True, None))
    return state


def _modules(calls) -> list[str]:
    names = []
    for cmd in calls:
        if "backend.workers.stem_fission_worker" in cmd:
            names.append("stem_fission")
        elif "backend.workers.roformer_worker" in cmd:
            names.append("roformer")
        elif "demucs" in cmd:
            names.append("demucs")
    return names


def test_balanced_runs_the_stem_fission_worker_when_asked(tmp_path, engines, monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "balanced")
    monkeypatch.setenv("STEM_FISSION_MODEL_DIR", str(tmp_path / "sf-models"))
    result = AudioSeparator(output_base_dir=tmp_path / "stems").separate_stems(
        str(_write_wav(tmp_path / "song.wav")), "trk", model_name="balanced"
    )
    assert _modules(engines.calls) == ["stem_fission"]
    cmd = engines.calls[0]
    assert cmd[cmd.index("--model") + 1] == "v1-Small"
    assert cmd[cmd.index("--quality") + 1] == "medium"
    assert Path(cmd[cmd.index("--model-dir") + 1]) == (tmp_path / "sf-models").resolve()
    info = result["separation"]
    assert (info["preset"], info["engine"], info["models"]) == (
        "balanced",
        "stem_fission",
        ["v1-Small"],
    )
    assert info["label"] == "Balanced · Stem Fission Small"


def test_failed_stem_fission_falls_back_best_to_balanced_to_fast(tmp_path, engines, monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "best")
    monkeypatch.setenv("FAKE_STEM_FISSION_MODE", "fail")
    result = AudioSeparator(output_base_dir=tmp_path / "stems").separate_stems(
        str(_write_wav(tmp_path / "song.wav")), "trk", model_name="best"
    )
    assert _modules(engines.calls) == ["stem_fission", "roformer"]
    assert result["separation"]["preset"] == "balanced"
    assert result["separation"]["engine"] == "roformer"
    assert "Best · Stem Fission Large" in result["separation"]["fallback_reason"]


def test_unavailable_stem_fission_is_skipped_without_launching_it(tmp_path, engines, monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "balanced,best")
    monkeypatch.setattr(separator_mod, "plan_status", presets.plan_status)
    monkeypatch.setattr(presets, "package_available", lambda name: name != "stem_fission")
    result = AudioSeparator(output_base_dir=tmp_path / "stems").separate_stems(
        str(_write_wav(tmp_path / "song.wav")), "trk", model_name="best"
    )
    # Best and Balanced cannot run Stem Fission; Fast still can
    assert _modules(engines.calls) == ["demucs"]
    assert result["separation"]["preset"] == "fast"
    reason = result["separation"]["fallback_reason"]
    assert "stem-fission is not installed" in reason


def test_modal_off_runs_stem_fission_on_this_server(tmp_path, engines, monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "best")
    AudioSeparator(output_base_dir=tmp_path / "stems").separate_stems(
        str(_write_wav(tmp_path / "song.wav")), "trk", model_name="best"
    )
    assert _modules(engines.calls) == ["stem_fission"]


def test_modal_on_sends_a_stem_fission_plan_to_the_cloud_gpu(tmp_path, engines, monkeypatch):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "best")
    monkeypatch.setenv("SEPARATION_REMOTE", "modal")
    jobs = []

    def run_remote(plan, audio_file, out_dir, on_line, cancel_event, **limits):
        jobs.append(plan)
        out_dir.mkdir(parents=True, exist_ok=True)
        for name in ("vocals.wav", "no_vocals.wav"):
            (out_dir / name).write_bytes(b"RIFF" + b"C" * 200)
        on_line('{"event": "stage", "pct": 100, "detail": "Stems ready"}\n')
        return separator_mod.remote_separation.RemoteOutcome(0)

    monkeypatch.setattr(separator_mod.remote_separation, "run_remote", run_remote)
    result = AudioSeparator(output_base_dir=tmp_path / "stems").separate_stems(
        str(_write_wav(tmp_path / "song.wav")), "trk", model_name="best"
    )
    assert jobs and jobs[0].engine == "stem_fission"
    assert _modules(engines.calls) == []
    assert result["separation"]["engine"] == "stem_fission"
    assert result["separation"]["models"] == ["v1-Large"]


def test_a_failed_cloud_stem_fission_falls_back_to_fast_not_a_local_run(
    tmp_path, engines, monkeypatch
):
    monkeypatch.setenv("SEPARATION_STEM_FISSION", "balanced,best")
    monkeypatch.setenv("SEPARATION_REMOTE", "modal")

    def run_remote(plan, audio_file, out_dir, on_line, cancel_event, **limits):
        raise separator_mod.remote_separation.RemoteUnavailable(
            "no cloud GPU started the job within 5 minutes (SEPARATION_REMOTE_QUEUE_SEC)"
        )

    monkeypatch.setattr(separator_mod.remote_separation, "run_remote", run_remote)
    result = AudioSeparator(output_base_dir=tmp_path / "stems").separate_stems(
        str(_write_wav(tmp_path / "song.wav")), "trk", model_name="best"
    )
    # The cloud did not take Best; Balanced is also a cloud plan and is skipped; Fast runs here
    assert _modules(engines.calls) == ["demucs"]
    assert result["separation"]["preset"] == "fast"
    reason = result["separation"]["fallback_reason"]
    assert "Best · Stem Fission Large" in reason
    assert "skipped, the cloud GPU is unavailable" in reason
