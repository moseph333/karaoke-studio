"""Tells lyrics written for another version of a song (a live take, a radio edit, a remix, the
album cut of a single) from what was heard sung in this recording.

lyric_check.compare() lines the lyrics up with the heard words in order. Between two places
where they agree lies one of three things:

- lyric words and heard words both: a passage that was sung but heard differently (a
  mishearing, a buried or screamed verse). That says nothing about the version;
- lyric words, next to nothing heard, and a stem that is quiet there: a passage the lyrics
  hold that this recording does not sing (``unsung``: the verse a radio edit cuts);
- heard words the model was sure of, and next to no lyric words: a passage sung here that
  the lyrics do not hold (``extra``: a live take's talk to the crowd, a remix's new verse).

A passage counts only when it is long (a line of ad-libs is not another version), when its
words are not the song's own words met elsewhere (a chorus written once and sung three times
is a repeat, which repeat_fill and heard_fill add, not another version), and when it is known
where the stem is loud (the sync report's ``vocal_regions``): without that, a stretch the
model skipped cannot be told from a stretch nobody sang, and nothing is said.

Lines the review added (``added``: repeats, words heard where no line was) are not part of
the lyrics as fetched, so they are left out: the question is whether the listing fits.
"""

from dataclasses import dataclass, field
from itertools import pairwise
from typing import Any

from backend.services import lyric_check
from backend.services.lyric_check import HeardUnit

# An unsung passage holds at least this many lyric words...
UNSUNG_MIN_WORDS = 16
# ...an extra one at least this many heard words, of at least this many different words
# (sustained "yeah, yeah, oh" is an ad-lib, whatever its length)
EXTRA_MIN_WORDS = 16
EXTRA_MIN_DISTINCT = 8
# ...that the model was this sure of on average
EXTRA_MIN_PROBABILITY = 0.6
# The other side of a passage holds at most this share of its words
OTHER_SIDE_SHARE = 0.25
# Where an unsung passage would be, the stem is voiced at most this long (a held note
# running past the last heard word, a breath) plus this long per lyric word in it
VOICED_ALLOWANCE_SEC = 2.0
VOICED_SEC_PER_WORD = 0.1
# A passage at least this share of whose words pair up with the other side elsewhere is a
# repeat of the song's own words, not a passage of another version
REPEAT_SHARE = 0.5
# Lyrics and singing this far apart are not two versions of one song but two songs
# (lyric_choice.in_doubt says so); nothing is said about the version then
SAME_SONG_HEARD = 0.35


@dataclass
class VersionCheck:
    lyric_words: int
    unsung_lines: list[int] = field(default_factory=list)  # indices into the song's lines
    unsung_words: int = 0
    extra: list[dict[str, float]] = field(default_factory=list)  # start, end, words
    same_song: bool = True

    @property
    def extra_words(self) -> int:
        return sum(int(passage["words"]) for passage in self.extra)

    @property
    def other_version(self) -> bool:
        return self.same_song and bool(self.unsung_lines or self.extra)

    def summary(self) -> dict[str, Any]:
        """What a sync report's ``lyrics_check`` keeps of it."""
        return {
            "other_version": self.other_version,
            "unsung_lines": list(self.unsung_lines),
            "unsung_words": self.unsung_words,
            "extra_heard": [dict(passage) for passage in self.extra],
            "extra_words": self.extra_words,
        }


def voiced_seconds(start: float, end: float, regions: list[tuple[float, float]]) -> float:
    """How long the stem is loud between ``start`` and ``end``."""
    return sum(max(0.0, min(end, b) - max(start, a)) for a, b in regions)


def _repeats(run: list[str], elsewhere: list[str]) -> bool:
    if not run:
        return False
    shared = lyric_check.beside_another(lyric_check.shared_pairs(run, elsewhere))
    return len(shared) >= REPEAT_SHARE * len(run)


def check(
    heard: list[HeardUnit],
    lines: list[dict[str, Any]],
    regions: list | None,
    duration: float | None = None,
) -> VersionCheck | None:
    """Which of ``lines`` this recording does not sing, and which passages it sings that they
    do not hold (see the module docstring). None when that cannot be said: where the stem is
    loud is not known, or the lyrics and what was heard cannot be compared."""
    if regions is None:
        return None
    spans = [(float(a), float(b)) for a, b in regions]
    # The lyrics as fetched, with the index each line has among all of them
    kept = [
        index
        for index, line in enumerate(lines)
        if isinstance(line, dict) and not line.get("added")
    ]
    fetched = [lines[index] for index in kept]
    match = lyric_check.compare(heard, fetched)
    if match is None:
        return None
    lyrics = lyric_check.lyric_units(fetched)[: lyric_check.MAX_UNITS]
    heard = heard[: lyric_check.MAX_UNITS]
    lyric_keys = [key for key, _ in lyrics]
    heard_keys = [unit.key for unit in heard]
    words_in_line: dict[int, int] = {}
    for _, line in lyrics:
        words_in_line[line] = words_in_line.get(line, 0) + 1
    end_of_song = max(
        [float(duration or 0.0)] + [b for _, b in spans] + [unit.end for unit in heard]
    )

    result = VersionCheck(
        lyric_words=len(lyric_keys), same_song=match.lyrics_heard >= SAME_SONG_HEARD
    )
    bounds = [(-1, -1), *match.pairs, (len(lyric_keys), len(heard_keys))]
    for (i0, j0), (i1, j1) in pairwise(bounds):
        lyric_run, heard_run = range(i0 + 1, i1), range(j0 + 1, j1)
        if len(lyric_run) >= UNSUNG_MIN_WORDS and len(heard_run) <= OTHER_SIDE_SHARE * len(
            lyric_run
        ):
            start = heard[j0].end if j0 >= 0 else 0.0
            end = heard[j1].start if j1 < len(heard) else end_of_song
            quiet = VOICED_ALLOWANCE_SEC + VOICED_SEC_PER_WORD * len(lyric_run)
            run_keys = [lyric_keys[i] for i in lyric_run]
            if voiced_seconds(start, end, spans) <= quiet and not _repeats(run_keys, heard_keys):
                in_run: dict[int, int] = {}
                for i in lyric_run:
                    in_run[lyrics[i][1]] = in_run.get(lyrics[i][1], 0) + 1
                whole = [line for line, n in sorted(in_run.items()) if n == words_in_line[line]]
                if whole:
                    result.unsung_lines.extend(kept[line] for line in whole)
                    result.unsung_words += sum(words_in_line[line] for line in whole)
        if len(heard_run) >= EXTRA_MIN_WORDS and len(lyric_run) <= OTHER_SIDE_SHARE * len(
            heard_run
        ):
            units = [heard[j] for j in heard_run]
            run_keys = [unit.key for unit in units]
            sure = sum(unit.probability for unit in units) / len(units)
            if (
                sure >= EXTRA_MIN_PROBABILITY
                and len(set(run_keys)) >= EXTRA_MIN_DISTINCT
                and not _repeats(run_keys, lyric_keys)
            ):
                result.extra.append(
                    {
                        "start": round(units[0].start, 2),
                        "end": round(units[-1].end, 2),
                        "words": len({unit.word for unit in units}),
                    }
                )
    return result
