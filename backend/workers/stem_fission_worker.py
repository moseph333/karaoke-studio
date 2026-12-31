"""Stem Fission vocal separation worker for the optional stem-fission package.

backend.services.separator runs this in its own process so an import failure, an
out-of-memory kill or a hang never takes the API down:

    python -u -m backend.workers.stem_fission_worker --audio IN.wav --out DIR
        --model v1-Small|v1-Large --quality medium|high|highest
        --model-dir MODELS --allow-download 1 [--download-only]

It writes DIR/vocals.wav and DIR/no_vocals.wav. Karaoke needs those two stems: the
instrumental is the mixture minus the vocals, which is the same backing track Demucs
writes as no_vocals.wav. v1-Large is asked only for vocals (one of its three stem
networks); v1-Small separates every stem jointly, so the extra stems are discarded.
Progress goes to stderr as one JSON object per line ({"event": "stage" | "download" |
"error", ...}); stdout is unused.

Exit codes: 0 ok, 2 bad arguments, 3 weights missing while downloads are disabled,
4 stem-fission or PyTorch cannot be imported, 5 separation failed.
"""

import argparse
import json
import sys
import threading
import traceback
from pathlib import Path

from backend.services.separation_presets import (
    STEM_FISSION_MODELS,
    STEM_FISSION_QUALITIES,
    model_label,
    stem_fission_weights,
)

EXIT_OK = 0
EXIT_USAGE = 2
EXIT_WEIGHTS_MISSING = 3
EXIT_IMPORT = 4
EXIT_FAILED = 5

# Stem Fission's own chunk length, used only to count progress
_CHUNK_SECONDS = 8.0
_HEARTBEAT_SEC = 20.0


class WeightsMissing(RuntimeError):
    """Model weights are not on disk and downloading is disabled."""


def emit(event: str, **fields) -> None:
    sys.stderr.write(json.dumps({"event": event, **fields}) + "\n")
    sys.stderr.flush()


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="stem_fission_worker", description="Separate vocals with Stem Fission."
    )
    parser.add_argument("--audio", type=Path, help="Input audio file")
    parser.add_argument("--out", type=Path, help="Directory for vocals.wav and no_vocals.wav")
    parser.add_argument("--model", choices=STEM_FISSION_MODELS, required=True)
    parser.add_argument("--quality", choices=STEM_FISSION_QUALITIES, default=None)
    parser.add_argument("--model-dir", type=Path, required=True, help="Model weights directory")
    parser.add_argument("--allow-download", type=int, choices=(0, 1), default=1)
    parser.add_argument("--download-only", action="store_true", help="Fetch the weights and exit")
    args = parser.parse_args(argv)
    if not args.download_only and (args.audio is None or args.out is None):
        parser.error("--audio and --out are required unless --download-only is given")
    return args


def missing_weights(model: str, directory: Path) -> list[str]:
    return [name for name in stem_fission_weights(model) if not (directory / name).is_file()]


def announce_download(args: argparse.Namespace) -> None:
    missing = missing_weights(args.model, args.model_dir)
    if not missing:
        return
    if not args.allow_download:
        names = ", ".join(missing)
        raise WeightsMissing(
            f"{names} {'is' if len(missing) == 1 else 'are'} not downloaded and automatic "
            "download is disabled (SEPARATION_ALLOW_DOWNLOAD=0)"
        )
    emit(
        "download",
        detail=f"Downloading {model_label(args.model)} weights (first run only)…",
    )


def load_mixture(path: Path):
    """The song as a float tensor [channels, samples] and its sample rate."""
    import numpy as np
    import soundfile as sf
    import torch

    data, rate = sf.read(str(path), dtype="float32", always_2d=True)
    waveform = torch.from_numpy(np.ascontiguousarray(data.T))
    return waveform, int(rate)


def write_stems(out: Path, mixture, vocals, sample_rate: int) -> None:
    """vocals.wav and no_vocals.wav (mixture minus vocals), same length and rate as the song."""
    import numpy as np
    import soundfile as sf

    vocal = vocals.detach().cpu().float().numpy()
    mix = mixture.detach().cpu().float().numpy()
    frames = min(mix.shape[1], vocal.shape[1])
    mix = mix[:, :frames]
    vocal = vocal[:, :frames]
    if mix.shape[0] == 1 and vocal.shape[0] == 2:
        mix = np.repeat(mix, 2, axis=0)
    instrumental = mix - vocal
    out.mkdir(parents=True, exist_ok=True)
    sf.write(str(out / "vocals.wav"), vocal.T, sample_rate, subtype="FLOAT")
    sf.write(str(out / "no_vocals.wav"), instrumental.T, sample_rate, subtype="FLOAT")


def _chunk_count(samples: int, sample_rate: int, overlap: int) -> int:
    """How many 8-second chunks Stem Fission will run, matching its pipeline."""
    model_rate = 44100
    model_samples = max(1, round(samples * model_rate / max(sample_rate, 1)))
    chunk = int(_CHUNK_SECONDS * model_rate)
    hop = max(1, chunk // max(overlap, 1))
    margin = chunk - hop
    padding = margin if model_samples > 2 * margin else 0
    starts = list(range(0, padding + model_samples, hop))
    return max(1, len(starts))


def _watch_chunks(separator, total: int, label: str) -> None:
    """Count finished chunks so the studio's progress bar moves."""
    original = separator._separate_chunk
    done = {"n": 0}

    def counted(chunk):
        result = original(chunk)
        done["n"] += 1
        pct = min(99.0, 100.0 * done["n"] / total)
        emit(
            "stage",
            pct=round(pct, 1),
            detail=f"{label}: chunk {done['n']}/{total} ({pct:.0f}%)",
        )
        return result

    separator._separate_chunk = counted


class _Heartbeat:
    """Prints while the model loads or a chunk runs, so the stall watchdog stays quiet."""

    def __init__(self, detail: str):
        self.detail = detail
        self._stop = threading.Event()
        self._thread = threading.Thread(
            target=self._run, name="stem-fission-heartbeat", daemon=True
        )

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=1)

    def _run(self) -> None:
        while not self._stop.wait(_HEARTBEAT_SEC):
            emit("stage", detail=self.detail)


def separate(separator_cls, load_audio, args: argparse.Namespace) -> None:
    announce_download(args)
    label = model_label(args.model)
    emit("stage", detail=f"Loading {label}…")
    heartbeat = _Heartbeat(f"{label} working")
    heartbeat.start()
    try:
        kwargs = {"weights_dir": args.model_dir, "stems": ["vocals"]}
        if args.quality:
            kwargs["quality"] = args.quality
        separator = separator_cls.from_pretrained(args.model, **kwargs)
        try:
            waveform, sample_rate = load_mixture(args.audio)
        except Exception:
            waveform, sample_rate = load_audio(str(args.audio))
        overlap = getattr(separator, "overlap", 2)
        total = _chunk_count(int(waveform.shape[-1]), sample_rate, int(overlap))
        emit("stage", pct=0, detail=f"{label} separating stems")
        _watch_chunks(separator, total, label)
        stems = separator.separate(waveform, sample_rate)
        if "vocals" not in stems:
            raise RuntimeError(f"{label} did not produce a vocals stem")
        write_stems(args.out, waveform, stems["vocals"], sample_rate)
    finally:
        heartbeat.stop()
    emit("stage", pct=100, detail="Stems ready")


def download_only(separator_cls, args: argparse.Namespace) -> None:
    announce_download(args)
    emit("stage", detail=f"Loading {model_label(args.model)}…")
    kwargs = {"weights_dir": args.model_dir, "stems": ["vocals"]}
    if args.quality:
        kwargs["quality"] = args.quality
    separator_cls.from_pretrained(args.model, **kwargs)
    emit("stage", detail=f"{model_label(args.model)} weights ready")


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    args.model_dir.mkdir(parents=True, exist_ok=True)

    try:
        from stem_fission import StemSeparator, load_audio
    except Exception as exc:  # ImportError, or a broken torch install raising OSError
        emit("error", code="import", detail=f"stem-fission could not be loaded: {exc}")
        return EXIT_IMPORT

    try:
        if args.download_only:
            download_only(StemSeparator, args)
        else:
            separate(StemSeparator, load_audio, args)
    except WeightsMissing as exc:
        emit("error", code="weights_missing", detail=str(exc))
        return EXIT_WEIGHTS_MISSING
    except Exception as exc:
        traceback.print_exc(file=sys.stderr)
        emit("error", code="failed", detail=f"{type(exc).__name__}: {exc}")
        return EXIT_FAILED
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
