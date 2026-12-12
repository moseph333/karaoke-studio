"""A line whose words were heard somewhere else than where it sits is moved there
(backend.services.line_retime with what was heard), however sure the first pass was of it."""

import json

import pytest

from backend.services import lyric_check, transcript_cache
from backend.services.line_retime import heard_elsewhere, retime_weak_lines
from backend.services.sync_review import review
from backend.tests.helpers.audio_signals import write_test_wav
from backend.tests.helpers.fake_ctc_worker import install_fake_ctc
from backend.tests.helpers.heard import heard_phrase, transcript
from backend.tests.helpers.timed_lines import timed_line as line

# The third line was placed at 20 s, where other words are sung; it is sung at 30 s
SONG = [
    line(0, "City lights are shining on the water", 10.0, 13.0),
    line(1, "We are dancing in the rain forever", 14.0, 17.0),
    line(2, "Hold me now until the morning comes", 20.0, 23.0),
    line(3, "Nobody knows the way back home", 40.0, 43.0),
]
SUNG_AT = (10.0, 14.0, 30.0, 40.0)
OTHER_WORDS = heard_phrase("something else is being sung right here", 20.0, 23.0)


def sung(lines=SONG, at=SUNG_AT, extra=(OTHER_WORDS,)):
    phrases = [
        heard_phrase(entry["text"].lower(), t, t + 3) for entry, t in zip(lines, at, strict=True)
    ]
    return transcript(*sorted([*phrases, *extra], key=lambda phrase: phrase["start"]))


def units(*args, **kwargs):
    return lyric_check.heard_units(sung(*args, **kwargs))


@pytest.fixture
def vocals(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    return write_test_wav(str(tmp_path / "v.wav"), 46.0, [{"start": 10, "end": 45, "freq": 300}])


def test_a_line_the_first_pass_was_sure_of_moves_to_where_its_words_were_heard(vocals, tmp_path):
    lines, retimed = retime_weak_lines(vocals, SONG, heard=units())
    assert retimed == 1
    moved = lines[2]
    # Searched a second either side of where it was heard; the fake aligner answers 0.8 s in
    assert moved["start_time"] == 29.8 and 30.0 < moved["end_time"] < 34.0
    assert moved["align_method"] == "ctc" and moved["confidence"] >= 0.6
    assert [w["word"] for w in moved["words"]] == SONG[2]["text"].split()
    assert [lines[0], lines[1], lines[3]] == [SONG[0], SONG[1], SONG[3]]
    assert SONG[2]["start_time"] == 20.0
    asked = json.loads((tmp_path / "request.json").read_text())["lines"]
    assert [(x["index"], x["window_start"], x["window_end"]) for x in asked] == [(2, 29.0, 34.0)]


def test_without_what_was_heard_a_sure_line_stays(vocals):
    assert retime_weak_lines(vocals, SONG) == (SONG, 0)
    assert retime_weak_lines(vocals, SONG, heard=[]) == (SONG, 0)


def test_a_line_heard_where_it_sits_stays_though_it_is_sung_elsewhere_too(vocals):
    # The hook is written once, at 20 s, and sung there and again at 30 s
    again = heard_phrase(SONG[2]["text"].lower(), 30.0, 33.0)
    heard = units(at=(10.0, 14.0, 20.0, 40.0), extra=[again])
    assert heard_elsewhere(SONG, heard) == {}
    assert retime_weak_lines(vocals, SONG, heard=heard) == (SONG, 0)


@pytest.mark.parametrize(
    "changed",
    [{"align_method": "manual"}, {"align_method": "lrc"}, {"added": "repeat"}, {"text": "Hold me"}],
)
def test_lines_that_are_somebodys_own_added_or_too_short_to_place_are_not_moved(vocals, changed):
    song = [*SONG[:2], {**SONG[2], **changed}, SONG[3]]
    song[2] = {**song[2], "words": line(2, song[2]["text"], 20.0, 23.0)["words"]}
    assert retime_weak_lines(vocals, song, heard=units(lines=song)) == (song, 0)


def test_a_place_where_nothing_was_heard_says_nothing(vocals):
    # The model may have missed what is sung at 20 s: hearing the words again at 30 s is
    # no reason to move the line
    heard = units(extra=())
    assert heard_elsewhere(SONG, heard) == {}
    assert retime_weak_lines(vocals, SONG, heard=heard) == (SONG, 0)


def test_a_line_within_a_moment_of_where_it_was_heard_is_left_alone(vocals):
    assert heard_elsewhere(SONG, units(at=(10.0, 14.0, 21.2, 40.0))) == {}


def test_a_transcript_that_holds_little_of_the_lyrics_moves_nothing(vocals):
    other = [
        heard_phrase("some other words nobody wrote down at all", t, t + 3)
        for t in (2, 6, 46, 50, 54, 58)
    ]
    heard = units(extra=other)
    assert lyric_check.compare(heard, SONG).lyrics_heard >= 0.4  # still trusted: all lines heard
    little = lyric_check.heard_units(transcript(*other, heard_phrase(SONG[2]["text"], 30.0, 33.0)))
    assert heard_elsewhere(SONG, little) == {}
    assert retime_weak_lines(vocals, SONG, heard=little) == (SONG, 0)


def test_a_place_the_aligner_is_unsure_of_is_not_taken(vocals, monkeypatch):
    monkeypatch.setenv("FAKE_CTC_MODE", "lowscore")
    assert retime_weak_lines(vocals, SONG, heard=units()) == (SONG, 0)


def test_a_section_heard_later_moves_line_by_line(vocals):
    song = [
        SONG[0],
        line(1, "We are dancing in the rain forever", 20.0, 23.0),
        line(2, "Hold me now until the morning comes", 24.0, 27.0),
        SONG[3],
    ]
    # Another verse is sung where the two lines were put
    there = [
        OTHER_WORDS,
        heard_phrase("and more of a verse nobody wrote down", 24.0, 27.0),
    ]
    heard = units(song, (10.0, 30.0, 34.0, 40.0), extra=there)
    lines, retimed = retime_weak_lines(vocals, song, heard=heard)
    assert retimed == 2
    assert lines[1]["start_time"] == 29.8 and lines[2]["start_time"] == 33.8
    assert lines[1]["end_time"] <= lines[2]["start_time"]
    assert lines[2]["end_time"] <= lines[3]["start_time"]


def test_a_weak_line_is_searched_where_it_was_heard(vocals, tmp_path):
    song = [*SONG[:2], {**SONG[2], "align_method": "dsp", "confidence": 0.3}, SONG[3]]
    lines, retimed = retime_weak_lines(vocals, song, heard=units(lines=song))
    assert retimed == 1 and lines[2]["start_time"] == 29.8
    asked = json.loads((tmp_path / "request.json").read_text())["lines"]
    assert [(x["window_start"], x["window_end"]) for x in asked] == [(29.0, 34.0)]


def test_the_review_moves_such_a_line_in_a_song_with_no_weak_lines(vocals):
    with open(vocals, "rb") as handle:
        transcript_cache.store(handle.read(), json.dumps(sung()).encode())
    report = {"engine": "ctc", "low_confidence_lines": 0, "vocal_regions": [[10.0, 45.0]]}
    lines, reviewed = review(vocals, SONG, report, add_lines=False)
    assert lines[2]["start_time"] == 29.8
    assert reviewed["lines_retimed"] == 1 and "lines_retimed" not in report
    # Timed without the neural aligner: nothing can be checked, so nothing moves
    assert review(vocals, SONG, {**report, "engine": "dsp"}, add_lines=False)[0] == SONG
