"""De-reverb a vocal stem: dry vocals for listening and alignment, never the instrumental.

backend.tools.benchmark_alignment runs this in its own process so an import failure, an
out-of-memory kill or a hang never takes the caller down:

    python -u -m backend.workers.dereverb_worker --audio vocals.wav --out DIR
        --engine stem-fission|roformer --model-dir MODELS --allow-download 1
        [--quality medium|high|highest] [--download-only]

It writes DIR/vocals.wav, the dry vocal. The leftover reverb is discarded: karaoke keeps
the original instrumental, and this pass is only for a cleaner vocal to time against.
Stem Fission uses ``dereverb-v1-Large`` (isolated vocals in, dry vocals out). RoFormer
uses anvuew's Mel-Band de-reverb through audio-separator, whose dry stem is tagged
``noreverb``. Progress goes to stderr as one JSON object per line ({"event": "stage" |
"download" | "error", ...}); stdout is unused.

Exit codes: 0 ok, 2 bad arguments, 3 weights missing while downloads are disabled,
4 the engine cannot be imported, 5 de-reverb failed.
"""

import argparse
import json
import sys
import threading
import traceback
from pathlib import Path

EXIT_OK = 0
EXIT_USAGE = 2
EXIT_WEIGHTS_MISSING = 3
EXIT_IMPORT = 4
EXIT_FAILED = 5

ENGINES = ("stem-fission", "roformer")
STEM_FISSION_MODEL = "dereverb-v1-Large"
STEM_FISSION_WEIGHTS = (
    "stem-fission-dereverb-v1-Large-encoder-1b0c2502.pt",
    "stem-fission-dereverb-v1-Large-separator-c089cc9b.pt",
)
STEM_FISSION_QUALITIES = ("medium", "high", "highest")
ROFORMER_MODEL = "dereverb_mel_band_roformer_anvuew_sdr_19.1729.ckpt"
ROFORMER_FIRST_TAGS = ("noreverb",)
ROFORMER_SECOND_TAGS = ("reverb",)

_CHUNK_SECONDS = 8.0
_HEARTBEAT_SEC = 20.0


class WeightsMissing(RuntimeError):
    """Model weights are not on disk and downloading is disabled."""


def emit(event: str, **fields) -> None:
    sys.stderr.write(json.dumps({"event": event, **fields}) + "\n")
    sys.stderr.flush()


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="dereverb_worker", description="Remove reverb from an isolated vocal stem."
    )
    parser.add_argument("--audio", type=Path, help="Isolated vocal stem")
    parser.add_argument("--out", type=Path, help="Directory for the dry vocals.wav")
    parser.add_argument("--engine", choices=ENGINES, required=True)
    parser.add_argument("--model-dir", type=Path, required=True, help="Model weights directory")
    parser.add_argument("--allow-download", type=int, choices=(0, 1), default=1)
    parser.add_argument("--quality", choices=STEM_FISSION_QUALITIES, default=None)
    parser.add_argument("--download-only", action="store_true", help="Fetch the weights and exit")
    args = parser.parse_args(argv)
    if not args.download_only and (args.audio is None or args.out is None):
        parser.error("--audio and --out are required unless --download-only is given")
    return args


def engine_label(engine: str) -> str:
    if engine == "stem-fission":
        return "Stem Fission de-reverb"
    return "Mel-Band RoFormer de-reverb"


def missing_weights(engine: str, directory: Path) -> list[str]:
    names = STEM_FISSION_WEIGHTS if engine == "stem-fission" else (ROFORMER_MODEL,)
    return [name for name in names if not (directory / name).is_file()]


def announce_download(args: argparse.Namespace) -> None:
    missing = missing_weights(args.engine, args.model_dir)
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
        detail=f"Downloading {engine_label(args.engine)} weights (first run only)…",
    )


def load_mixture(path: Path):
    """The stem as a float tensor [channels, samples] and its sample rate."""
    import numpy as np
    import soundfile as sf
    import torch

    data, rate = sf.read(str(path), dtype="float32", always_2d=True)
    waveform = torch.from_numpy(np.ascontiguousarray(data.T))
    return waveform, int(rate)


def write_dry(out: Path, vocals, sample_rate: int) -> None:
    """vocals.wav: the dry stem, same length and rate as the input."""
    out.mkdir(parents=True, exist_ok=True)
    vocal = vocals.detach().cpu().float().numpy()
    import soundfile as sf

    sf.write(str(out / "vocals.wav"), vocal.T, sample_rate, subtype="FLOAT")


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
    """Prints while the model loads or a chunk runs, so a stall watchdog stays quiet."""

    def __init__(self, detail: str):
        self.detail = detail
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="dereverb-heartbeat", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=1)

    def _run(self) -> None:
        while not self._stop.wait(_HEARTBEAT_SEC):
            emit("stage", detail=self.detail)


def dereverb_stem_fission(separator_cls, load_audio, args: argparse.Namespace) -> None:
    announce_download(args)
    label = engine_label(args.engine)
    emit("stage", detail=f"Loading {label}…")
    heartbeat = _Heartbeat(f"{label} working")
    heartbeat.start()
    try:
        kwargs = {"weights_dir": args.model_dir, "stems": ["vocals"]}
        if args.quality:
            kwargs["quality"] = args.quality
        separator = separator_cls.from_pretrained(STEM_FISSION_MODEL, **kwargs)
        try:
            waveform, sample_rate = load_mixture(args.audio)
        except Exception:
            waveform, sample_rate = load_audio(str(args.audio))
        overlap = getattr(separator, "overlap", 2)
        total = _chunk_count(int(waveform.shape[-1]), sample_rate, int(overlap))
        emit("stage", pct=0, detail=f"{label} removing reverb")
        _watch_chunks(separator, total, label)
        stems = separator.separate(waveform, sample_rate)
        if "vocals" not in stems:
            raise RuntimeError(f"{label} did not produce a dry vocal stem")
        write_dry(args.out, stems["vocals"], sample_rate)
    finally:
        heartbeat.stop()
    emit("stage", pct=100, detail="Dry vocals ready")


def download_stem_fission(separator_cls, args: argparse.Namespace) -> None:
    announce_download(args)
    emit("stage", detail=f"Loading {engine_label(args.engine)}…")
    kwargs = {"weights_dir": args.model_dir, "stems": ["vocals"]}
    if args.quality:
        kwargs["quality"] = args.quality
    separator_cls.from_pretrained(STEM_FISSION_MODEL, **kwargs)
    emit("stage", detail=f"{engine_label(args.engine)} weights ready")


def dereverb_roformer(args: argparse.Namespace) -> None:
    """Run the existing RoFormer worker, asking for the dry stem as vocals.wav."""
    from backend.workers import roformer_worker

    announce_download(args)
    work = args.out / "roformer"
    code = roformer_worker.main(
        [
            "--audio",
            str(args.audio),
            "--out",
            str(work),
            "--models",
            ROFORMER_MODEL,
            "--overlap",
            "2",
            "--model-dir",
            str(args.model_dir),
            "--allow-download",
            str(args.allow_download),
            "--first-tags",
            *ROFORMER_FIRST_TAGS,
            "--second-tags",
            *ROFORMER_SECOND_TAGS,
        ]
    )
    dry = work / "vocals.wav"
    if code != 0 or not dry.is_file():
        raise RuntimeError(f"{engine_label(args.engine)} failed (exit {code})")
    args.out.mkdir(parents=True, exist_ok=True)
    target = args.out / "vocals.wav"
    target.write_bytes(dry.read_bytes())
    leftover = work / "no_vocals.wav"
    leftover.unlink(missing_ok=True)
    dry.unlink(missing_ok=True)
    try:
        work.rmdir()
    except OSError:
        pass
    emit("stage", pct=100, detail="Dry vocals ready")


def download_roformer(args: argparse.Namespace) -> None:
    from backend.workers import roformer_worker

    announce_download(args)
    code = roformer_worker.main(
        [
            "--models",
            ROFORMER_MODEL,
            "--model-dir",
            str(args.model_dir),
            "--allow-download",
            str(args.allow_download),
            "--download-only",
        ]
    )
    if code != 0:
        raise RuntimeError(f"{engine_label(args.engine)} weights failed (exit {code})")


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    args.model_dir.mkdir(parents=True, exist_ok=True)

    try:
        if args.engine == "stem-fission":
            try:
                from stem_fission import StemSeparator, load_audio
            except Exception as exc:
                emit("error", code="import", detail=f"stem-fission could not be loaded: {exc}")
                return EXIT_IMPORT
            if args.download_only:
                download_stem_fission(StemSeparator, args)
            else:
                dereverb_stem_fission(StemSeparator, load_audio, args)
        else:
            try:
                import audio_separator.separator  # noqa: F401
            except Exception as exc:
                emit(
                    "error",
                    code="import",
                    detail=f"audio-separator could not be loaded: {exc}",
                )
                return EXIT_IMPORT
            if args.download_only:
                download_roformer(args)
            else:
                dereverb_roformer(args)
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
