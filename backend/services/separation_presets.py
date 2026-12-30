"""Stem separation quality presets and engine availability.

    fast      Demucs htdemucs: bundled, quickest on CPU.
    balanced  Mel-Band RoFormer vocal model via audio-separator: noticeably cleaner vocals
              and fewer instrument bleed artifacts (the default when installed).
    best      Two RoFormer models averaged (Mel-Band + BS-RoFormer): cleanest, slowest.

RoFormer runs in a worker process (backend.workers.roformer_worker) and needs the optional
``audio-separator`` package plus model weights, which download on first use unless
SEPARATION_ALLOW_DOWNLOAD=0. When a preset cannot run, separation falls back down the chain
best -> balanced -> fast. Availability checks never import torch.

SEPARATION_STEM_FISSION names the presets that use Meta's Stem Fission instead of RoFormer
(none by default). Balanced then runs v1-Small and Best v1-Large unless
SEPARATION_STEM_FISSION_BALANCED / SEPARATION_STEM_FISSION_BEST say otherwise. Stem Fission
is optional (backend/requirements-stem-fission.txt) and always runs on this server: the
cloud GPU still runs RoFormer.

SEPARATION_PRESETS names the presets a server offers (all of them by default; Fast always):
one that is not offered is refused when asked for, left out of the fallback chain, and never
the default.

With SEPARATION_REMOTE=modal, Balanced and Best run on a cloud GPU instead (see
remote_separation and gpu/modal_app.py), so they need the Modal client and credentials here
rather than audio-separator, torch or local weights.
"""

import importlib.metadata
import importlib.util
import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from backend import server_settings

PRESET_IDS = ("fast", "balanced", "best")
DEFAULT_PRESET = "balanced"
DEFAULT_DEMUCS_MODEL = "htdemucs"

DEFAULT_BALANCED_MODEL = "vocals_mel_band_roformer.ckpt"
DEFAULT_BEST_MODELS = ("vocals_mel_band_roformer.ckpt", "model_bs_roformer_ep_317_sdr_12.9755.ckpt")

PRESET_LABELS = {
    "fast": "Fast · Demucs",
    "balanced": "Balanced · Mel-Band RoFormer",
    "best": "Best · RoFormer ensemble",
}

# Rough CPU cost relative to track length (seconds of processing per second of audio)
CPU_REALTIME_FACTORS = {"fast": 0.35, "balanced": 1.6, "best": 6.4}

# The same on a cloud GPU (measured on an A10G), plus a fixed allowance for waiting for the
# GPU, starting its container and moving the audio both ways
REMOTE_REALTIME_FACTORS = {"balanced": 0.2, "best": 0.4}
REMOTE_OVERHEAD_SECONDS = 30
REMOTE_BACKENDS = ("modal",)
DEFAULT_REMOTE_APP = "karaoke-studio-gpu"

MODEL_LABELS = {
    "htdemucs": "Demucs",
    "vocals_mel_band_roformer.ckpt": "Mel-Band RoFormer",
    "model_bs_roformer_ep_317_sdr_12.9755.ckpt": "BS-RoFormer",
    "v1-Small": "Stem Fission Small",
    "v1-Large": "Stem Fission Large",
}

STEM_FISSION_MODELS = ("v1-Small", "v1-Large")
STEM_FISSION_QUALITIES = ("medium", "high", "highest")
STEM_FISSION_DEFAULT_MODELS = {"balanced": "v1-Small", "best": "v1-Large"}
STEM_FISSION_DEFAULT_QUALITY = {"v1-Small": "medium", "v1-Large": "highest"}
# Files StemSeparator.from_pretrained loads when asked only for vocals
STEM_FISSION_WEIGHTS = {
    "v1-Small": (
        "stem-fission-v1-Small-encoder-da2aaa09.pt",
        "stem-fission-v1-Small-separator-967e9642.pt",
    ),
    "v1-Large": (
        "stem-fission-v1-Large-encoder-8045edcd.pt",
        "stem-fission-v1-Large-vocals-9b7b98a7.pt",
    ),
}
# Placeholders until a run on this class of machine is measured; song_eta then corrects them
STEM_FISSION_CPU_REALTIME_FACTORS = {"v1-Small": 4.0, "v1-Large": 24.0}


def model_label(name: str) -> str:
    """A readable name for a model file, e.g. "Mel-Band RoFormer"."""
    if name in MODEL_LABELS:
        return MODEL_LABELS[name]
    lower = name.lower()
    if "mel_band" in lower or "melband" in lower:
        return "Mel-Band RoFormer"
    if "bs_roformer" in lower or "bs-roformer" in lower:
        return "BS-RoFormer"
    if "roformer" in lower:
        return "RoFormer"
    return Path(name).stem or name


@dataclass(frozen=True)
class SeparationPlan:
    preset: str  # fast | balanced | best | custom, or a vocal split's kind (see vocal_parts)
    engine: str  # demucs | roformer | stem_fission
    models: tuple[str, ...]
    passes: int = 1
    params: dict = field(default_factory=dict, compare=False, hash=False)
    label: str = ""


# --- Settings (read at call time so tests and admins can change them without a restart) ---


def _env_flag(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() not in ("0", "false", "no", "off")


def _env_float(name: str, default: float) -> float:
    try:
        value = float(os.getenv(name, ""))
    except ValueError:
        return default
    return value if value > 0 else default


def offered_presets() -> tuple[str, ...]:
    """SEPARATION_PRESETS: the presets this server offers, cheapest first. Fast always is,
    since it is what the others fall back to; unset, or naming no preset, offers them all."""
    named = {
        name.strip().lower()
        for name in (server_settings.env("SEPARATION_PRESETS") or "").split(",")
    }
    if not named & set(PRESET_IDS):
        return PRESET_IDS
    return tuple(preset for preset in PRESET_IDS if preset == "fast" or preset in named)


def offered_preset(preset: str) -> str:
    """This preset if the server offers it, else the best one it offers below it (a song
    started when Best was offered runs Balanced, or Fast, once Best is not)."""
    offered = offered_presets()
    if preset in offered:
        return preset
    rank = preset_rank(preset)
    return next((p for p in reversed(offered) if preset_rank(p) < rank), "fast")


def configured_preset() -> str:
    """SEPARATION_QUALITY (fast | balanced | best), defaulting to balanced: the preset a new
    song gets when it asks for none. Always one the server offers."""
    return offered_preset(
        normalize_preset(server_settings.env("SEPARATION_QUALITY")) or DEFAULT_PRESET
    )


def downloads_allowed() -> bool:
    return _env_flag("SEPARATION_ALLOW_DOWNLOAD", True)


def separation_timeout_seconds() -> float:
    return _env_float("SEPARATION_TIMEOUT_SEC", 7200.0)


def separation_stall_seconds() -> float:
    return _env_float("SEPARATION_STALL_SEC", 900.0)


def remote_backend() -> str | None:
    """SEPARATION_REMOTE: "modal" runs Balanced and Best on a cloud GPU; unset runs them here."""
    value = (server_settings.env("SEPARATION_REMOTE") or "").strip().lower()
    return value if value in REMOTE_BACKENDS else None


def remote_app_name() -> str:
    """SEPARATION_REMOTE_APP: the deployed Modal app holding the GPU function."""
    return os.getenv("SEPARATION_REMOTE_APP", "").strip() or DEFAULT_REMOTE_APP


def remote_queue_seconds() -> float:
    """How long a job may wait for a free cloud GPU before it falls back to Fast here."""
    return _env_float("SEPARATION_REMOTE_QUEUE_SEC", 300.0)


def model_dir() -> Path:
    raw = os.getenv("AUDIO_SEPARATOR_MODEL_DIR", "").strip()
    if raw:
        return Path(raw)
    from backend.config import DATA_DIR

    return DATA_DIR / "models" / "audio-separator"


def balanced_model() -> str:
    return os.getenv("SEPARATION_BALANCED_MODEL", "").strip() or DEFAULT_BALANCED_MODEL


def best_models() -> tuple[str, ...]:
    raw = os.getenv("SEPARATION_BEST_MODELS", "")
    models = tuple(m.strip() for m in raw.split(",") if m.strip())
    return models or DEFAULT_BEST_MODELS


def stem_fission_presets() -> tuple[str, ...]:
    """SEPARATION_STEM_FISSION: Balanced and/or Best run Stem Fission instead of RoFormer."""
    named = {
        name.strip().lower()
        for name in (server_settings.env("SEPARATION_STEM_FISSION") or "").split(",")
    }
    return tuple(preset for preset in ("balanced", "best") if preset in named)


def stem_fission_model(preset: str) -> str:
    """The Stem Fission model a preset uses: v1-Small for Balanced, v1-Large for Best."""
    env_name = (
        "SEPARATION_STEM_FISSION_BALANCED"
        if preset == "balanced"
        else "SEPARATION_STEM_FISSION_BEST"
    )
    raw = (server_settings.env(env_name) or "").strip()
    for name in STEM_FISSION_MODELS:
        if raw.lower() == name.lower():
            return name
    return STEM_FISSION_DEFAULT_MODELS.get(preset, "v1-Small")


def stem_fission_quality(model: str) -> str:
    """SEPARATION_STEM_FISSION_QUALITY, or the model's own default."""
    raw = (server_settings.env("SEPARATION_STEM_FISSION_QUALITY") or "").strip().lower()
    if raw in STEM_FISSION_QUALITIES:
        return raw
    return STEM_FISSION_DEFAULT_QUALITY.get(model, "medium")


def stem_fission_model_dir() -> Path:
    raw = os.getenv("STEM_FISSION_MODEL_DIR", "").strip()
    if raw:
        return Path(raw)
    from backend.config import DATA_DIR

    return DATA_DIR / "models" / "stem-fission"


def stem_fission_weights(model: str) -> tuple[str, ...]:
    return STEM_FISSION_WEIGHTS.get(model, ())


def uses_stem_fission(preset: str) -> bool:
    return preset in stem_fission_presets()


# --- Plans ---


def normalize_preset(value: object) -> str | None:
    """A preset id for user input like " Balanced ", or None."""
    if not isinstance(value, str):
        return None
    clean = value.strip().lower()
    return clean if clean in PRESET_IDS else None


def preset_rank(preset: object) -> int:
    """How clean a preset's stems are: fast 0, balanced 1, best 2. Anything else (a raw
    Demucs model's "custom", None, junk) ranks with Fast."""
    clean = normalize_preset(preset)
    return PRESET_IDS.index(clean) if clean else 0


def _stem_fission_plan(preset: str) -> SeparationPlan:
    model = stem_fission_model(preset)
    return SeparationPlan(
        preset=preset,
        engine="stem_fission",
        models=(model,),
        params={"quality": stem_fission_quality(model)},
        label=f"{preset.capitalize()} · {model_label(model)}",
    )


def preset_plan(preset: str) -> SeparationPlan:
    if preset in ("best", "balanced") and uses_stem_fission(preset):
        return _stem_fission_plan(preset)
    if preset == "best":
        models = best_models()
        return SeparationPlan(
            preset="best",
            engine="roformer",
            models=models,
            passes=len(models),
            params={"overlap": 4, "ensemble": "avg_wave"},
            label=PRESET_LABELS["best"],
        )
    if preset == "balanced":
        return SeparationPlan(
            preset="balanced",
            engine="roformer",
            models=(balanced_model(),),
            params={"overlap": 2},
            label=PRESET_LABELS["balanced"],
        )
    return SeparationPlan(
        preset="fast",
        engine="demucs",
        models=(DEFAULT_DEMUCS_MODEL,),
        params={"shifts": 1, "overlap": 0.25},
        label=PRESET_LABELS["fast"],
    )


def resolve_plan(model_name: str | None) -> SeparationPlan:
    """Plan for a preset id, or for a raw Demucs model name such as "htdemucs_ft"."""
    preset = normalize_preset(model_name)
    if preset:
        return preset_plan(preset)
    name = (model_name or "").strip() or DEFAULT_DEMUCS_MODEL
    if name == DEFAULT_DEMUCS_MODEL:
        return preset_plan("fast")
    return SeparationPlan(
        preset="custom",
        engine="demucs",
        models=(name,),
        params={"shifts": 1, "overlap": 0.25},
        label=f"Demucs · {name}",
    )


def fallback_chain(plan: SeparationPlan) -> list[SeparationPlan]:
    """Plans to try in order: the requested one, then the cheaper presets the server
    offers (Best falls straight back to Fast where Balanced is turned off)."""
    if plan.preset not in ("best", "balanced"):
        return [plan]
    offered = offered_presets()
    cheaper = PRESET_IDS[: PRESET_IDS.index(plan.preset)]
    return [plan] + [preset_plan(p) for p in reversed(cheaper) if p in offered]


# --- Availability ---


def package_available(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def package_version(name: str) -> str | None:
    try:
        return importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:
        return None


def version_tuple(version: str | None) -> tuple[int, ...]:
    parts: list[int] = []
    for piece in (version or "").split("."):
        digits = "".join(ch for ch in piece if ch.isdigit())
        if not digits:
            break
        parts.append(int(digits))
    return tuple(parts)


@lru_cache(maxsize=1)
def demucs_supports_quality_flags() -> bool:
    """--shifts/--overlap/--int24/--clip-mode are passed only to demucs >= 4.1."""
    return version_tuple(package_version("demucs")) >= (4, 1)


def weights_cached(models: tuple[str, ...], directory: Path | None = None) -> bool:
    base = directory or model_dir()
    return all((base / name).is_file() for name in models)


def remote_status() -> tuple[bool, str | None]:
    """Whether the cloud GPU can be asked: the Modal client and credentials are present.

    Deliberately offline, so the capabilities endpoint stays fast; whether the GPU app is
    deployed and a GPU is free shows when a job runs, which then falls back to Fast here.
    """
    if not package_available("modal"):
        return False, "the modal package is not installed"
    token = os.getenv("MODAL_TOKEN_ID", "").strip() and os.getenv("MODAL_TOKEN_SECRET", "").strip()
    if not token and not (Path.home() / ".modal.toml").is_file():
        return False, "Modal credentials are missing (MODAL_TOKEN_ID and MODAL_TOKEN_SECRET)"
    return True, None


def roformer_status(plan: SeparationPlan) -> tuple[bool, str | None]:
    """Whether a RoFormer plan can run now, and why not."""
    if remote_backend():
        return remote_status()
    if not package_available("audio_separator"):
        return False, "audio-separator is not installed (see requirements-ml.txt)"
    if not package_available("torch"):
        return False, "PyTorch is not installed"
    if weights_cached(plan.models) or downloads_allowed():
        return True, None
    return False, "Model weights are not downloaded and automatic download is disabled"


def runs_on_cloud(plan: SeparationPlan) -> bool:
    """Whether this plan is handed to the cloud GPU: RoFormer and Stem Fission, when Modal is on."""
    return bool(remote_backend()) and plan.engine in ("roformer", "stem_fission")


def stem_fission_status(plan: SeparationPlan) -> tuple[bool, str | None]:
    """Whether a Stem Fission plan can run now, and why not. With Modal on, the cloud GPU
    runs it, so this server needs neither the package nor the weights."""
    if remote_backend():
        return remote_status()
    if not package_available("stem_fission"):
        return False, "stem-fission is not installed (see requirements-stem-fission.txt)"
    if not package_available("torch"):
        return False, "PyTorch is not installed"
    weights = stem_fission_weights(plan.models[0]) if plan.models else ()
    if weights_cached(weights, stem_fission_model_dir()) or downloads_allowed():
        return True, None
    return False, "Model weights are not downloaded and automatic download is disabled"


def plan_status(plan: SeparationPlan) -> tuple[bool, str | None]:
    if plan.engine == "roformer":
        return roformer_status(plan)
    if plan.engine == "stem_fission":
        return stem_fission_status(plan)
    # Demucs is invoked as `python -m demucs`; tests and minimal installs may stub it
    return True, None


def cpu_realtime_factor(preset: str) -> float:
    """Seconds of processing per second of audio on this server's CPU."""
    plan = preset_plan(preset) if normalize_preset(preset) else None
    if plan is not None and plan.engine == "stem_fission" and plan.models:
        return STEM_FISSION_CPU_REALTIME_FACTORS.get(
            plan.models[0], STEM_FISSION_CPU_REALTIME_FACTORS["v1-Small"]
        )
    return CPU_REALTIME_FACTORS.get(preset, CPU_REALTIME_FACTORS["fast"])


def estimate_cpu_seconds(preset: str, duration_seconds: float) -> int:
    return int(max(1.0, duration_seconds) * cpu_realtime_factor(preset))


def estimate_remote_seconds(preset: str, duration_seconds: float) -> int:
    """The same on the cloud GPU, waiting for one and moving the audio included. A preset the
    cloud does not run (Fast) is estimated here."""
    plan = preset_plan(preset) if normalize_preset(preset) else None
    if plan is not None and plan.engine == "demucs":
        return estimate_cpu_seconds(preset, duration_seconds)
    if preset not in REMOTE_REALTIME_FACTORS:
        return estimate_cpu_seconds(preset, duration_seconds)
    factor = REMOTE_REALTIME_FACTORS[preset]
    return int(REMOTE_OVERHEAD_SECONDS + max(1.0, duration_seconds) * factor)


def estimate_seconds(preset: str, duration_seconds: float) -> int:
    """Expected separation time, on the cloud GPU for Balanced and Best when one is set up.
    These are fixed figures: services/song_eta corrects them by what this server's own
    songs took."""
    if remote_backend():
        return estimate_remote_seconds(preset, duration_seconds)
    return estimate_cpu_seconds(preset, duration_seconds)
