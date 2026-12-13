"""Adds the sung parts a song's lyrics leave out, from what was heard sung.

repeat_fill tries the short lines a song repeats in every stretch of singing no line covers,
which finds a hook written once. It cannot find a whole chorus that comes back, nor words
the lyrics never held (a bridge left out, an outro, a verse of another version). Where a
cloud separation wrote down what it heard (transcript_cache), fill_heard() reads the words
heard in each uncovered stretch and makes lines of them:

- heard words that are one of the song's own lines (most of its words, in order) become
  that line again, with the lyrics' spelling, marked ``added: "repeat"``;
- the heard words left over become lines as the transcript wrote them, marked
  ``added: "heard"``, when the model was sure of them and there are enough to make a line.

Two things keep a mishearing out. The transcript is only trusted where the lyrics are
silent if it holds a good share of the lyrics where they are not (MIN_TRUST_LYRICS_HEARD).
And every new line is handed to the neural aligner, which must find those words at that
place in the vocals (MIN_CONFIRM_SCORE, every word placed): two models have to agree, and
the line takes the aligner's word timing. So nothing is added without the neural aligner.

Text and times only apart from that one aligner call. The studio shows added lines for
review; a line the user deletes stays deleted (sync_review adds lines only to new lyrics).
"""

import logging
from dataclasses import dataclass
from typing import Any

from backend.services import lyric_check
from backend.services.line_realign import line_words
from backend.services.lyric_check import HeardUnit
from backend.services.lyric_language import song_language
from backend.services.lyric_sync import (
    NeuralAlignmentFailed,
    neural_slot,
    romaji_onto_characters,
    romaji_spelling,
    run_neural_pass,
)
from backend.services.lyric_tokenize import normalize_for_mms, tokenize_lyric_text

logger = logging.getLogger(__name__)

# The transcript must hold this share of the lyrics' words to be trusted where they are silent
MIN_TRUST_LYRICS_HEARD = 0.4
# One of the song's lines is heard again where this share of its words is heard in order
REPEAT_SHARE = 0.75
MIN_REPEAT_WORDS = 2
# Heard words become a line of their own from this many words, and at most this many
MIN_LINE_WORDS = 3
MAX_LINE_WORDS = 10
# ...when the model was this sure of them on average
MIN_PROBABILITY = 0.7
# A pause this long between heard words starts a new line
PHRASE_GAP_SEC = 0.8
# The aligner looks for a line's words this far around where they were heard
WINDOW_MARGIN_SEC = 0.5
# ...and must find every word, this sure of the line
MIN_CONFIRM_SCORE = 0.5
# A new line may reach this far outside its stretch, and keeps this far from the one before
STRETCH_SLACK_SEC = 0.5
LINE_GAP_SEC = 0.05
# Marks a line may end with; other punctuation at a line's end is dropped
_KEPT_ENDINGS = "?!"
_DROPPED_EDGES = " .,;:-\u2013\u2014\u2026"


@dataclass(frozen=True)
class HeardWord:
    text: str
    start: float
    end: float
    probability: float
    segment: int
    keys: tuple[str, ...]


@dataclass(frozen=True)
class Proposal:
    """A line to add: the words to show and time, where they were heard, and the song's own
    line they repeat (None for words the lyrics never held)."""

    words: tuple[str, ...]
    text: str
    start: float
    end: float
    template: int | None


def heard_words(units: list[HeardUnit]) -> list[HeardWord]:
    """The heard words, each with the keys it is compared by (a CJK word has several)."""
    words: list[HeardWord] = []
    last = None
    for unit in units:
        if unit.word == last:
            previous = words[-1]
            words[-1] = HeardWord(
                previous.text,
                previous.start,
                previous.end,
                previous.probability,
                previous.segment,
                (*previous.keys, unit.key),
            )
        else:
            words.append(
                HeardWord(
                    unit.text, unit.start, unit.end, unit.probability, unit.segment, (unit.key,)
                )
            )
            last = unit.word
    return words


def own_lines(lines: list[dict[str, Any]]) -> list[tuple[tuple[str, ...], int]]:
    """Each different line of the song as word keys, with the index of the first line that
    reads so, longest first. Lines too short to tell apart from chance are left out."""
    first: dict[tuple[str, ...], int] = {}
    for index, line in enumerate(lines):
        keys = tuple(lyric_check.text_keys(lyric_check.line_text(line)))
        if len(keys) >= MIN_REPEAT_WORDS:
            first.setdefault(keys, index)
    return sorted(first.items(), key=lambda item: -len(item[0]))


def _heard_line_at(
    keys: list[str], at: int, candidates: list[tuple[tuple[str, ...], int]]
) -> tuple[int, int, int] | None:
    """The song's line heard from key position ``at``: (line index, first matched key, last
    matched key), the fullest match of the longest line, or None."""
    best = None
    for line_keys, index in candidates:
        heard = keys[at : at + len(line_keys) + 1]
        pairs = lyric_check.shared_pairs(list(line_keys), heard)
        # The line has to begin here: its first word, or its second after one misheard
        if not pairs or pairs[0][1] > 1 or len(pairs) < REPEAT_SHARE * len(line_keys):
            continue
        share = len(pairs) / len(line_keys)
        if best is None or (share, len(line_keys)) > best[0]:
            best = ((share, len(line_keys)), index, at + pairs[0][1], at + pairs[-1][1])
    return best[1:] if best else None


def tidy(words: list[str]) -> str:
    """Heard words as a lyric line: a capital first, no full stop or comma at its end."""
    text = " ".join(words).strip()
    ending = text[-1] if text and text[-1] in _KEPT_ENDINGS else ""
    text = text.strip(_DROPPED_EDGES + _KEPT_ENDINGS) + ending
    return text[:1].upper() + text[1:]


def phrases(words: list[HeardWord]) -> list[list[HeardWord]]:
    """Heard words split into lines: at the transcript's own phrase ends and at pauses, and
    a long run once more at its longest pause."""
    runs: list[list[HeardWord]] = []
    for word in words:
        joined = (
            runs
            and word.segment == runs[-1][-1].segment
            and word.start - runs[-1][-1].end <= PHRASE_GAP_SEC
        )
        if joined:
            runs[-1].append(word)
        else:
            runs.append([word])
    out = []
    while runs:
        run = runs.pop(0)
        if len(run) <= MAX_LINE_WORDS:
            out.append(run)
            continue
        # Never leaving a part too short to be a line where the other could spare a word
        cuts = range(MIN_LINE_WORDS, len(run) - MIN_LINE_WORDS + 1)
        cut = max(cuts, key=lambda i: (run[i].start - run[i - 1].end, -abs(i - len(run) / 2)))
        runs[:0] = [run[:cut], run[cut:]]
    return out


def _written(words: list[HeardWord]) -> list[Proposal]:
    """Lines of the heard words no line of the song holds, where the model was sure."""
    proposals = []
    for phrase in phrases(words):
        if len(phrase) < MIN_LINE_WORDS:
            continue
        if sum(word.probability for word in phrase) / len(phrase) < MIN_PROBABILITY:
            continue
        text = tidy([word.text for word in phrase])
        tokens = tuple(tokenize_lyric_text(text))
        if len(tokens) >= MIN_LINE_WORDS:
            proposals.append(Proposal(tokens, text, phrase[0].start, phrase[-1].end, None))
    return proposals


def proposals_in(
    words: list[HeardWord], lines: list[dict[str, Any]], candidates: list
) -> list[Proposal]:
    """The lines to add for the words heard in one stretch, in time order."""
    keys = [key for word in words for key in word.keys]
    word_of = [index for index, word in enumerate(words) for _ in word.keys]
    # Key positions where a heard word begins
    starts = {
        index for index, word in enumerate(word_of) if index == 0 or word_of[index - 1] != word
    }
    proposals: list[Proposal] = []
    loose: list[HeardWord] = []
    at = 0
    while at < len(keys):
        found = _heard_line_at(keys, at, candidates) if at in starts else None
        if found is None:
            if at in starts:
                loose.append(words[word_of[at]])
            at += 1
            continue
        index, first, last = found
        loose += words[word_of[at] : word_of[first]]
        proposals += _written(loose)
        loose = []
        template = lines[index]
        heard = words[word_of[first] : word_of[last] + 1]
        proposals.append(
            Proposal(
                tuple(line_words(template)),
                str(template.get("text") or ""),
                heard[0].start,
                heard[-1].end,
                index,
            )
        )
        at = last + 1
        while at < len(keys) and at not in starts:
            at += 1
    proposals += _written(loose)
    return sorted(proposals, key=lambda p: p.start)


def _spelling(proposal: Proposal, lines: list[dict[str, Any]]) -> tuple[list[str], bool]:
    """The words as the aligner listens for them, and whether that is a romanization."""
    if proposal.template is not None:
        romanized = romaji_spelling(lines[proposal.template])
        if romanized:
            return romanized, True
    language = song_language(lines)
    return [normalize_for_mms(word, language) for word in proposal.words], False


def _line(proposal: Proposal, neural: dict, lines: list[dict[str, Any]], new_id: int) -> dict:
    words = [
        {"word": word, "start_time": float(t["start"]), "end_time": float(t["end"])}
        for word, t in zip(proposal.words, neural["words"], strict=True)
    ]
    template = lines[proposal.template] if proposal.template is not None else {}
    line = {k: v for k, v in template.items() if k not in ("words", "confidence", "align_method")}
    line.update(
        id=new_id,
        text=proposal.text,
        start_time=words[0]["start_time"],
        end_time=words[-1]["end_time"],
        words=words,
        align_method="ctc",
        confidence=round(min(1.0, float(neural.get("line_score") or 0.0)), 3),
        added="repeat" if proposal.template is not None else "heard",
    )
    return line


def _next_id(lines: list[dict[str, Any]]) -> int:
    ids = [
        int(line.get("id", 0)) for line in lines if str(line.get("id", "")).lstrip("-").isdigit()
    ]
    return max(ids, default=-1) + 1


def fill_heard(
    vocals_path: str,
    lines: list[dict[str, Any]],
    uncovered: list[dict[str, float]],
    heard: list[HeardUnit],
    *,
    cancel_event: Any | None = None,
) -> tuple[list[dict[str, Any]], int, int]:
    """The lines with what was heard in the uncovered stretches added, in time order, and how
    many lines were added as repeats of the song's own lines and how many as heard words.
    See the module docstring; without anything to add the lines come back as they are."""
    match = lyric_check.compare(heard, lines) if heard and uncovered else None
    if match is None or match.lyrics_heard < MIN_TRUST_LYRICS_HEARD:
        return lines, 0, 0
    words = heard_words(heard)
    candidates = own_lines(lines)
    asked: list[tuple[Proposal, tuple[float, float], bool]] = []
    request = []
    for stretch in uncovered:
        a, b = float(stretch["start"]), float(stretch["end"])
        inside = [word for word in words if a <= (word.start + word.end) / 2 <= b]
        for proposal in proposals_in(inside, lines, candidates):
            spelled, romanized = _spelling(proposal, lines)
            if not spelled or not all(spelled):
                continue
            request.append(
                {
                    "index": len(asked),
                    "window_start": max(
                        0.0, a - STRETCH_SLACK_SEC, proposal.start - WINDOW_MARGIN_SEC
                    ),
                    "window_end": min(b + STRETCH_SLACK_SEC, proposal.end + WINDOW_MARGIN_SEC),
                    "words": spelled,
                }
            )
            asked.append((proposal, (a, b), romanized))
    if not request:
        return lines, 0, 0
    try:
        with neural_slot(cancel_event=cancel_event):
            response = run_neural_pass(vocals_path, request, cancel_event=cancel_event)
    except NeuralAlignmentFailed as exc:
        logger.info(f"No heard lines added: {exc}")
        return lines, 0, 0

    results = {
        result.get("index"): result
        for result in response.get("lines") or []
        if isinstance(result, dict) and result.get("status") == "ok"
    }
    added: list[dict[str, Any]] = []
    next_id = _next_id(lines)
    for index, (proposal, (a, b), romanized) in enumerate(asked):
        result = results.get(index)
        if result is None or float(result.get("line_score") or 0.0) < MIN_CONFIRM_SCORE:
            continue
        if romanized:
            characters = {"words": [{"word": word} for word in proposal.words]}
            result = romaji_onto_characters(result, characters)
        timed = result.get("words") or []
        if len(timed) != len(proposal.words) or not all(isinstance(w, dict) for w in timed):
            continue
        line = _line(proposal, result, lines, next_id)
        if line["start_time"] < a - STRETCH_SLACK_SEC or line["end_time"] > b + STRETCH_SLACK_SEC:
            continue
        if added and line["start_time"] < added[-1]["end_time"] + LINE_GAP_SEC:
            continue
        added.append(line)
        next_id += 1
    if not added:
        return lines, 0, 0
    repeats = sum(1 for line in added if line["added"] == "repeat")
    merged = sorted([*lines, *added], key=lambda line: float(line.get("start_time", 0)))
    return merged, repeats, len(added) - repeats
