"""Times again the lines a song's first alignment was unsure of, or put in the wrong place.

The first pass looks for each line near a first estimate (lyric_sync). A line it could not
place well keeps that estimate and a low confidence, and used to wait for somebody to press
"Re-align this line". retime_weak_lines does that for every such line at once: each is
searched again by the neural aligner in the whole stretch between its nearest lines that
*are* placed well, in one worker call on the saved emission, and the new timing is kept only
where it is clearly better and the line stays between its neighbours.

With what was heard sung (a transcript's words, lyric_check) it also knows where a line's
words are: a weak line is searched where it was heard, and a line the first pass was *sure*
of is searched again too when its words were heard somewhere else and *other* words were
heard where it sits (a section that drifted with timing made for another version, a line
set on words that only sound like it). Such a line needs no better score than it had, only
a timing the aligner accepts at the place it was heard. A place where the transcript holds
nothing says nothing: the model may have missed a repeat, so that line stays.

Lines timed by hand, lines with word timing from the lyrics and lines the server added are
never moved. Without the neural aligner nothing is changed.
"""

import logging
from typing import Any

from backend.services import lyric_check
from backend.services.line_realign import line_words
from backend.services.lyric_check import HeardSpan, HeardUnit
from backend.services.lyric_language import song_language
from backend.services.lyric_sync import (
    LOW_CONFIDENCE,
    NeuralAlignmentFailed,
    merge_line,
    neural_slot,
    romaji_onto_characters,
    romaji_spelling,
    run_neural_pass,
)
from backend.services.lyric_tokenize import normalize_for_mms
from backend.services.sync_confidence import evidence_score, line_confidence, load_evidence

logger = logging.getLogger(__name__)

# Methods whose timing is the server's own guess, so it may be redone
RETIMED_METHODS = ("ctc", "dsp", "fallback")
# How far before and after its current place a line is looked for, inside its neighbours
REACH_SEC = 8.0
# A stretch shorter than this holds no line
MIN_WINDOW_SEC = 1.0
# The new timing must beat the old confidence by this much, and no longer be low
MIN_GAIN = 0.1
# Lines may touch their neighbours by this much (the review's overlap check allows the same)
OVERLAP_SEC = 0.05
# What was heard is gone by only when it holds this share of the lyrics' words
MIN_TRUST_LYRICS_HEARD = 0.4
# A line is in the wrong place when its words were heard this far from its start...
MISPLACED_SEC = 1.5
# ...it has at least this many words (fewer are heard all over a song)...
MIN_PLACED_WORDS = 3
# ...and under this share of them was heard where it sits, this far around it...
HEARD_HERE_SHARE = 0.6
HEARD_HERE_MARGIN_SEC = 1.0
# ...while other words were: at least this many heard there for each word of the line
OTHER_WORDS_HERE = 0.5
# A line is searched this far around where it was heard
HEARD_MARGIN_SEC = 1.0


def _num(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def is_weak(line: dict[str, Any]) -> bool:
    """A line whose timing is the server's own and scored low."""
    confidence = line.get("confidence")
    return (
        line.get("align_method") in RETIMED_METHODS
        and not line.get("added")
        and isinstance(confidence, (int, float))
        and confidence < LOW_CONFIDENCE
    )


def search_windows(lines: list[dict[str, Any]], weak: list[int]) -> dict[int, tuple[float, float]]:
    """Where each weak line is looked for: from the end of the nearest line before it that is
    not weak to the start of the nearest one after it, and no further than REACH_SEC from
    where it is now."""
    weak_set = set(weak)
    windows = {}
    for i in weak:
        before = next((j for j in range(i - 1, -1, -1) if j not in weak_set), None)
        after = next((j for j in range(i + 1, len(lines)) if j not in weak_set), None)
        start, end = _num(lines[i].get("start_time")), _num(lines[i].get("end_time"))
        lo = max(0.0, start - REACH_SEC)
        hi = max(end, start) + REACH_SEC
        if before is not None:
            lo = max(lo, _num(lines[before].get("end_time")))
        if after is not None:
            hi = min(hi, _num(lines[after].get("start_time")))
        if hi - lo >= MIN_WINDOW_SEC:
            windows[i] = (round(lo, 3), round(hi, 3))
    return windows


def _may_move(line: dict[str, Any]) -> bool:
    return line.get("align_method") in RETIMED_METHODS and not line.get("added")


def heard_here(line: dict[str, Any], heard: list[HeardUnit]) -> bool | None:
    """Whether a line's words were heard where the line sits: True when most of them were,
    False when other words were heard there, None when too little was heard there to say
    (the model may have missed what is sung)."""
    keys = lyric_check.text_keys(lyric_check.line_text(line))
    lo = _num(line.get("start_time")) - HEARD_HERE_MARGIN_SEC
    hi = _num(line.get("end_time")) + HEARD_HERE_MARGIN_SEC
    near = [unit.key for unit in heard if lo <= unit.start <= hi]
    if len(lyric_check.shared_pairs(keys, near)) >= HEARD_HERE_SHARE * max(1, len(keys)):
        return True
    return False if len(near) >= OTHER_WORDS_HERE * max(1, len(keys)) else None


def heard_elsewhere(
    lines: list[dict[str, Any]], heard: list[HeardUnit] | None
) -> dict[int, HeardSpan]:
    """Where the lines that may be moved were heard, by line index, for those heard away
    from where they sit while other words were heard there: empty unless what was heard
    holds enough of the lyrics to go by."""
    if not heard:
        return {}
    match = lyric_check.compare(heard, lines)
    if match is None or match.lyrics_heard < MIN_TRUST_LYRICS_HEARD:
        return {}
    elsewhere = {}
    for i, span in match.line_spans.items():
        line = lines[i]
        if not isinstance(line, dict) or not _may_move(line):
            continue
        if len(lyric_check.text_keys(lyric_check.line_text(line))) < MIN_PLACED_WORDS:
            continue
        if abs(_num(line.get("start_time")) - span.start) <= MISPLACED_SEC:
            continue
        if heard_here(line, heard) is False:
            elsewhere[i] = span
    return elsewhere


def _fits(lines: list[dict[str, Any]], i: int, candidate: dict[str, Any]) -> bool:
    """Whether a new timing leaves line ``i`` after the line before it and before the next."""
    start, end = _num(candidate.get("start_time")), _num(candidate.get("end_time"))
    if i > 0 and start < _num(lines[i - 1].get("end_time")) - OVERLAP_SEC:
        return False
    return not (i + 1 < len(lines) and end > _num(lines[i + 1].get("start_time")) + OVERLAP_SEC)


def retime_weak_lines(
    vocals_path: str,
    lines: list[dict[str, Any]],
    *,
    heard: list[HeardUnit] | None = None,
    cancel_event: Any | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """The lines with every weak one timed again where that is clearly better, and, given
    what was ``heard`` sung, every line that sits away from where its words were heard
    moved there when the aligner finds it there. Returns the lines and how many changed.
    See the module docstring."""
    weak = [i for i, line in enumerate(lines) if isinstance(line, dict) and is_weak(line)]
    windows = search_windows(lines, weak)
    # A line heard somewhere else is looked for there, weak or not
    misplaced = heard_elsewhere(lines, heard)
    for i, span in misplaced.items():
        windows[i] = (
            round(max(0.0, span.start - HEARD_MARGIN_SEC), 3),
            round(span.end + HEARD_MARGIN_SEC, 3),
        )
    request, asked = [], {}
    language = song_language(lines)
    for i, (lo, hi) in windows.items():
        line = lines[i]
        words = line_words(line)
        normalized = romaji_spelling(line)
        by_romaji = bool(normalized)
        if not by_romaji:
            normalized = [normalize_for_mms(w, language) for w in words]
        if not words or not any(normalized):
            continue
        asked[i] = (by_romaji, sum(1 for w in normalized if w))
        request.append({"index": i, "window_start": lo, "window_end": hi, "words": normalized})
    if not request:
        return lines, 0
    try:
        with neural_slot(cancel_event=cancel_event):
            response = run_neural_pass(vocals_path, request, cancel_event=cancel_event)
    except NeuralAlignmentFailed as exc:
        logger.info(f"No weak lines timed again: {exc}")
        return lines, 0

    evidence = load_evidence(vocals_path)
    proposals: list[tuple[float, int, dict[str, Any]]] = []
    for result in response.get("lines") or []:
        i = result.get("index") if isinstance(result, dict) else None
        if i not in asked:
            continue
        by_romaji, alignable = asked[i]
        line = lines[i]
        if by_romaji:
            result = romaji_onto_characters(result, line)
            alignable = len(line.get("words") or [])
        merged, method, score = merge_line(line, result, windows[i], alignable, widen_to_dsp=False)
        if method != "ctc":
            continue
        confidence = line_confidence("ctc", evidence_score(merged.get("words"), evidence), score)
        if confidence is None or confidence < LOW_CONFIDENCE:
            continue
        # A line heard elsewhere needs no better score than it had at the wrong place
        if i not in misplaced and confidence < _num(line.get("confidence")) + MIN_GAIN:
            continue
        proposals.append(
            (confidence, i, {**merged, "align_method": "ctc", "confidence": confidence})
        )
    if not proposals:
        return lines, 0

    # The surest first: two lines searched in one stretch may have found the same place. A
    # line that does not fit yet is tried again after the others: a section that moves as
    # one makes room for its lines from one end
    out = list(lines)
    retimed = 0
    pending = sorted(proposals, key=lambda p: (-p[0], p[1]))
    while pending:
        waiting = []
        for proposal in pending:
            _, i, candidate = proposal
            if _fits(out, i, candidate):
                out[i] = candidate
                retimed += 1
            else:
                waiting.append(proposal)
        if len(waiting) == len(pending):
            break
        pending = waiting
    return (out, retimed) if retimed else (lines, 0)
