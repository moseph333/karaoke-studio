"""The worker that writes down what a vocal stem sings (backend.workers.transcribe_worker),
with a stand-in for the transcription library: no model, no weights."""

import json
import sys
import types

import numpy as np
import pytest
import soundfile as sf

from backend.workers import transcribe_worker as worker


class _Word(types.SimpleNamespace):
    pass


def _segment(start, end, text, words):
    return types.SimpleNamespace(
        start=start,
        end=end,
        text=text,
        words=[_Word(start=s, end=e, word=w, probability=p) for s, e, w, p in words],
    )


@pytest.fixture
def library(monkeypatch):
    """A stand-in faster_whisper: records how it was asked, answers two phrases and one with
    no words. ``state.fail_on`` names devices that cannot load the model."""
    state = types.SimpleNamespace(models=[], calls=[], fail_on=set())

    class WhisperModel:
        def __init__(self, name, **kwargs):
            if kwargs["device"] in state.fail_on:
                raise RuntimeError("CUDA driver version is insufficient")
            state.models.append((name, kwargs))

        def transcribe(self, audio, **kwargs):
            state.calls.append((audio, kwargs))
            segments = [
                _segment(
                    1.0, 2.5, " Hello world", [(1.0, 1.6, " Hello", 0.9), (1.7, 2.5, " world", 0.8)]
                ),
                _segment(3.0, 3.5, " ", [(3.0, 3.5, " ", 0.1)]),
                _segment(4.0, 5.0, " again", [(4.0, 5.0, " again", 0.7)]),
            ]
            info = types.SimpleNamespace(language="en", language_probability=0.97)
            return iter(segments), info

    module = types.ModuleType("faster_whisper")
    module.WhisperModel = WhisperModel
    monkeypatch.setitem(sys.modules, "faster_whisper", module)
    return state


def stem(tmp_path, rate=44100, channels=2, seconds=6.0):
    t = np.arange(int(rate * seconds)) / rate
    tone = 0.3 * np.sin(2 * np.pi * 220 * t)
    path = tmp_path / "vocals.wav"
    sf.write(str(path), np.stack([tone] * channels, axis=1).astype(np.float32), rate)
    return path


def run(tmp_path, *extra):
    out = tmp_path / "out" / "transcript.json"
    out.unlink(missing_ok=True)
    args = ["--audio", str(stem(tmp_path)), "--out", str(out), "--model-dir", str(tmp_path / "m")]
    code = worker.main([*args, *extra])
    return code, (json.loads(out.read_text()) if out.is_file() else None)


def test_it_writes_the_words_it_hears_with_their_times(tmp_path, library, capsys):
    code, heard = run(tmp_path, "--device", "cpu")
    assert code == worker.EXIT_OK
    assert (heard["version"], heard["model"], heard["language"]) == (1, "large-v3", "en")
    assert heard["duration"] == 6.0 and heard["device"] == "cpu"
    # A phrase with no words is left out; words lose the space the model puts before them
    assert [s["text"] for s in heard["segments"]] == ["Hello world", "again"]
    assert heard["segments"][0]["words"] == [
        {"start": 1.0, "end": 1.6, "word": "Hello", "probability": 0.9},
        {"start": 1.7, "end": 2.5, "word": "world", "probability": 0.8},
    ]
    events = [json.loads(line) for line in capsys.readouterr().err.splitlines()]
    assert events[-1] == {**events[-1], "event": "done", "words": 3, "language": "en"}


def test_the_model_gets_mono_audio_at_its_rate_and_is_not_fed_its_own_text(tmp_path, library):
    run(tmp_path, "--device", "cpu", "--model", "small", "--language", "fr")
    (name, loaded), (audio, asked) = library.models[0], library.calls[0]
    assert name == "small"
    assert (loaded["device"], loaded["compute_type"]) == ("cpu", "int8")
    assert loaded["download_root"].endswith("m") and loaded["local_files_only"] is False
    # Read here rather than by the library: one channel, 16 kHz, as long as the stem
    assert audio.dtype == np.float32 and audio.ndim == 1
    assert len(audio) == pytest.approx(6.0 * worker.SAMPLE_RATE, abs=2)
    assert asked["word_timestamps"] is True
    assert asked["condition_on_previous_text"] is False
    assert asked["vad_filter"] is False
    assert asked["language"] == "fr"


def test_a_gpu_that_cannot_be_used_gives_way_to_the_cpu(tmp_path, library):
    library.fail_on = {"cuda"}
    code, heard = run(tmp_path)
    assert code == worker.EXIT_OK and heard["device"] == "cpu"
    assert [kwargs["device"] for _, kwargs in library.models] == ["cpu"]
    # Asked for by name, a device that fails is a failure
    code, heard = run(tmp_path, "--device", "cuda")
    assert (code, heard) == (worker.EXIT_FAILED, None)


def test_a_gpu_is_used_in_half_precision(tmp_path, library):
    code, heard = run(tmp_path)
    assert code == worker.EXIT_OK and heard["device"] == "cuda"
    assert library.models[0][1]["compute_type"] == "float16"


def test_exit_codes_say_what_went_wrong(tmp_path, monkeypatch, capsys):
    # Without the library (as on the server, which never installs it)
    monkeypatch.setitem(sys.modules, "faster_whisper", None)
    code, heard = run(tmp_path)
    assert (code, heard) == (worker.EXIT_IMPORT, None)
    assert '"code": "import"' in capsys.readouterr().err
    missing = ["--audio", str(tmp_path / "none.wav"), "--out", "x.json", "--model-dir", "m"]
    assert worker.main(missing) == worker.EXIT_USAGE
    assert worker.main(["--audio", "only"]) == worker.EXIT_USAGE


def test_weights_missing_with_downloads_off(tmp_path, monkeypatch):
    class Offline:
        def __init__(self, name, **kwargs):
            raise RuntimeError("Cannot find the model with local_files_only set")

    module = types.ModuleType("faster_whisper")
    module.WhisperModel = Offline
    monkeypatch.setitem(sys.modules, "faster_whisper", module)
    code, _ = run(tmp_path, "--allow-download", "0", "--device", "cpu")
    assert code == worker.EXIT_WEIGHTS_MISSING


def test_no_cuda_libraries_to_open_is_not_an_error(monkeypatch, tmp_path):
    monkeypatch.setattr(sys, "path", [str(tmp_path)])
    assert worker.preload_cuda_libraries() == 0


def test_a_server_gives_the_cpu_a_number_of_threads(tmp_path, library):
    code, _ = run(tmp_path, "--device", "cpu", "--cpu-threads", "3")
    assert code == worker.EXIT_OK
    assert library.models[0][1]["cpu_threads"] == 3
    # The cloud asks for none: the library's own default
    run(tmp_path)
    assert library.models[1][1]["cpu_threads"] == 0
