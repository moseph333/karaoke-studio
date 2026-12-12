"""The review of a song's lines right after they are timed, before anybody sees them.

lyric_sync.sync_lyrics times the lines it is given once and reports how sure it is. review()
acts on that report, so a new song arrives corrected rather than flagged:

- the repeats the lyrics leave out are added where the neural aligner hears them sung
  (repeat_fill.fill_repeats).

Lines are only added to lyrics that are new to the song (an intake, replaced lyrics). When the
song's own lines are timed again (``add_lines=False``), a line somebody deleted stays deleted.
The intake, the re-sync job and a re-separation's re-timing all come through here, so a song is
reviewed the same way whichever of them timed it. Nothing here raises for a step that could not
run: the lines come back as they were timed.
"""

import logging
from typing import Any

from backend.services.lyric_sync import UNCOVERED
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


def review(
    vocals_path: str,
    lines: list[dict[str, Any]],
    report: dict[str, Any],
    *,
    add_lines: bool = True,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """``lines`` and ``report`` as sync_lyrics returned them, corrected where the report shows
    how. See the module docstring."""
    # Only the neural aligner can tell which words are sung
    if report.get("engine") != "ctc":
        return lines, report
    if add_lines and report.get("uncovered_vocals"):
        lines, report = add_repeats(vocals_path, lines, report)
    return lines, report
