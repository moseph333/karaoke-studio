"""Compares a song's lyrics with what was heard sung (a transcript_cache transcript).

Text and times only, no audio. Both sides become a sequence of plain word keys (lower case,
no accents or punctuation; a CJK, kana or Hangul character is a word of its own, as in the
studio's tokenizer), and compare() finds the longest run of words they share in order. Only
words that match *beside another match* count: two unrelated songs in one language share
plenty of single words ("the", "you", "love") in order, but few pairs.

From that come the figures the intake decides by:

- ``lyrics_heard``: the share of the lyrics' words that were heard (low for lyrics of
  another song or another version);
- ``heard_in_lyrics``: the share of the heard words the lyrics hold (low when the lyrics
  write a repeated hook once, or leave a verse out);
- ``score``: the two combined (their harmonic mean), which is what listings are ranked by;
- ``line_spans``: where each line's words were heard, for the lines heard well enough;
- ``matched``: which heard words the lyrics hold, so the rest can be looked at;
- ``pairs``: the words that matched, as positions in both, for lyric_version to read the
  stretches between them.

A transcript is a mishearing in places, and the model invents words over music with no
voice: callers keep only the words that fall where the stem is loud (heard_units takes the
sync report's ``vocal_regions``). Lyrics and a transcript in different scripts (romanized
lyrics, a transcript in kana) cannot be compared word by word: compare() answers None, which
every caller takes as "nothing known", never as a mismatch.
"""

import unicodedata
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from backend.services.lyric_tokenize import is_cjk_token, tokenize_lyric_text

# A heard word counts when its middle lies in a vocal region widened by this much
REGION_MARGIN_SEC = 0.5
# Longer texts are compared by their first words (the table is words x words)
MAX_UNITS = 4000
# A line counts as heard where at least this share of its words matched
LINE_HEARD_SHARE = 0.6
# ...and those words were heard within a time a line can take
LINE_SPAN_BASE_SEC = 6.0
LINE_SPAN_PER_WORD_SEC = 1.5
# Both sides must be mostly in one kind of script to be compared
SAME_SCRIPT_SHARE = 0.6


@dataclass(frozen=True)
class HeardUnit:
    """One heard word (or one character of a CJK word) with the word's time."""

    key: str
    start: float
    end: float
    probability: float
    text: str  # the word as the transcript wrote it
    word: int  # which heard word it is part of
    segment: int  # which phrase of the transcript


@dataclass(frozen=True)
class HeardSpan:
    start: float
    end: float
    share: float  # of the line's words heard there


@dataclass
class LyricMatch:
    lyric_words: int
    heard_words: int
    matched_words: int
    lyrics_heard: float
    heard_in_lyrics: float
    score: float
    line_spans: dict[int, HeardSpan] = field(default_factory=dict)
    matched: frozenset[int] = frozenset()  # indices into the heard units
    # (index into lyric_units, index into the heard units) of each matched word, in order
    pairs: tuple[tuple[int, int], ...] = ()

    def summary(self) -> dict[str, float]:
        """The figures as a sync report keeps them."""
        return {
            "match": round(self.score, 3),
            "lyrics_heard": round(self.lyrics_heard, 3),
            "heard_in_lyrics": round(self.heard_in_lyrics, 3),
        }


def word_key(token: str) -> str:
    """A word as both sides are compared: lower case, without accents, apostrophes or
    punctuation ("Don't," and "dont" are one word)."""
    folded = unicodedata.normalize("NFKD", str(token or "")).casefold()
    return "".join(ch for ch in folded if ch.isalnum())


def text_keys(text: str) -> list[str]:
    """The word keys of a text, in order (empty tokens, such as a lone dash, are dropped)."""
    return [key for key in (word_key(token) for token in tokenize_lyric_text(text)) if key]


def _in_regions(start: float, end: float, regions: list[tuple[float, float]]) -> bool:
    middle = (start + end) / 2
    return any(a - REGION_MARGIN_SEC <= middle <= b + REGION_MARGIN_SEC for a, b in regions)


def heard_units(transcript: dict[str, Any] | None, regions: list | None = None) -> list[HeardUnit]:
    """The transcript's words as units to compare, in time order. With ``regions`` (a sync
    report's vocal_regions) only words sung where the stem is loud are kept."""
    spans = [(float(a), float(b)) for a, b in regions] if regions is not None else None
    units: list[HeardUnit] = []
    word_index = 0
    for segment_index, segment in enumerate((transcript or {}).get("segments") or []):
        if not isinstance(segment, dict):
            continue
        for word in segment.get("words") or []:
            try:
                start, end = float(word["start"]), float(word["end"])
                text = str(word["word"])
                probability = float(word.get("probability", 0.0))
            except (KeyError, TypeError, ValueError):
                continue
            if spans is not None and not _in_regions(start, end, spans):
                continue
            keys = text_keys(text)
            for key in keys:
                units.append(
                    HeardUnit(key, start, end, probability, text.strip(), word_index, segment_index)
                )
            word_index += 1 if keys else 0
    return units


def line_text(line: dict[str, Any]) -> str:
    """A line's words as written (its own words when it has them, else its text)."""
    words = [str(w.get("word") or "") for w in line.get("words") or [] if isinstance(w, dict)]
    return " ".join(w for w in words if w) or str(line.get("text") or "")


def lyric_units(lines: list[dict[str, Any]]) -> list[tuple[str, int]]:
    """Each word key of the lyrics with the index of the line it is in."""
    return [
        (key, index)
        for index, line in enumerate(lines)
        if isinstance(line, dict)
        for key in text_keys(line_text(line))
    ]


def _spaced_share(keys: list[str]) -> float:
    if not keys:
        return 0.0
    return sum(1 for key in keys if key[0].isascii() or not is_cjk_token(key)) / len(keys)


def same_script(a: list[str], b: list[str]) -> bool:
    """Whether two texts are mostly in the same kind of script: characters that are words by
    themselves (CJK, kana, Hangul) or words split by spaces."""
    share_a, share_b = _spaced_share(a), _spaced_share(b)
    spaced = share_a >= SAME_SCRIPT_SHARE and share_b >= SAME_SCRIPT_SHARE
    characters = share_a <= 1 - SAME_SCRIPT_SHARE and share_b <= 1 - SAME_SCRIPT_SHARE
    return spaced or characters


def shared_pairs(a: list[str], b: list[str]) -> list[tuple[int, int]]:
    """Positions (i in a, j in b) of the longest sequence of words the two share in order."""
    a, b = a[:MAX_UNITS], b[:MAX_UNITS]
    if not a or not b:
        return []
    ids: dict[str, int] = {}
    left = np.array([ids.setdefault(key, len(ids)) for key in a], dtype=np.int32)
    right = np.array([ids.setdefault(key, len(ids)) for key in b], dtype=np.int32)
    table = np.zeros((len(a) + 1, len(b) + 1), dtype=np.int16)
    for i in range(1, len(a) + 1):
        diagonal = table[i - 1, :-1] + (right == left[i - 1])
        # A row never falls from left to right, so its left neighbour is a running maximum
        table[i, 1:] = np.maximum.accumulate(np.maximum(table[i - 1, 1:], diagonal))
    pairs = []
    i, j = len(a), len(b)
    while i > 0 and j > 0:
        if left[i - 1] == right[j - 1] and table[i, j] == table[i - 1, j - 1] + 1:
            pairs.append((i - 1, j - 1))
            i, j = i - 1, j - 1
        elif table[i - 1, j] >= table[i, j - 1]:
            i -= 1
        else:
            j -= 1
    pairs.reverse()
    return pairs


def beside_another(pairs: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """The pairs that have a neighbour: the word before or after matched too, on both sides."""
    kept = []
    for n, (i, j) in enumerate(pairs):
        before = n > 0 and pairs[n - 1] == (i - 1, j - 1)
        after = n + 1 < len(pairs) and pairs[n + 1] == (i + 1, j + 1)
        if before or after:
            kept.append((i, j))
    return kept


def _line_spans(
    pairs: list[tuple[int, int]], lyrics: list[tuple[str, int]], heard: list[HeardUnit]
) -> dict[int, HeardSpan]:
    words_in_line: dict[int, int] = {}
    for _, index in lyrics:
        words_in_line[index] = words_in_line.get(index, 0) + 1
    heard_for_line: dict[int, list[HeardUnit]] = {}
    for i, j in pairs:
        heard_for_line.setdefault(lyrics[i][1], []).append(heard[j])
    spans = {}
    for index, units in heard_for_line.items():
        share = len(units) / words_in_line[index]
        start, end = min(u.start for u in units), max(u.end for u in units)
        longest = LINE_SPAN_BASE_SEC + LINE_SPAN_PER_WORD_SEC * words_in_line[index]
        if share >= LINE_HEARD_SHARE and end - start <= longest:
            spans[index] = HeardSpan(round(start, 3), round(end, 3), round(share, 3))
    return spans


def compare(heard: list[HeardUnit], lines: list[dict[str, Any]]) -> LyricMatch | None:
    """How well ``lines`` match what was heard, or None when the two cannot be compared
    (nothing heard, no lyrics, or different scripts). See the module docstring."""
    lyrics = lyric_units(lines)
    lyric_keys = [key for key, _ in lyrics]
    heard_keys = [unit.key for unit in heard]
    if not lyric_keys or not heard_keys or not same_script(lyric_keys, heard_keys):
        return None
    pairs = beside_another(shared_pairs(lyric_keys, heard_keys))
    lyrics_heard = len(pairs) / min(len(lyric_keys), MAX_UNITS)
    heard_in_lyrics = len(pairs) / min(len(heard_keys), MAX_UNITS)
    total = lyrics_heard + heard_in_lyrics
    return LyricMatch(
        lyric_words=len(lyric_keys),
        heard_words=len(heard_keys),
        matched_words=len(pairs),
        lyrics_heard=lyrics_heard,
        heard_in_lyrics=heard_in_lyrics,
        score=2 * lyrics_heard * heard_in_lyrics / total if total else 0.0,
        line_spans=_line_spans(pairs, lyrics, heard),
        matched=frozenset(j for _, j in pairs),
        pairs=tuple(pairs),
    )
