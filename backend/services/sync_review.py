"""The review of a song's lines right after they are timed, before anybody sees them.

lyric_sync.sync_lyrics times the lines it is given once and reports how sure it is. review()
acts on that report, so a new song arrives corrected rather than flagged:

- lines the first pass was unsure of are looked for again between the lines it was sure of,
  and moved where that is clearly better; and where a cloud separation wrote down what it
  heard sung, a line whose words were heard somewhere else, with other words heard where
  it sits, is moved there (line_retime.retime_weak_lines);
- where a cloud separation wrote down what it heard sung, the words heard in stretches of
  singing no line covers become lines: the song's own lines sung again, and words the
  lyrics never held (heard_fill.fill_heard);
- the repeats the lyrics leave out are added where the neural aligner hears them sung
  (repeat_fill.fill_repeats);
- the lines the song ends up with are compared with what was heard sung, where a cloud
  separation wrote that down, and the report keeps the figures as ``lyrics_check``
  (lyric_choice.check_of), whichever aligner timed them: with ``doubt`` for lyrics of
  another song and ``other_version`` for lyrics of another version of it (lyric_version).

Lines are only added to lyrics that are new to the song (an intake, replaced lyrics). When the
song's own lines are timed again (``add_lines=False``), a line somebody deleted stays deleted.
The intake, the re-sync job and a re-separation's re-timing all come through here, so a song is
reviewed the same way whichever of them timed it. Nothing here raises for a step that could not
run: the lines come back as they were timed.
"""

import logging
import statistics
from typing import Any

from backend.services import lyric_choice
from backend.services.heard_fill import fill_heard
from backend.services.line_retime import retime_weak_lines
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
        "lines_added_repeats": report.get("lines_added_repeats", 0) + added,
        "uncovered_vocals": still_uncovered(report, lines),
    }
    return lines, report


def add_heard(
    vocals_path: str,
    lines: list[dict[str, Any]],
    report: dict[str, Any],
    heard: list,
    cancel_event: Any | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """The lines with what was heard in the uncovered stretches, and the report saying how
    many lines that added: the song's own lines sung again count as repeats."""
    lines, repeats, written = fill_heard(
        vocals_path, lines, report["uncovered_vocals"], heard, cancel_event=cancel_event
    )
    if not repeats and not written:
        return lines, report
    report = {**report, "uncovered_vocals": still_uncovered(report, lines)}
    if repeats:
        report["lines_added_repeats"] = report.get("lines_added_repeats", 0) + repeats
    if written:
        report["lines_added_heard"] = written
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
    heard: list | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """The lines with the unsure ones timed again, and those ``heard`` somewhere else moved
    there, and the report saying how many changed."""
    lines, retimed = retime_weak_lines(vocals_path, lines, heard=heard, cancel_event=cancel_event)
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
    found = _heard(vocals_path)
    # Only the neural aligner can tell which words are sung
    if report.get("engine") == "ctc":
        # Before anything is added: a line moved to where it is sung leaves no gap to fill
        heard = found[0] if found else None
        if report.get("low_confidence_lines") or heard:
            lines, report = retime(vocals_path, lines, report, cancel_event, heard)
        # What was heard first: it knows which words were sung, the repeats only try some
        if add_lines and found and report.get("uncovered_vocals"):
            lines, report = add_heard(vocals_path, lines, report, found[0], cancel_event)
        if add_lines and report.get("uncovered_vocals"):
            lines, report = add_repeats(vocals_path, lines, report)
    check = lyric_choice.check_of(found, lines, _regions(vocals_path) if found else None)
    return lines, ({**report, "lyrics_check": check} if check else report)


def _regions(vocals_path: str) -> list | None:
    """Where the stem is loud (lyric_choice.heard_regions), or None. Never raises."""
    try:
        return lyric_choice.heard_regions(vocals_path)
    except Exception as exc:
        logger.warning(f"Where the vocals are loud is not known: {exc}")
        return None


def _heard(vocals_path: str) -> tuple[list, dict[str, Any]] | None:
    """What was heard sung in the stem (lyric_choice.heard_words), or None. Never raises."""
    try:
        return lyric_choice.heard_words(vocals_path)
    except Exception as exc:
        logger.warning(f"What was heard sung could not be read: {exc}", exc_info=True)
        return None
