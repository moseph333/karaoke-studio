"""Balanced and Best on a cloud GPU (SEPARATION_REMOTE=modal).

The Modal function `separate` in gpu/modal_app.py runs backend.workers.roformer_worker
unchanged on a GPU, or backend.workers.stem_fission_worker when the plan asks for Stem Fission. Its stderr comes back line by line through modal_jobs, so
separation_progress.ProgressTracker reads the same text as for a local run, and the two stems
come back as the call's return value, with the neural aligner's emission for the new vocals
when the GPU could compute it (kept by emission_cache, so lyric alignment skips its slowest
step here) and what the GPU heard sung in them (kept by transcript_cache, for checking a
song's lyrics against the recording). When the service cannot be reached, or no GPU starts
the job within SEPARATION_REMOTE_QUEUE_SEC, RemoteUnavailable tells the separator to skip the
other cloud presets and fall back to Fast here.

A cloud GPU that did not take a job is remembered for SEPARATION_REMOTE_SKIP_SEC (5
minutes; mark_down): the songs after it skip the cloud presets straight away instead of each
waiting SEPARATION_REMOTE_QUEUE_SEC for a GPU that is not coming, warm-ups stop, and the owner
gets an alert (services/alerts.py). A cloud separation that works ends it early (mark_up).

warm_up() starts a GPU container when a song's intake begins, so that Modal finds a GPU and
boots the image while the audio downloads; the container then waits
SEPARATION_REMOTE_SCALEDOWN_SEC for the separation. The pipeline repeats it while a download
runs (at most every WARMUP_INTERVAL_SECONDS, under that window) so the container stays up.
"""

import logging
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from backend import server_settings
from backend.services import alerts, cloud_ceiling, emission_cache, transcript_cache
from backend.services.modal_jobs import STARTED, RemoteOutcome, RemoteUnavailable, run_modal_job
from backend.services.separation_presets import (
    REMOTE_REALTIME_FACTORS,
    SeparationPlan,
    remote_app_name,
    remote_backend,
    remote_status,
)

logger = logging.getLogger(__name__)

FUNCTION_NAME = "separate"
# Shorter than the GPU container's default 30 s scale-down window, so repeated warm-ups during
# a long download keep one container up
WARMUP_INTERVAL_SECONDS = 20.0

_warmup_lock = threading.Lock()
_last_warmup: float | None = None

# Five minutes: long enough that a queue of songs does not each wait for a GPU that is not
# coming, short enough that one refusal does not make an evening's songs with the basic model
DEFAULT_SKIP_SECONDS = 300.0
# Until when (time.monotonic()) the cloud GPU counts as not answering, and why
_down_lock = threading.Lock()
_down_until: float | None = None
_down_reason = ""

__all__ = [
    "FUNCTION_NAME",
    "STARTED",
    "RemoteOutcome",
    "RemoteUnavailable",
    "run_remote",
    "warm_up",
]


def skip_seconds() -> float:
    """SEPARATION_REMOTE_SKIP_SEC: how long a cloud GPU that did not take a job is skipped
    (300; 0 never skips it, so every song waits for it again)."""
    raw = (server_settings.env("SEPARATION_REMOTE_SKIP_SEC") or "").strip()
    try:
        value = float(raw) if raw else DEFAULT_SKIP_SECONDS
    except ValueError:
        return DEFAULT_SKIP_SECONDS
    return max(0.0, value) if value == value else DEFAULT_SKIP_SECONDS  # NaN: the default


def mark_down(reason: str) -> None:
    """The cloud GPU did not take a job: skip it for skip_seconds(), and tell the owner when
    this starts a spell (not again while it lasts). Never raises."""
    global _down_until, _down_reason
    seconds = skip_seconds()
    if seconds <= 0:
        return
    now = time.monotonic()
    with _down_lock:
        began = _down_until is None or now >= _down_until
        _down_until = now + seconds
        _down_reason = reason
    if began:
        minutes = round(seconds / 60)
        logger.warning(
            f"The cloud GPU did not take a separation ({reason}); songs skip it for "
            f"{minutes} minutes and use Fast on this server"
        )
        alerts.send(
            f"The cloud GPU did not take a song's separation ({reason}). Songs use Fast on the "
            f"server for the next {minutes} minutes.",
            key="cloud-gpu-down",
            every_sec=seconds,
        )


def mark_up() -> None:
    """A cloud separation worked: the GPU is used again at once."""
    global _down_until, _down_reason
    with _down_lock:
        was_down = _down_until is not None and time.monotonic() < _down_until
        _down_until = None
        _down_reason = ""
    if was_down:
        logger.info("The cloud GPU took a separation again")


def down_reason() -> str | None:
    """Why the cloud GPU is being skipped, or None when it is not: it did not take a song
    lately, or the cloud has run as long as it may in a day (``cloud_ceiling``)."""
    over = cloud_ceiling.reason()
    if over:
        return over
    with _down_lock:
        if _down_until is None or time.monotonic() >= _down_until:
            return None
        return _down_reason or "it did not answer"


def forget_down() -> None:
    """Forgets a spell of the GPU not answering (tests)."""
    global _down_until, _down_reason
    with _down_lock:
        _down_until = None
        _down_reason = ""


def prewarm_enabled() -> bool:
    """SEPARATION_REMOTE_PREWARM (default on): start a cloud GPU when a song's intake begins."""
    value = (server_settings.env("SEPARATION_REMOTE_PREWARM") or "1").strip().lower()
    return value not in ("0", "false", "no", "off")


def _spawn_warmup() -> None:
    global _last_warmup
    try:
        import modal

        modal.Function.from_name(remote_app_name(), FUNCTION_NAME).spawn(warmup=True)
    except Exception as exc:
        with _warmup_lock:
            _last_warmup = None  # let the next call try again
        logger.warning(f"Could not start a cloud GPU ahead of the separation: {exc}")
        return
    logger.info("Started a cloud GPU ahead of a separation")


def warm_up(preset: str | None, background: bool = False) -> str:
    """Start a cloud GPU for a separation at `preset` that is about to run, without waiting.

    Returns "warming", "off" (the preset runs locally, or cloud separation or warm-ups are
    off), "recent" (one was started less than WARMUP_INTERVAL_SECONDS ago) or, when not in
    the background, "failed". With background=True the request to Modal is made on a thread
    of its own, so a slow connection never holds the caller up. Never raises.
    """
    global _last_warmup
    if preset not in REMOTE_REALTIME_FACTORS or not prewarm_enabled() or not remote_backend():
        return "off"
    if not remote_status()[0]:
        return "off"
    if down_reason() is not None:
        # The songs after a GPU that did not answer skip it; starting one costs for nothing
        return "off"
    with _warmup_lock:
        now = time.monotonic()
        if _last_warmup is not None and now - _last_warmup < WARMUP_INTERVAL_SECONDS:
            return "recent"
        _last_warmup = now
    if background:
        threading.Thread(target=_spawn_warmup, name="gpu-warmup", daemon=True).start()
        return "warming"
    _spawn_warmup()
    with _warmup_lock:
        return "failed" if _last_warmup is None else "warming"


def _save_stems(result: dict, out_dir: Path, keep_emission: bool = True) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for key, name in (("vocals", "vocals.wav"), ("no_vocals", "no_vocals.wav")):
        data = result.get(key)
        if data:
            (out_dir / name).write_bytes(data)
    vocals, emission = result.get("vocals"), result.get("emission")
    if keep_emission and isinstance(vocals, bytes) and isinstance(emission, bytes):
        kept = emission_cache.store(vocals, emission)
        if kept is not None:
            logger.info(f"Kept the cloud GPU's neural listening pass as {kept.name}")
    # What the GPU heard sung, from a cloud app that listens (an older one sends none)
    transcript = result.get("transcript")
    if keep_emission and isinstance(vocals, bytes) and isinstance(transcript, bytes):
        kept = transcript_cache.store(vocals, transcript)
        if kept is not None:
            logger.info(f"Kept the cloud GPU's transcript as {kept.name}")


def run_remote(
    plan: SeparationPlan,
    audio_file: Path,
    out_dir: Path,
    on_line: Callable[[str], None],
    cancel_event: Any | None,
    *,
    timeout_s: float,
    stall_s: float,
    queue_s: float,
    on_started: Callable[[], None] | None = None,
    keep_emission: bool = True,
    on_alive: Callable[[], None] | None = None,
) -> RemoteOutcome:
    """Separate audio_file with plan on the cloud GPU into out_dir/vocals.wav and
    out_dir/no_vocals.wav, as the local worker would.

    on_line receives every line the worker writes to stderr and on_started fires once a GPU
    picks the job up; on_alive is called every few seconds while the job is with the cloud
    (run_modal_job), for the song's heartbeat. keep_emission=False drops the aligner emission the GPU sends back with
    the stems: a vocal split's "vocals" are one part of the song's, which lyrics are never
    timed on. Raises RemoteUnavailable when the service cannot be reached or no GPU starts
    the job within queue_s.
    """
    audio = audio_file.read_bytes()
    started_at = time.monotonic()
    kwargs: dict[str, Any] = {
        "audio": audio,
        "filename": audio_file.name,
        "models": list(plan.models),
        "overlap": int(plan.params.get("overlap", 2)),
        "ensemble": str(plan.params.get("ensemble", "avg_wave")),
    }
    # Sent only by the plans that need them: a cloud app deployed before it knew these
    # arguments keeps serving every other separation
    first_tags, second_tags = plan.params.get("first_tags"), plan.params.get("second_tags")
    if first_tags and second_tags:
        kwargs["first_tags"] = list(first_tags)
        kwargs["second_tags"] = list(second_tags)
    if plan.engine == "stem_fission":
        # Sent only then, so a cloud app deployed before Stem Fission keeps serving RoFormer
        kwargs["engine"] = "stem_fission"
        quality = str(plan.params.get("quality") or "")
        if quality:
            kwargs["quality"] = quality
    outcome, result = run_modal_job(
        FUNCTION_NAME,
        kwargs,
        on_line,
        cancel_event,
        timeout_s=timeout_s,
        stall_s=stall_s,
        queue_s=queue_s,
        on_started=on_started,
        on_alive=on_alive,
        resource="GPU",
        queue_setting="SEPARATION_REMOTE_QUEUE_SEC",
    )
    if result is not None:
        gpu = result.get("gpu") or "an unknown GPU"
        logger.info(
            f"Cloud GPU job on {gpu} finished with exit {outcome.returncode} "
            f"after {time.monotonic() - started_at:.0f}s"
        )
        if outcome.returncode == 0:
            _save_stems(result, out_dir, keep_emission)
    return outcome
