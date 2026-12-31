"""Measure stem separation quality against reference stems (SI-SDR).

    python -m backend.tools.benchmark_separation --mix song.wav --vocals vocals.wav
    python -m backend.tools.benchmark_separation --mix song.wav --vocals vocals.wav \\
        --instrumental accompaniment.wav --presets fast balanced best --json results.json
    python -m backend.tools.benchmark_separation --mix song.wav --vocals vocals.wav \\
        --stem-fission small large --json results.json

Separates the mixture with each preset, through the same engines and fallbacks the studio
uses, and scores the stems against the references with the scale-invariant signal-to-
distortion ratio (SI-SDR, in dB on mono downmixes; higher is better, and 3 dB is a clearly
audible step). Without --instrumental the reference backing track is the mixture minus the
reference vocals. Songs with official stems (MUSDB18-HQ, for example) give meaningful
numbers. The RoFormer presets need the extras in backend/requirements-ml.txt and download
their weights on first use unless SEPARATION_ALLOW_DOWNLOAD=0; --stem-fission runs Meta's
Stem Fission Small and/or Large through the same studio path (needs
backend/requirements-stem-fission.txt). --keep saves the stems for listening. The report
also gives seconds of processing per minute of audio, and names the CPU or GPU it ran on.
"""

import argparse
import json
import math
import os
import platform
import shutil
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import soundfile as sf

from backend.services.separation_presets import PRESET_IDS

STEM_FISSION_ENGINES = {"small": "v1-Small", "large": "v1-Large"}


def load_mono(path: Path, rate: int | None = None) -> tuple[np.ndarray, int]:
    """A file as mono float64, resampled to ``rate`` when given."""
    data, sample_rate = sf.read(str(path), dtype="float64", always_2d=True)
    mono = data.mean(axis=1)
    if rate and sample_rate != rate:
        from scipy.signal import resample_poly

        divisor = math.gcd(rate, sample_rate)
        mono = resample_poly(mono, rate // divisor, sample_rate // divisor)
        sample_rate = rate
    return mono, sample_rate


def si_sdr(estimate: np.ndarray, reference: np.ndarray) -> float | None:
    """Scale-invariant SDR in dB over the common length, or None for a silent reference."""
    length = min(len(estimate), len(reference))
    est = estimate[:length] - estimate[:length].mean()
    ref = reference[:length] - reference[:length].mean()
    energy = float(np.dot(ref, ref))
    if length == 0 or energy <= 1e-12:
        return None
    target = (float(np.dot(est, ref)) / energy) * ref
    noise = est - target
    ratio = float(np.dot(target, target)) / max(float(np.dot(noise, noise)), 1e-12)
    return round(10.0 * math.log10(max(ratio, 1e-12)), 2)


def references(mix: Path, vocals: Path, instrumental: Path | None) -> tuple[dict, int]:
    vocals_ref, rate = load_mono(vocals)
    if instrumental is not None:
        instrumental_ref, _ = load_mono(instrumental, rate)
    else:
        mixture, _ = load_mono(mix, rate)
        length = min(len(mixture), len(vocals_ref))
        instrumental_ref = mixture[:length] - vocals_ref[:length]
    return {"vocals": vocals_ref, "instrumental": instrumental_ref}, rate


def run_preset(
    mix: Path, preset: str, work_dir: Path, track_id: str | None = None
) -> tuple[dict, float]:
    from backend.services.separator import AudioSeparator

    separator = AudioSeparator(output_base_dir=work_dir)
    started = time.monotonic()
    result = separator.separate_stems(str(mix), track_id or preset, model_name=preset)
    return result, time.monotonic() - started


def score_preset(
    mix: Path, preset: str, work_dir: Path, refs: dict, rate: int, track_id: str | None = None
) -> dict:
    try:
        result, elapsed = run_preset(mix, preset, work_dir, track_id)
    except Exception as exc:  # an unavailable or failing engine: report it, keep going
        return {"error": str(exc)}
    separation = result.get("separation") or {}
    vocals, _ = load_mono(Path(result["vocals_path"]), rate)
    instrumental, _ = load_mono(Path(result["instrumental_path"]), rate)
    duration = max(len(refs["vocals"]) / max(rate, 1), 1e-6)
    return {
        "engine_used": separation.get("label") or separation.get("engine"),
        "fallback_reason": separation.get("fallback_reason"),
        "vocals_si_sdr_db": si_sdr(vocals, refs["vocals"]),
        "instrumental_si_sdr_db": si_sdr(instrumental, refs["instrumental"]),
        "runtime_seconds": round(elapsed, 1),
        "seconds_per_minute": round(elapsed / (duration / 60.0), 1),
    }


def hardware() -> dict[str, str]:
    """The machine this run used, for the report."""
    device = "CPU"
    try:
        import torch

        if torch.cuda.is_available():
            device = f"GPU ({torch.cuda.get_device_name(0)})"
    except Exception:
        device = "CPU (PyTorch not imported)"
    return {
        "device": device,
        "processor": platform.processor() or platform.machine(),
        "python": platform.python_version(),
        "system": f"{platform.system()} {platform.release()}",
    }


def run_stem_fission(
    mix: Path, model: str, work_dir: Path, refs: dict, rate: int, quality: str | None
) -> dict:
    """Score Stem Fission by asking the studio for Best (Large) or Balanced (Small)."""
    previous = {
        name: os.environ.get(name)
        for name in (
            "SEPARATION_STEM_FISSION",
            "SEPARATION_STEM_FISSION_BALANCED",
            "SEPARATION_STEM_FISSION_BEST",
            "SEPARATION_STEM_FISSION_QUALITY",
        )
    }
    preset = "best" if model == "v1-Large" else "balanced"
    os.environ["SEPARATION_STEM_FISSION"] = preset
    os.environ[
        "SEPARATION_STEM_FISSION_BEST" if preset == "best" else "SEPARATION_STEM_FISSION_BALANCED"
    ] = model
    if quality:
        os.environ["SEPARATION_STEM_FISSION_QUALITY"] = quality
    try:
        track = "stem-fission-large" if model == "v1-Large" else "stem-fission-small"
        return score_preset(mix, preset, work_dir, refs, rate, track_id=track)
    finally:
        for name, value in previous.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Benchmark stem separation against references.")
    parser.add_argument("--mix", required=True, type=Path, help="The full song")
    parser.add_argument("--vocals", required=True, type=Path, help="Reference vocal stem")
    parser.add_argument("--instrumental", type=Path, help="Reference backing track")
    parser.add_argument("--presets", nargs="+", choices=PRESET_IDS, default=list(PRESET_IDS))
    parser.add_argument(
        "--stem-fission",
        nargs="+",
        choices=tuple(STEM_FISSION_ENGINES),
        default=(),
        help="Also run Stem Fission Small and/or Large",
    )
    parser.add_argument(
        "--stem-fission-quality",
        choices=("medium", "high", "highest"),
        help="Stem Fission quality (default: the model's own)",
    )
    parser.add_argument("--keep", type=Path, help="Keep each preset's stems in this folder")
    parser.add_argument("--json", type=Path, help="Also write the results here")
    args = parser.parse_args(argv)

    refs, rate = references(args.mix, args.vocals, args.instrumental)
    work_root = args.keep or Path(tempfile.mkdtemp(prefix="karaoke-sep-bench-"))
    results: dict[str, dict] = {}
    machine = hardware()
    try:
        for preset in dict.fromkeys(args.presets):
            print(f"→ Separating with {preset}…", file=sys.stderr, flush=True)
            results[preset] = score_preset(args.mix, preset, work_root, refs, rate)
        for size in dict.fromkeys(args.stem_fission):
            key = f"stem-fission-{size}"
            print(f"→ Separating with {key}…", file=sys.stderr, flush=True)
            results[key] = run_stem_fission(
                args.mix,
                STEM_FISSION_ENGINES[size],
                work_root,
                refs,
                rate,
                args.stem_fission_quality,
            )
    finally:
        if args.keep is None:
            shutil.rmtree(work_root, ignore_errors=True)

    columns = [
        "engine_used",
        "vocals_si_sdr_db",
        "instrumental_si_sdr_db",
        "runtime_seconds",
        "seconds_per_minute",
    ]
    width = max(len(c) for c in columns)
    print(
        f"hardware: {machine['device']}; {machine['processor']}; "
        f"{machine['system']}; Python {machine['python']}"
    )
    print(f"{'':{width}}  " + "  ".join(f"{p:>28}" for p in results))
    for column in columns:
        cells = [results[p].get(column) for p in results]
        row = "  ".join(f"{'-' if c is None else str(c)[:28]:>28}" for c in cells)
        print(f"{column:{width}}  {row}")
    for preset, result in results.items():
        if result.get("error"):
            print(f"note: {preset} failed: {result['error']}", file=sys.stderr)
        elif result.get("fallback_reason"):
            print(
                f"note: {preset} ran as {result['engine_used']}: {result['fallback_reason']}",
                file=sys.stderr,
            )
    if args.json:
        payload = {"hardware": machine, "results": results}
        args.json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return 0 if any("error" not in r for r in results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
