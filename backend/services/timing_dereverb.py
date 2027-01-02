"""Optional de-reverb of the vocal a new song is timed on.

TIMING_DEREVERB=auto runs anvuew's Mel-Band de-reverb on the vocal after the first
alignment, times the lyrics again on that dry vocal, and keeps the new timing only when
the aligner's mean confidence rises and the needs-review line count does not. The stems
the singer hears stay as separation wrote them. A failure keeps the original timing.

Off by default, so a merge does not change a song until the owner turns it on.
"""

from __future__ import annotations

import logging
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from backend import server_settings
from backend.services.separation_presets import (
    downloads_allowed,
    model_dir,
    remote_backend,
    remote_queue_seconds,
    separation_stall_seconds,
    separation_timeout_seconds,
)
from backend.workers.dereverb_worker import ROFORMER_MODEL

logger = logging.getLogger(__name__)

Progress = Callable[[float | None, str], None]


def enabled() -> bool:
    """TIMING_DEREVERB: auto tries the dry vocal; anything else, including unset, leaves timing as it is."""
    return (server_settings.env("TIMING_DEREVERB") or "").strip().lower() == "auto"


def scores(report: dict[str, Any] | None) -> dict[str, Any]:
    report = report or {}
    return {
        "mean_confidence": report.get("mean_confidence"),
        "low_confidence_lines": report.get("low_confidence_lines"),
    }


def prefer_dereverb(original: dict[str, Any], candidate: dict[str, Any]) -> bool:
    """Keep the dry timing only when confidence rises and needs-review does not."""
    before, after = scores(original), scores(candidate)
    if before["mean_confidence"] is None or after["mean_confidence"] is None:
        return False
    if before["low_confidence_lines"] is None or after["low_confidence_lines"] is None:
        return False
    return (
        after["mean_confidence"] > before["mean_confidence"]
        and after["low_confidence_lines"] <= before["low_confidence_lines"]
    )


def maybe_improve(
    vocals_path: str,
    lyric_data: dict[str, Any],
    lines: list[dict[str, Any]],
    report: dict[str, Any],
    lyric_timing: str,
    progress: Progress | None = None,
    cancel_event: Any | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any], str, dict[str, Any] | None]:
    """The timing to keep, and the audit record when TIMING_DEREVERB=auto.

    Never raises for a de-reverb or re-timing failure: the original timing comes back.
    A cancel still raises, so the song stops.
    """
    if not enabled():
        return lines, report, lyric_timing, None
    note: dict[str, Any] = {
        "mode": "auto",
        "model": ROFORMER_MODEL,
        "chosen": "original",
        "original": scores(report),
        "dereverb": None,
        "error": None,
    }
    try:
        _check_cancel(cancel_event)
        if progress:
            progress(None, "Trying a drier vocal for the lyric timing…")
        dry_lines, dry_report, dry_timing = _time_dry_vocal(
            vocals_path, lyric_data, progress, cancel_event
        )
        note["dereverb"] = scores(dry_report)
        if prefer_dereverb(report, dry_report):
            note["chosen"] = "dereverb"
            logger.info(
                "Kept de-reverbed lyric timing "
                f"(confidence {note['original']['mean_confidence']} -> "
                f"{note['dereverb']['mean_confidence']}, needs review "
                f"{note['original']['low_confidence_lines']} -> "
                f"{note['dereverb']['low_confidence_lines']})"
            )
            return dry_lines, dry_report, dry_timing, note
        logger.info(
            "Kept the original lyric timing after de-reverb "
            f"(confidence {note['original']['mean_confidence']} vs "
            f"{note['dereverb']['mean_confidence']}, needs review "
            f"{note['original']['low_confidence_lines']} vs "
            f"{note['dereverb']['low_confidence_lines']})"
        )
        return lines, report, lyric_timing, note
    except Exception as exc:
        if cancel_event is not None and cancel_event.is_set():
            raise
        if type(exc).__name__ in {"AlignmentCancelled", "ListeningCancelled"}:
            raise
        note["error"] = str(exc)
        logger.warning(f"De-reverb for lyric timing failed; keeping the original timing: {exc}")
        return lines, report, lyric_timing, note


def _check_cancel(cancel_event: Any | None) -> None:
    if cancel_event is not None and cancel_event.is_set():
        from backend.services.lyric_sync import AlignmentCancelled

        raise AlignmentCancelled("Lyric alignment cancelled by user")


def _time_dry_vocal(
    vocals_path: str,
    lyric_data: dict[str, Any],
    progress: Progress | None,
    cancel_event: Any | None,
) -> tuple[list[dict[str, Any]], dict[str, Any], str]:
    from backend.services.lyric_sync import sync_lyrics
    from backend.services.sync_review import review

    with tempfile.TemporaryDirectory(prefix="karaoke-timing-dereverb-") as tmp:
        dry = Path(tmp) / "vocals.wav"
        _dereverb(Path(vocals_path), Path(tmp), cancel_event)
        if not dry.is_file():
            raise RuntimeError("de-reverb wrote no dry vocal")
        _listen(dry, cancel_event)
        result = sync_lyrics(
            str(dry),
            lyric_data["lines"],
            lyric_data=lyric_data,
            progress=progress,
            cancel_event=cancel_event,
        )
        reviewed, reviewed_report = review(
            str(dry), result.lines, result.report, cancel_event=cancel_event
        )
        return reviewed, reviewed_report, result.lyric_timing


def _dereverb(vocals: Path, out_dir: Path, cancel_event: Any | None) -> None:
    if remote_backend():
        from backend.services.remote_dereverb import run_remote

        outcome = run_remote(
            vocals,
            out_dir,
            "roformer",
            lambda _line: None,
            cancel_event,
            timeout_s=separation_timeout_seconds(),
            stall_s=separation_stall_seconds(),
            queue_s=remote_queue_seconds(),
        )
        if outcome.returncode != 0 or not (out_dir / "vocals.wav").is_file():
            reason = outcome.reason or f"exit {outcome.returncode}"
            raise RuntimeError(f"cloud de-reverb failed ({reason})")
        return
    cmd = [
        sys.executable,
        "-u",
        "-m",
        "backend.workers.dereverb_worker",
        "--audio",
        str(vocals),
        "--out",
        str(out_dir),
        "--engine",
        "roformer",
        "--model-dir",
        str(model_dir()),
        "--allow-download",
        "1" if downloads_allowed() else "0",
    ]
    done = subprocess.run(
        cmd,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if done.returncode != 0 or not (out_dir / "vocals.wav").is_file():
        tail = "\n".join(done.stderr.strip().splitlines()[-6:])
        raise RuntimeError(f"de-reverb failed (exit {done.returncode}): {tail}")


def _listen(vocals: Path, cancel_event: Any | None) -> None:
    from backend.services import local_listening, transcript_cache
    from backend.services.separation_presets import remote_backend as remote

    if transcript_cache.load(vocals) is not None:
        return
    if remote():
        # The cloud de-reverb already tried to write the transcript down. A miss is not fatal.
        return
    local_listening.ensure(str(vocals), None, cancel_event)
