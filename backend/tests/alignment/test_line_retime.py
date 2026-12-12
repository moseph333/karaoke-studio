"""Lines the first alignment was unsure of are looked for again, between the sure ones."""

import json

from backend.services.line_retime import is_weak, retime_weak_lines, search_windows
from backend.services.sync_review import review
from backend.tests.helpers.audio_signals import write_test_wav
from backend.tests.helpers.fake_ctc_worker import install_fake_ctc


def line(idx: int, text: str, start: float, end: float, method="ctc", confidence=0.9, **extra):
    words = text.split()
    step = (end - start) / len(words)
    out = {
        "id": idx,
        "text": text,
        "start_time": start,
        "end_time": end,
        "words": [
            {"word": w, "start_time": start + i * step, "end_time": start + (i + 1) * step}
            for i, w in enumerate(words)
        ],
        "align_method": method,
        **extra,
    }
    if confidence is not None:
        out["confidence"] = confidence
    return out


# The second line sits in silence at 9 s; its words are sung from 3.8 s, where the fake
# aligner places the first word of any line searched from 3 s on
SONG = [
    line(0, "first line here", 1.0, 3.0),
    line(1, "second line now", 9.0, 10.0, method="dsp", confidence=0.3),
    line(2, "third line then", 12.0, 14.0),
]
SUNG = [{"start": 1.0, "end": 3.0, "freq": 300}, {"start": 3.8, "end": 6.0, "freq": 300}]


def stem(tmp_path, events=SUNG) -> str:
    return write_test_wav(str(tmp_path / "v.wav"), 16.0, events)


def test_a_weak_line_moves_to_where_it_is_sung_between_its_sure_neighbours(tmp_path, monkeypatch):
    fake = install_fake_ctc(tmp_path, monkeypatch)
    lines, retimed = retime_weak_lines(stem(tmp_path), SONG)
    assert retimed == 1
    moved = lines[1]
    assert moved["start_time"] == 3.8 and moved["end_time"] < 6.0
    assert moved["align_method"] == "ctc" and moved["confidence"] >= 0.6
    assert [w["word"] for w in moved["words"]] == ["second", "line", "now"]
    assert (lines[0], lines[2]) == (SONG[0], SONG[2])
    assert SONG[1]["start_time"] == 9.0  # what came in is left as it was
    asked = json.loads(fake.log.read_text())["lines"]
    assert [(x["index"], x["window_start"], x["window_end"]) for x in asked] == [(1, 3.0, 12.0)]


def test_a_line_is_looked_for_no_further_than_the_reach_from_where_it_is():
    far = [
        line(0, "a", 0.0, 1.0),
        line(1, "b", 40.0, 41.0, confidence=0.2),
        line(2, "c", 90.0, 91.0),
    ]
    assert search_windows(far, [1]) == {1: (32.0, 49.0)}
    # A run of weak lines shares the stretch between the sure lines around it
    run = [
        line(0, "a", 0.0, 1.0),
        line(1, "b", 2.0, 3.0, confidence=0.2),
        line(2, "c", 3.5, 4.5, confidence=0.2),
        line(3, "d", 6.0, 7.0),
    ]
    assert search_windows(run, [1, 2]) == {1: (1.0, 6.0), 2: (1.0, 6.0)}
    # No room between the neighbours: nothing to search
    tight = [line(0, "a", 0.0, 1.0), line(1, "b", 1.0, 1.5, confidence=0.2), line(2, "c", 1.6, 3)]
    assert search_windows(tight, [1]) == {}


def test_an_unsure_or_failed_second_look_changes_nothing(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    monkeypatch.setenv("FAKE_CTC_MODE", "lowscore")
    assert retime_weak_lines(stem(tmp_path), SONG) == (SONG, 0)
    monkeypatch.setenv("FAKE_CTC_MODE", "fail")
    assert retime_weak_lines(stem(tmp_path), SONG) == (SONG, 0)


def test_a_place_with_no_singing_is_not_taken(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    silent_there = [{"start": 1.0, "end": 3.0, "freq": 300}]
    assert retime_weak_lines(stem(tmp_path, silent_there), SONG) == (SONG, 0)


def test_lines_timed_by_hand_from_the_lyrics_or_added_are_never_looked_for(tmp_path, monkeypatch):
    fake = install_fake_ctc(tmp_path, monkeypatch)
    kept = [
        line(0, "by hand", 1.0, 3.0, method="manual", confidence=None),
        line(1, "from the file", 9.0, 10.0, method="lrc", confidence=0.95),
        line(2, "a repeat", 11.0, 12.0, confidence=0.4, added="repeat"),
        line(3, "sure enough", 13.0, 14.0, confidence=0.6),
    ]
    assert [is_weak(entry) for entry in kept] == [False, False, False, False]
    assert retime_weak_lines(stem(tmp_path), kept) == (kept, 0)
    assert fake.calls == []


def test_two_weak_lines_never_take_the_same_place(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    song = [
        SONG[0],
        line(1, "second line now", 9.0, 10.0, method="dsp", confidence=0.3),
        line(2, "another weak one", 10.2, 11.0, method="dsp", confidence=0.3),
        SONG[2],
    ]
    lines, retimed = retime_weak_lines(stem(tmp_path), song)
    assert retimed == 1
    assert lines[1]["start_time"] == 3.8
    assert lines[2] == song[2]


def test_the_review_times_weak_lines_again_and_counts_them_in_the_report(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    report = {
        "engine": "ctc",
        "lines_ctc": 2,
        "lines_dsp": 1,
        "lines_fallback": 0,
        "low_confidence_lines": 1,
        "mean_confidence": 0.7,
        "vocal_regions": [[1.0, 3.0], [3.8, 6.0]],
        "uncovered_vocals": [],
    }
    # Also when the song's own lines are timed again: nothing is added, weak lines still move
    lines, after = review(stem(tmp_path), SONG, report, add_lines=False)
    assert lines[1]["start_time"] == 3.8
    assert after["lines_retimed"] == 1
    assert (after["lines_ctc"], after["lines_dsp"], after["low_confidence_lines"]) == (3, 0, 0)
    assert after["mean_confidence"] > 0.7
    assert "lines_retimed" not in report

    # A report with no weak line asks the aligner nothing
    sure = {**report, "low_confidence_lines": 0}
    assert review(stem(tmp_path), SONG, sure, add_lines=False) == (SONG, sure)
