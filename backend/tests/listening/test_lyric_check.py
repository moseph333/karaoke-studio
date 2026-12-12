"""Lyrics compared with what was heard sung (backend.services.lyric_check)."""

import itertools

import pytest

from backend.services.lyric_check import (
    beside_another,
    compare,
    heard_units,
    lyric_units,
    same_script,
    shared_pairs,
    text_keys,
    word_key,
)
from backend.services.lyrics import LyricsService
from backend.tests.helpers.heard import REAL, heard_from_lines, heard_phrase, transcript
from backend.tests.helpers.lrclib_listings import (
    LASER_SHARKS_CLEAN,
    METAPHYSICAL,
    METAPHYSICAL_NETEASE,
)

parse = LyricsService.parse_lrc
# What is really sung, as NetEase writes it out, repeats and all
SUNG = [x for x in parse(METAPHYSICAL_NETEASE) if "作" not in x["text"]]
LRCLIB = parse(METAPHYSICAL["syncedLyrics"])
OTHER_SONG = parse(LASER_SHARKS_CLEAN["syncedLyrics"])


def lines(*texts: str) -> list[dict]:
    return [{"id": i, "text": text} for i, text in enumerate(texts)]


def test_words_are_compared_without_case_accents_or_punctuation():
    assert word_key("Don’t,") == word_key("dont") == "dont"
    assert word_key("Café!") == "cafe"
    assert word_key("—") == ""
    assert text_keys("Hello, (hello) — world") == ["hello", "hello", "world"]
    # A CJK character is a word of its own, as in the studio's tokenizer
    assert text_keys("東京の夜、") == ["東", "京", "の", "夜"]


def test_the_real_transcript_becomes_words_with_their_times():
    units = heard_units(REAL)
    assert len(units) == 23
    first = units[0]
    assert (first.key, first.text, first.start, first.end) == ("city", "City", 2.6, 3.28)
    assert first.probability == 0.54 and (first.word, first.segment) == (0, 0)
    assert units[7].key == "tonight" and units[8].segment == 1


def test_only_words_sung_where_the_stem_is_loud_are_kept():
    """The model invents words over music with no voice; the vocal regions decide."""
    assert {u.segment for u in heard_units(REAL, [[2.0, 6.0], [20.0, 23.0]])} == {0, 2}
    assert heard_units(REAL, []) == []
    # A word half a second outside a region still counts
    assert len(heard_units(REAL, [[13.9, 15.3]])) == 7
    assert heard_units(None) == [] and heard_units({"segments": [{"words": [{"word": 1}]}]}) == []


def test_the_longest_shared_sequence_keeps_the_order_of_both():
    pairs = shared_pairs(["a", "b", "c", "d"], ["x", "a", "c", "b", "d"])
    assert len(pairs) == 3
    assert all(i2 > i1 and j2 > j1 for (i1, j1), (i2, j2) in itertools.pairwise(pairs))
    assert shared_pairs([], ["a"]) == [] and shared_pairs(["a"], ["b"]) == []


def test_a_lone_matching_word_does_not_count():
    pairs = [(0, 0), (1, 1), (4, 7), (9, 9), (10, 10), (11, 11)]
    assert beside_another(pairs) == [(0, 0), (1, 1), (9, 9), (10, 10), (11, 11)]


def test_lyrics_that_match_the_recording_score_high():
    heard = heard_units(REAL)
    match = compare(
        heard,
        lines(
            "City lights are shining on the water tonight",
            "We are dancing in the rain forever",
            "City lights are shining on the water tonight",
        ),
    )
    assert (match.lyric_words, match.heard_words, match.matched_words) == (23, 23, 23)
    assert match.score == match.lyrics_heard == match.heard_in_lyrics == 1.0
    assert match.matched == frozenset(range(23))
    assert match.summary() == {"match": 1.0, "lyrics_heard": 1.0, "heard_in_lyrics": 1.0}
    # Each line is found where it was said
    assert (match.line_spans[0].start, match.line_spans[0].end) == (2.6, 5.46)
    assert (match.line_spans[1].start, match.line_spans[1].end) == (13.6, 15.96)
    assert (match.line_spans[2].start, match.line_spans[2].end) == (20.06, 22.98)


def test_a_hook_written_once_but_sung_twice_leaves_heard_words_the_lyrics_do_not_hold():
    heard = heard_units(REAL)
    match = compare(
        heard,
        lines("City lights are shining on the water tonight", "We are dancing in the rain forever"),
    )
    assert match.lyrics_heard == 1.0
    assert match.heard_in_lyrics == pytest.approx(15 / 23)
    assert 0.75 < match.score < 0.85
    unheld = [u.segment for i, u in enumerate(heard) if i not in match.matched]
    assert unheld == [2] * 8  # the second time the first line is said
    assert set(match.line_spans) == {0, 1}


def test_lyrics_of_another_song_score_near_nothing():
    heard = heard_units(heard_from_lines(SUNG, mishear_every=6))
    wrong = compare(heard, OTHER_SONG)
    right = compare(heard, SUNG)
    assert wrong.score < 0.1
    assert right.score > 0.6  # one word in six misheard
    assert wrong.line_spans == {}


def test_the_fuller_listing_of_a_real_song_beats_the_one_that_writes_its_hook_once():
    """Metaphysical: LRCLIB's listing mishears words and lists the hook once per chorus;
    NetEase writes every repeat out."""
    heard = heard_units(heard_from_lines(SUNG, mishear_every=8))
    fuller, shorter = compare(heard, SUNG), compare(heard, LRCLIB)
    assert fuller.score > shorter.score + 0.15
    assert shorter.heard_in_lyrics < fuller.heard_in_lyrics
    assert shorter.score > 0.3  # still the same song


def test_a_line_is_placed_only_where_enough_of_it_was_heard_close_together():
    heard = heard_units(
        transcript(
            heard_phrase("one two three four five", 10.0, 12.0),
            heard_phrase("six seven", 60.0, 61.0),
        )
    )
    # Two of the five words heard, the others not: no place for the line
    assert compare(heard, lines("one two nine nine nine")).line_spans == {}
    # Its words heard 50 seconds apart: no place either
    apart = compare(heard, lines("four five six seven"))
    assert apart.matched_words == 4 and apart.line_spans == {}
    whole = compare(heard, lines("one two three four five"))
    assert whole.line_spans[0].share == 1.0


def test_what_cannot_be_compared_is_none_not_a_mismatch():
    heard = heard_units(REAL)
    assert compare(heard, []) is None
    assert compare([], lines("City lights")) is None
    # Lyrics in another kind of script than the transcript (kana against romaji)
    japanese = lines("東京の夜に", "君を探して")
    assert compare(heard, japanese) is None
    kana = heard_units(transcript(heard_phrase("東京の夜に 君を探して", 1.0, 5.0), language="ja"))
    assert compare(kana, japanese).score == 1.0
    assert compare(kana, lines("Tokyo no yoru ni", "kimi wo sagashite")) is None
    assert same_script(["привет", "мир"], ["hello", "world"])  # both written with spaces


def test_a_lines_own_words_are_used_when_it_has_them():
    timed = [{"text": "stale text", "words": [{"word": "fresh"}, {"word": "words"}]}]
    assert lyric_units(timed) == [("fresh", 0), ("words", 0)]
    assert lyric_units([{"text": "plain text"}, "not a line"]) == [("plain", 0), ("text", 0)]
