"""Sung parts the lyrics leave out, added from what was heard (backend.services.heard_fill):
the song's own lines sung again come back with the lyrics' spelling, other words become
lines as they were heard, and the neural aligner has to find every new line in the vocals."""

import pytest

from backend.services import heard_fill, lyric_check
from backend.services.heard_fill import fill_heard
from backend.services.sync_review import review
from backend.tests.helpers.audio_signals import write_test_wav
from backend.tests.helpers.fake_ctc_worker import install_fake_ctc
from backend.tests.helpers.heard import heard_phrase, transcript
from backend.tests.helpers.timed_lines import timed_line as line

LINES = [
    line(0, "City lights are shining on the water", 10.0, 13.0),
    line(1, "We are dancing in the rain forever", 14.0, 17.0),
    line(2, "Hold me now until the morning comes", 30.0, 33.0),
]
# The lyrics as sung where they are written
VERSES = [
    heard_phrase("City lights are shining on the water", 10.0, 13.0),
    heard_phrase("we are dancing in the rain forever", 14.0, 17.0),
    heard_phrase("hold me now until the morning comes", 30.0, 33.0),
]
UNCOVERED = [{"start": 40.0, "end": 60.0}]
REPORT = {"engine": "ctc", "vocal_regions": [[10.0, 17.5], [30.0, 33.5], [40.0, 60.0]]}


def heard(*phrases):
    return lyric_check.heard_units(transcript(*VERSES, *phrases))


@pytest.fixture
def vocals(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    return write_test_wav(str(tmp_path / "v.wav"), 62.0, [{"start": 10, "end": 60, "freq": 300}])


def added(lines):
    return [entry for entry in lines if entry.get("added")]


def test_the_songs_own_lines_sung_again_come_back_as_the_lyrics_write_them(vocals):
    sung = heard(
        heard_phrase("city lights are shining on the water,", 41.0, 44.0),
        # One word misheard as two: still most of the line, in order
        heard_phrase("we are dancing in the rain for ever", 45.0, 48.0),
    )
    lines, repeats, written = fill_heard(vocals, LINES, UNCOVERED, sung)
    assert (repeats, written) == (2, 0)
    first, second = added(lines)
    assert first["text"] == LINES[0]["text"] and second["text"] == LINES[1]["text"]
    assert first["added"] == second["added"] == "repeat"
    assert [w["word"] for w in second["words"]] == [
        "We",
        "are",
        "dancing",
        "in",
        "the",
        "rain",
        "forever",
    ]
    # Timed by the aligner, around where the words were heard
    assert first["align_method"] == "ctc" and first["confidence"] == 0.85
    assert 40.5 <= first["start_time"] < 44.0 and first["end_time"] > first["start_time"]
    assert first["end_time"] < second["start_time"]
    assert [entry["id"] for entry in added(lines)] == [3, 4]
    assert lines == sorted(lines, key=lambda entry: entry["start_time"])
    assert len(LINES) == 3  # what came in is left as it was


def test_words_the_lyrics_never_held_become_lines_as_they_were_heard(vocals):
    sung = heard(heard_phrase("and nobody knows the way back home.", 50.0, 53.0))
    lines, repeats, written = fill_heard(vocals, LINES, UNCOVERED, sung)
    assert (repeats, written) == (0, 1)
    (new,) = added(lines)
    assert new["added"] == "heard"
    assert new["text"] == "And nobody knows the way back home"
    assert [w["word"] for w in new["words"]] == new["text"].split()
    assert new["align_method"] == "ctc" and new["id"] == 3
    assert 49.5 <= new["start_time"] < 53.0
    assert all(w["start_time"] < w["end_time"] for w in new["words"])


def test_a_question_keeps_its_mark_and_a_line_gets_its_capital(vocals):
    sung = heard(heard_phrase("- where did you go tonight?", 50.0, 53.0))
    (new,) = added(fill_heard(vocals, LINES, UNCOVERED, sung)[0])
    assert new["text"] == "Where did you go tonight?"


def test_words_the_model_was_unsure_of_or_too_few_to_be_a_line_are_left_out(vocals):
    sung = heard(
        heard_phrase("and nobody knows the way back home", 42.0, 45.0, probability=0.4),
        heard_phrase("oh yeah", 50.0, 51.0),
    )
    assert fill_heard(vocals, LINES, UNCOVERED, sung) == (LINES, 0, 0)


def test_a_long_run_of_heard_words_becomes_lines_one_can_sing(vocals):
    words = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen"
    lines, _, written = fill_heard(vocals, LINES, UNCOVERED, heard(heard_phrase(words, 41.0, 55.0)))
    assert written == 2
    assert [entry["text"] for entry in added(lines)] == [
        "One two three four five six seven",
        "Eight nine ten eleven twelve thirteen fourteen",
    ]


def test_a_pause_starts_a_new_line():
    said = [
        *heard_phrase("one two three four", 41.0, 43.0)["words"],
        *heard_phrase("five six seven", 45.0, 47.0)["words"],
    ]
    phrase = {"start": 41.0, "end": 47.0, "text": "", "words": said}
    words = heard_fill.heard_words(lyric_check.heard_units(transcript(phrase)))
    assert [[w.text for w in run] for run in heard_fill._phrases(words)] == [
        ["one", "two", "three", "four"],
        ["five", "six", "seven"],
    ]


def test_only_what_was_heard_where_no_line_is_gets_added(vocals):
    sung = heard(
        heard_phrase("something sung between the written lines here", 20.0, 23.0),
        heard_phrase("and nobody knows the way back home", 50.0, 53.0),
    )
    lines, _, written = fill_heard(vocals, LINES, UNCOVERED, sung)
    assert written == 1 and added(lines)[0]["start_time"] > 40.0


@pytest.mark.parametrize("mode", ["lowscore", "fail"])
def test_a_line_the_aligner_does_not_find_in_the_vocals_is_not_added(vocals, monkeypatch, mode):
    monkeypatch.setenv("FAKE_CTC_MODE", mode)
    sung = heard(heard_phrase("and nobody knows the way back home", 50.0, 53.0))
    assert fill_heard(vocals, LINES, UNCOVERED, sung) == (LINES, 0, 0)


def test_a_transcript_that_does_not_hold_the_lyrics_is_not_trusted_where_they_are_silent(vocals):
    other = lyric_check.heard_units(
        transcript(
            heard_phrase("completely different words were heard all along", 10.0, 13.0),
            heard_phrase("nothing like the lyrics of this song at all", 14.0, 17.0),
            heard_phrase("and nobody knows the way back home", 50.0, 53.0),
        )
    )
    assert fill_heard(vocals, LINES, UNCOVERED, other) == (LINES, 0, 0)
    assert fill_heard(vocals, LINES, UNCOVERED, []) == (LINES, 0, 0)
    assert fill_heard(vocals, LINES, [], heard()) == (LINES, 0, 0)


def test_a_line_that_would_run_into_the_one_before_it_is_left_out(vocals):
    # Heard a moment apart: the aligner places both from nearly the same spot
    sung = heard(
        heard_phrase("and nobody knows the way back home", 50.0, 50.4),
        heard_phrase("where the river meets the open sea", 50.5, 50.9),
    )
    lines, _, written = fill_heard(vocals, LINES, UNCOVERED, sung)
    assert written == 1 and added(lines)[0]["text"].startswith("And nobody")


def test_the_review_adds_heard_lines_to_new_lyrics_and_says_so(vocals):
    import json

    from backend.services import transcript_cache

    sung = transcript(
        *VERSES,
        heard_phrase("city lights are shining on the water", 41.0, 44.0),
        heard_phrase("and nobody knows the way back home", 50.0, 53.0),
    )
    with open(vocals, "rb") as handle:
        transcript_cache.store(handle.read(), json.dumps(sung).encode())
    report = {**REPORT, "uncovered_vocals": UNCOVERED}

    lines, reviewed = review(vocals, LINES, report)
    kinds = [entry["added"] for entry in added(lines)]
    assert kinds[0] == "repeat" and kinds.count("heard") == 1
    assert reviewed["lines_added_heard"] == 1
    # The line heard again now repeats in the song, so the repeat fill may place it once
    # more in what is left of the stretch: both ways of adding count in one figure
    assert reviewed["lines_added_repeats"] == kinds.count("repeat") >= 1
    assert reviewed["uncovered_vocals"] != UNCOVERED
    assert reviewed["lyrics_check"]["match"] > 0.7
    assert "lines_added_heard" not in report

    # The song's own lines timed again get nothing new, and neither does a song timed
    # without the neural aligner
    kept, same = review(vocals, LINES, report, add_lines=False)
    assert kept == LINES and "lines_added_heard" not in same
    kept, same = review(vocals, LINES, {**report, "engine": "dsp"})
    assert kept == LINES and "lines_added_heard" not in same
