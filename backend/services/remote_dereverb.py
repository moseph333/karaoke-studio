"""De-reverb a vocal stem on the cloud GPU (SEPARATION_REMOTE=modal).

The Modal function `dereverb` in gpu/modal_app.py runs backend.workers.dereverb_worker on a
GPU, then the same emission and transcript steps `separate` runs on a new vocal. The
alignment benchmark and, when TIMING_DEREVERB=auto, a new song's timing call this. The
instrumental is never sent here. When Modal is off the caller runs the worker here instead.
"""

import logging
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from backend.services import emission_cache, transcript_cache
from backend.services.modal_jobs import RemoteOutcome, run_modal_job
from backend.services.separation_presets import remote_backend, remote_status

logger = logging.getLogger(__name__)

FUNCTION_NAME = "dereverb"


def available() -> tuple[bool, str | None]:
    """Whether the cloud GPU can be asked to de-reverb: Modal is on and credentials are here."""
    if not remote_backend():
        return False, "SEPARATION_REMOTE is not modal"
    return remote_status()


def run_remote(
    vocals_file: Path,
    out_dir: Path,
    engine: str,
    on_line: Callable[[str], None],
    cancel_event: Any | None,
    *,
    timeout_s: float,
    stall_s: float,
    queue_s: float,
    quality: str = "",
) -> RemoteOutcome:
    """Dry vocals_file on the cloud GPU into out_dir/vocals.wav, and keep the emission and
    transcript the GPU sends back, keyed by the dry vocal's bytes."""
    started_at = time.monotonic()
    kwargs: dict[str, Any] = {
        "vocals": vocals_file.read_bytes(),
        "filename": vocals_file.name,
        "engine": engine,
    }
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
        resource="GPU",
        queue_setting="SEPARATION_REMOTE_QUEUE_SEC",
    )
    if result is not None:
        gpu = result.get("gpu") or "an unknown GPU"
        logger.info(
            f"Cloud GPU de-reverb on {gpu} finished with exit {outcome.returncode} "
            f"after {time.monotonic() - started_at:.0f}s"
        )
        if outcome.returncode == 0:
            _save_dry(result, out_dir)
    return outcome


def _save_dry(result: dict, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    vocals = result.get("vocals")
    if isinstance(vocals, bytes) and vocals:
        (out_dir / "vocals.wav").write_bytes(vocals)
        emission = result.get("emission")
        if isinstance(emission, bytes):
            kept = emission_cache.store(vocals, emission)
            if kept is not None:
                logger.info(f"Kept the cloud GPU's neural listening pass as {kept.name}")
        transcript = result.get("transcript")
        if isinstance(transcript, bytes):
            kept = transcript_cache.store(vocals, transcript)
            if kept is not None:
                logger.info(f"Kept the cloud GPU's transcript as {kept.name}")
