"""Writes down what is sung in a vocal stem, with a time for every word (Whisper).

The cloud GPU runs this right after a separation, beside the aligner's listening pass
(gpu/modal_app.py), in a process of its own so a crash or a missing library only costs the
transcript:

    python -u -m backend.workers.transcribe_worker --audio vocals.wav --out transcript.json \
        --model-dir /models/whisper [--model large-v3] [--allow-download 1] \
        [--device auto|cpu|cuda] [--language en] [--cpu-threads N]

The cloud image always has faster-whisper; a server has it with the ML extras, and runs this
on its own CPU for stems the cloud did not listen to (backend.services.local_listening).
What it hears lets the server check a song's lyrics against the recording
(backend.services.lyric_check); the words' own timing is only a rough place, the neural
aligner still times every line.

Output (written atomically to --out), version 1:
    {"version": 1, "model": "large-v3", "language": "en", "language_probability": 0.98,
     "duration": 213.4, "device": "cuda",
     "segments": [{"start": 12.3, "end": 15.9, "text": "hello world",
                   "words": [{"start": 12.3, "end": 12.8, "word": "hello", "probability": 0.93},
                             ...]}]}

Silence is not cut out first: a voice-activity filter trained on speech drops held notes. The
server instead keeps only the words that fall where the stem is loud (the sync report's
vocal_regions), which is what stops a transcript's inventions over an instrumental break.
Earlier text is not fed back into the model, or one misheard chorus repeats for the rest of
the song.

Progress goes to stderr as JSON lines ({"event": "stage" | "error" | "done", ...}).
Exit codes, as backend.workers.ctc_align_worker: 0 ok, 2 bad arguments, 3 weights missing
while downloads are disabled, 4 the transcription library cannot be imported, 5 failed.
"""

import argparse
import ctypes
import glob
import json
import os
import sys
import tempfile
import time
import traceback
from pathlib import Path

EXIT_OK = 0
EXIT_USAGE = 2
EXIT_WEIGHTS_MISSING = 3
EXIT_IMPORT = 4
EXIT_FAILED = 5

FORMAT_VERSION = 1
DEFAULT_MODEL = "large-v3"
SAMPLE_RATE = 16000
BEAM_SIZE = 5
# With word timing, a segment with this much silence inside it is taken for an invention
HALLUCINATION_SILENCE_SEC = 2.0
# The CUDA 12 libraries CTranslate2 opens by name. They live in site-packages/nvidia/*/lib
# (nvidia-cublas-cu12 in the cloud image). PyTorch 2.11+ wheels ship CUDA 13 instead.
CUDA_LIBRARIES = ("cublas", "cudnn")


class WeightsMissing(Exception):
    """The model weights are not on disk and downloading is disabled."""


def emit(event: str, **fields) -> None:
    sys.stderr.write(json.dumps({"event": event, **fields}) + "\n")
    sys.stderr.flush()


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="transcribe_worker", description=__doc__.split("\n")[0])
    parser.add_argument("--audio", type=Path, required=True, help="the vocal stem")
    parser.add_argument("--out", type=Path, required=True, help="the transcript .json to write")
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--allow-download", type=int, choices=(0, 1), default=1)
    parser.add_argument("--device", choices=("auto", "cpu", "cuda"), default="auto")
    parser.add_argument("--language", default=None, help="skip language detection")
    parser.add_argument(
        "--cpu-threads", type=int, default=0, help="threads on the CPU (0: the library's default)"
    )
    return parser.parse_args(argv)


def write_atomic(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".heard-", suffix=".json", dir=str(path.parent))
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False)
    os.replace(tmp, path)


def preload_cuda_libraries() -> int:
    """Opens the CUDA 12 cuBLAS and cuDNN libraries CTranslate2 looks up by name, so it finds
    them (they are in site-packages/nvidia/*/lib, which the loader does not search).
    Returns how many were opened; a missing one only means the GPU cannot be used."""
    opened = 0
    for base in sys.path:
        for name in CUDA_LIBRARIES:
            for lib in sorted(glob.glob(os.path.join(base, "nvidia", name, "lib", "*.so*"))):
                try:
                    ctypes.CDLL(lib, mode=ctypes.RTLD_GLOBAL)
                    opened += 1
                except OSError:
                    pass
    return opened


def load_audio(path: Path):
    """The stem as mono float32 at the model's 16 kHz (read here: the library's own decoder
    needs a PyAV version of its liking)."""
    import numpy as np
    import soundfile as sf

    audio, rate = sf.read(str(path), dtype="float32", always_2d=True)
    mono = audio.mean(axis=1)
    if rate != SAMPLE_RATE:
        from math import gcd

        from scipy.signal import resample_poly

        divisor = gcd(int(rate), SAMPLE_RATE)
        mono = resample_poly(mono, SAMPLE_RATE // divisor, int(rate) // divisor)
    return np.ascontiguousarray(mono, dtype=np.float32)


def load_model(name: str, model_dir: Path, allow_download: bool, device: str, cpu_threads: int = 0):
    """The Whisper model on the GPU when there is one that works, else on the CPU; and the
    device it ended up on."""
    from faster_whisper import WhisperModel

    def make(on: str):
        return WhisperModel(
            name,
            device=on,
            compute_type="float16" if on == "cuda" else "int8",
            cpu_threads=max(0, cpu_threads),
            download_root=str(model_dir),
            local_files_only=not allow_download,
        )

    tries = ("cuda", "cpu") if device == "auto" else (device,)
    last: Exception | None = None
    for on in tries:
        try:
            if on == "cuda":
                preload_cuda_libraries()
            return make(on), on
        except Exception as exc:
            last = exc
            if not allow_download and "local_files_only" in str(exc).lower():
                raise WeightsMissing(f"The {name} model is not in {model_dir}") from exc
            emit("stage", detail=f"Cannot listen on {on}: {type(exc).__name__}: {exc}")
    raise last if last is not None else RuntimeError("no device to listen on")


def as_segment(segment) -> dict:
    words = [
        {
            "start": round(float(w.start), 3),
            "end": round(float(w.end), 3),
            "word": str(w.word).strip(),
            "probability": round(float(w.probability), 3),
        }
        for w in (segment.words or [])
        if str(w.word).strip()
    ]
    return {
        "start": round(float(segment.start), 3),
        "end": round(float(segment.end), 3),
        "text": str(segment.text).strip(),
        "words": words,
    }


def transcribe(
    audio: Path,
    model_dir: Path,
    model_name: str = DEFAULT_MODEL,
    allow_download: bool = True,
    device: str = "auto",
    language: str | None = None,
    cpu_threads: int = 0,
) -> dict:
    """What is sung in ``audio``, as the output the module docstring describes."""
    started = time.monotonic()
    emit("stage", detail="Loading the listening model…")
    model, on = load_model(model_name, model_dir, allow_download, device, cpu_threads)
    samples = load_audio(audio)
    duration = len(samples) / SAMPLE_RATE
    segments, info = model.transcribe(
        samples,
        language=language,
        beam_size=BEAM_SIZE,
        word_timestamps=True,
        condition_on_previous_text=False,
        vad_filter=False,
        hallucination_silence_threshold=HALLUCINATION_SILENCE_SEC,
    )
    heard = []
    for segment in segments:  # the model runs as this is read
        entry = as_segment(segment)
        if entry["words"]:
            heard.append(entry)
        emit(
            "stage",
            done=round(entry["end"], 1),
            total=round(duration, 1),
            detail=f"Listening to the words {entry['end']:.0f}/{duration:.0f} s",
        )
    return {
        "version": FORMAT_VERSION,
        "model": model_name,
        "language": info.language,
        "language_probability": round(float(info.language_probability), 3),
        "duration": round(duration, 2),
        "device": on,
        "seconds": round(time.monotonic() - started, 2),
        "segments": heard,
    }


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv)
    except SystemExit as exc:
        return EXIT_USAGE if exc.code else EXIT_OK
    if not args.audio.is_file():
        emit("error", code="usage", detail=f"No such file: {args.audio}")
        return EXIT_USAGE
    try:
        result = transcribe(
            args.audio,
            args.model_dir,
            args.model,
            bool(args.allow_download),
            args.device,
            args.language,
            args.cpu_threads,
        )
    except ImportError as exc:
        emit("error", code="import", detail=str(exc))
        return EXIT_IMPORT
    except WeightsMissing as exc:
        emit("error", code="weights_missing", detail=str(exc))
        return EXIT_WEIGHTS_MISSING
    except Exception as exc:
        traceback.print_exc(file=sys.stderr)
        emit("error", code="failed", detail=f"{type(exc).__name__}: {exc}")
        return EXIT_FAILED
    write_atomic(args.out, result)
    emit(
        "done",
        words=sum(len(s["words"]) for s in result["segments"]),
        language=result["language"],
        device=result["device"],
        seconds=result["seconds"],
    )
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
