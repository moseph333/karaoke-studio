"""The review of a song's lines right after they are timed, before anybody sees them.

lyric_sync.sync_lyrics times the lines it is given once and reports how sure it is. review()
acts on that report, so a new song arrives corrected rather than flagged:

- lines the first pass was unsure of are looked for again between the lines it was sure of,
  and moved where that is clearly better (line_retime.retime_weak_lines);
- the repeats the lyrics leave out are added where the neural aligner hears them sung
  (repeat_fill.fill_repeats);
- the lines the song ends up with are compared with what was heard sung, where a cloud
  separation wrote that down, and the report keeps the figures as ``lyrics_check``
  (lyric_choice.heard_check), whichever aligner timed them.

Lines are only added to lyrics that are new to the song (an intake, replaced lyrics). When the
song's own lines are timed again (``add_lines=False``), a line somebody deleted stays deleted.
The intake, the re-sync job and a re-separation's re-timing all come through here, so a song is
reviewed the same way whichever of them timed it. Nothing here raises for a step that could not
run: the lines come back as they were timed.
"""

import logging
import statistics
from typing import Any

from backend.services.line_retime import retime_weak_lines
from backend.services.lyric_choice import heard_check
from backend.services.lyric_sync import LOW_CONFIDENCE, UNCOVERED
from backend.services.repeat_fill import fill_repeats
from backend.services.sync_confidence import uncovered_vocals

logger = logging.getLogger(__name__)


def still_uncovered(report: dict[str, Any], lines: list[dict[str, Any]]) -> list[dict]:
    """The report's stretches of singing that none of ``lines`` covers."""
    regions = [tuple(r) for r in report.get("vocal_regions") or []]
    return uncovered_vocals(
        regions, lines, UNCOVERED["min_seconds"], UNCOVERED["line_margin_seconds"]
    )


def add_repeats(
    vocals_path: str, lines: list[dict[str, Any]], report: dict[str, Any]
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """The lines with the repeats the lyric file left out, and the report saying how many."""
    lines, added = fill_repeats(vocals_path, lines, report["uncovered_vocals"])
    if not added:
        return lines, report
    report = {
        **report,
        "lines_added_repeats": added,
        "uncovered_vocals": still_uncovered(report, lines),
    }
    return lines, report


def recounted(report: dict[str, Any], lines: list[dict[str, Any]]) -> dict[str, Any]:
    """The report's counts by method, its confidence figures and its uncovered vocals, taken
    again from ``lines`` after some of them moved."""
    methods = [line.get("align_method") for line in lines]
    confidences = [
        float(line["confidence"])
        for line in lines
        if isinstance(line.get("confidence"), (int, float))
    ]
    return {
        **report,
        "lines_ctc": methods.count("ctc"),
        "lines_dsp": methods.count("dsp"),
        "lines_fallback": methods.count("fallback"),
        "low_confidence_lines": sum(1 for c in confidences if c < LOW_CONFIDENCE),
        "mean_confidence": round(statistics.fmean(confidences), 3) if confidences else None,
        "uncovered_vocals": still_uncovered(report, lines),
    }


def retime(
    vocals_path: str,
    lines: list[dict[str, Any]],
    report: dict[str, Any],
    cancel_event: Any | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """The lines with the unsure ones timed again, and the report saying how many moved."""
    lines, retimed = retime_weak_lines(vocals_path, lines, cancel_event=cancel_event)
    if not retimed:
        return lines, report
    return lines, {**recounted(report, lines), "lines_retimed": retimed}


def review(
    vocals_path: str,
    lines: list[dict[str, Any]],
    report: dict[str, Any],
    *,
    add_lines: bool = True,
    cancel_event: Any | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """``lines`` and ``report`` as sync_lyrics returned them, corrected where the report shows
    how. See the module docstring."""
    # Only the neural aligner can tell which words are sung
    if report.get("engine") == "ctc":
        # Before anything is added: a line moved to where it is sung leaves no gap to fill
        if report.get("low_confidence_lines"):
            lines, report = retime(vocals_path, lines, report, cancel_event)
        if add_lines and report.get("uncovered_vocals"):
            lines, report = add_repeats(vocals_path, lines, report)
    check = heard_check(vocals_path, lines)
    return lines, ({**report, "lyrics_check": check} if check else report)
