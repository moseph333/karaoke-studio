"""Download model weights ahead of time, e.g. while building an image or for an offline server.

    python -m backend.tools.fetch_models                 # Demucs + the configured preset
    python -m backend.tools.fetch_models --separation all
    python -m backend.tools.fetch_models --separation none --no-demucs --alignment
    python -m backend.tools.fetch_models --vocal-parts all   # also the vocal part splitters
    python -m backend.tools.fetch_models --separation none --no-demucs --listening

RoFormer weights go to AUDIO_SEPARATOR_MODEL_DIR (default <data dir>/models/audio-separator)
and need the optional extras in backend/requirements-ml.txt; Stem Fission weights go to
STEM_FISSION_MODEL_DIR when SEPARATION_STEM_FISSION names a preset, and need
backend/requirements-stem-fission.txt; Demucs weights go to the
PyTorch hub cache (TORCH_HOME); --alignment fetches the MMS lyric alignment model (about
1.2 GB, CC-BY-NC 4.0) into ALIGNMENT_MODEL_DIR; --listening fetches the Whisper model the
server listens to the vocals with (LISTEN_ON_SERVER: small, about 0.5 GB, or base, about
0.15 GB; MIT) into LISTEN_MODEL_DIR. Afterwards SEPARATION_ALLOW_DOWNLOAD=0,
ALIGNMENT_ALLOW_DOWNLOAD=0 and LISTEN_ALLOW_DOWNLOAD=0 keep the server from ever downloading
at run time.
"""

import argparse
import subprocess
import sys

from backend.services import alignment_config, local_listening
from backend.services.separation_presets import (
    DEFAULT_DEMUCS_MODEL,
    configured_preset,
    model_dir,
    preset_plan,
    stem_fission_model_dir,
    stem_fission_quality,
)
from backend.services.vocal_parts import SPLIT_KINDS, split_model

_DEMUCS_FETCH = "import demucs.pretrained as p; p.get_model({name!r})"
_WHISPER_FETCH = (
    "from faster_whisper import download_model; download_model({name!r}, cache_dir={dir!r})"
)
_MMS_FETCH = (
    "from torchaudio.pipelines import MMS_FA; "
    "MMS_FA.get_model(with_star=True, dl_kwargs={{'model_dir': {dir!r}, 'file_name': {file!r}}})"
)


def _separation_presets(choice: str) -> tuple[str, ...]:
    if choice == "none":
        return ()
    if choice == "default":
        choice = configured_preset()
    return ("balanced", "best") if choice == "all" else (choice,)


def roformer_models(choice: str) -> list[str]:
    """Model files for --separation: a preset id, "all", "none" or "default"."""
    models: list[str] = []
    for preset in _separation_presets(choice):
        plan = preset_plan(preset)
        if plan.engine == "roformer":
            models.extend(m for m in plan.models if m not in models)
    return models


def stem_fission_models(choice: str) -> list[str]:
    """Stem Fission model ids for --separation, when those presets use it."""
    models: list[str] = []
    for preset in _separation_presets(choice):
        plan = preset_plan(preset)
        if plan.engine == "stem_fission":
            models.extend(m for m in plan.models if m not in models)
    return models


def vocal_part_models(choice: str) -> list[str]:
    """Model files for --vocal-parts: a split kind, "all" or "none"."""
    if choice == "none":
        return []
    kinds = SPLIT_KINDS if choice == "all" else (choice,)
    return list(dict.fromkeys(split_model(kind) for kind in kinds))


def commands(
    choice: str,
    demucs: bool,
    alignment: bool = False,
    vocal_parts: str = "none",
    listening: str = "none",
) -> list[tuple[str, list[str]]]:
    jobs = []
    if demucs:
        jobs.append(
            (
                f"Demucs ({DEFAULT_DEMUCS_MODEL})",
                [sys.executable, "-c", _DEMUCS_FETCH.format(name=DEFAULT_DEMUCS_MODEL)],
            )
        )
    models = roformer_models(choice)
    models.extend(m for m in vocal_part_models(vocal_parts) if m not in models)
    fission = stem_fission_models(choice)
    if fission:
        jobs.append(
            (
                "Stem Fission (" + ", ".join(fission) + ")",
                [
                    sys.executable,
                    "-u",
                    "-m",
                    "backend.workers.stem_fission_worker",
                    "--download-only",
                    "--model",
                    fission[0],
                    "--quality",
                    stem_fission_quality(fission[0]),
                    "--model-dir",
                    str(stem_fission_model_dir()),
                    "--allow-download",
                    "1",
                ],
            )
        )
        for model in fission[1:]:
            jobs.append(
                (
                    f"Stem Fission ({model})",
                    [
                        sys.executable,
                        "-u",
                        "-m",
                        "backend.workers.stem_fission_worker",
                        "--download-only",
                        "--model",
                        model,
                        "--quality",
                        stem_fission_quality(model),
                        "--model-dir",
                        str(stem_fission_model_dir()),
                        "--allow-download",
                        "1",
                    ],
                )
            )
    if models:
        jobs.append(
            (
                "RoFormer (" + ", ".join(models) + ")",
                [
                    sys.executable,
                    "-u",
                    "-m",
                    "backend.workers.roformer_worker",
                    "--download-only",
                    "--models",
                    *models,
                    "--model-dir",
                    str(model_dir()),
                    "--allow-download",
                    "1",
                ],
            )
        )
    if alignment:
        target = alignment_config.model_dir()
        target.mkdir(parents=True, exist_ok=True)
        code = _MMS_FETCH.format(dir=str(target), file=alignment_config.WEIGHTS_FILE)
        jobs.append(("MMS lyric alignment model", [sys.executable, "-c", code]))
    for name in listening_models(listening):
        target = local_listening.model_dir()
        target.mkdir(parents=True, exist_ok=True)
        code = _WHISPER_FETCH.format(name=name, dir=str(target))
        jobs.append((f"Whisper {name} (listening)", [sys.executable, "-c", code]))
    return jobs


def listening_models(choice: str) -> list[str]:
    """The Whisper models to fetch: ``default`` is the one LISTEN_ON_SERVER names."""
    if choice == "all":
        return list(local_listening.MODELS)
    if choice == "default":
        chosen = local_listening.chosen_model()
        return [] if chosen == local_listening.OFF else [chosen]
    return [choice] if choice in local_listening.MODELS else []


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Prefetch separation and alignment model weights.")
    parser.add_argument(
        "--separation",
        choices=("default", "fast", "balanced", "best", "all", "none"),
        default="default",
        help="RoFormer weights to fetch (default: those of SEPARATION_QUALITY)",
    )
    parser.add_argument(
        "--vocal-parts",
        choices=("none", *SPLIT_KINDS, "all"),
        default="none",
        help="RoFormer weights of the vocal part splitters to fetch (default: none)",
    )
    parser.add_argument(
        "--no-demucs", action="store_true", help="Skip the Demucs weights used by Fast"
    )
    parser.add_argument(
        "--alignment", action="store_true", help="Also fetch the MMS lyric alignment model"
    )
    parser.add_argument(
        "--listening",
        nargs="?",
        const="default",
        choices=("none", "default", *local_listening.MODELS, "all"),
        default="none",
        help="Also fetch the Whisper model the server listens with (default: LISTEN_ON_SERVER's)",
    )
    args = parser.parse_args(argv)

    failures = 0
    for label, cmd in commands(
        args.separation,
        demucs=not args.no_demucs,
        alignment=args.alignment,
        vocal_parts=args.vocal_parts,
        listening=args.listening,
    ):
        print(f"→ Fetching {label}…", flush=True)
        result = subprocess.run(cmd)
        if result.returncode == 0:
            print(f"✓ {label} ready", flush=True)
        else:
            failures += 1
            print(f"✗ {label} failed (exit {result.returncode})", file=sys.stderr, flush=True)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
