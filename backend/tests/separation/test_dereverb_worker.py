"""De-reverb worker: dry vocals from Stem Fission or anvuew's RoFormer, never a mix."""

import json
import sys
import types
from pathlib import Path
from typing import ClassVar

import numpy as np
import pytest
import soundfile as sf

from backend.workers import dereverb_worker as worker
from backend.workers import roformer_worker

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
    def from_pretrained(cls, model="dereverb-v1-Large", **kwargs):
        cls.loaded.append((model, kwargs))
        return cls()

    def separate(self, waveform, sample_rate):
        return {"vocals": waveform * 0.5, "reverb": waveform * 0.5}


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


def test_stem_fission_writes_only_the_dry_vocal(tmp_path, capsys, fake_stem_fission):
    audio = _write_wav(tmp_path / "vocals.wav", 0.4)
    code = worker.main(
        [
            "--audio",
            str(audio),
            "--out",
            str(tmp_path / "out"),
            "--engine",
            "stem-fission",
            "--model-dir",
            str(tmp_path / "models"),
        ]
    )
    assert code == worker.EXIT_OK
    dry, rate = sf.read(str(tmp_path / "out" / "vocals.wav"), dtype="float32", always_2d=True)
    assert rate == RATE
    np.testing.assert_allclose(dry, 0.2, atol=1e-5)
    assert not (tmp_path / "out" / "no_vocals.wav").exists()
    assert fake_stem_fission.loaded[0][0] == "dereverb-v1-Large"
    assert fake_stem_fission.loaded[0][1]["stems"] == ["vocals"]
    events = _events(capsys)
    assert events[-1]["detail"] == "Dry vocals ready"


def test_missing_stem_fission_weights_stop_when_downloads_are_off(tmp_path, fake_stem_fission):
    audio = _write_wav(tmp_path / "vocals.wav")
    code = worker.main(
        [
            "--audio",
            str(audio),
            "--out",
            str(tmp_path / "out"),
            "--engine",
            "stem-fission",
            "--model-dir",
            str(tmp_path / "models"),
            "--allow-download",
            "0",
        ]
    )
    assert code == worker.EXIT_WEIGHTS_MISSING
    assert fake_stem_fission.loaded == []


def test_roformer_asks_the_existing_worker_for_the_noreverb_stem(tmp_path, monkeypatch):
    audio = _write_wav(tmp_path / "vocals.wav", 0.3)
    seen: list[list[str]] = []

    def fake_main(argv):
        seen.append(list(argv))
        out = Path(argv[argv.index("--out") + 1])
        out.mkdir(parents=True, exist_ok=True)
        _write_wav(out / "vocals.wav", 0.1)
        _write_wav(out / "no_vocals.wav", 0.2)
        return 0

    package = types.ModuleType("audio_separator")
    package.separator = types.ModuleType("audio_separator.separator")
    monkeypatch.setitem(sys.modules, "audio_separator", package)
    monkeypatch.setitem(sys.modules, "audio_separator.separator", package.separator)
    monkeypatch.setattr(roformer_worker, "main", fake_main)
    (tmp_path / "models").mkdir()
    (tmp_path / "models" / worker.ROFORMER_MODEL).write_bytes(b"weights")

    code = worker.main(
        [
            "--audio",
            str(audio),
            "--out",
            str(tmp_path / "out"),
            "--engine",
            "roformer",
            "--model-dir",
            str(tmp_path / "models"),
        ]
    )
    assert code == worker.EXIT_OK
    dry, _ = sf.read(str(tmp_path / "out" / "vocals.wav"), dtype="float32", always_2d=True)
    np.testing.assert_allclose(dry, 0.1, atol=1e-4)
    assert not (tmp_path / "out" / "no_vocals.wav").exists()
    flags = seen[0]
    assert worker.ROFORMER_MODEL in flags
    assert flags[flags.index("--first-tags") + 1] == "noreverb"
    assert flags[flags.index("--second-tags") + 1] == "reverb"


def test_an_unknown_engine_is_refused():
    with pytest.raises(SystemExit) as raised:
        worker.parse_args(["--engine", "demucs", "--model-dir", "/tmp"])
    assert raised.value.code == 2
