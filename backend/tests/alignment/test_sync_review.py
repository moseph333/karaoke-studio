"""The review after timing: one step for an intake, a re-sync and a re-separation."""

import pytest

import backend.main as main_mod
from backend import realignment
from backend.services import sync_review
from backend.services.repeat_fill import MAX_ROUNDS
from backend.services.sync_review import review
from backend.tests.helpers.audio_signals import write_test_wav
from backend.tests.helpers.fake_ctc_worker import install_fake_ctc


def line(idx: int, text: str, start: float, end: float, **extra) -> dict:
    words = text.split()
    step = (end - start) / len(words)
    return {
        "id": idx,
        "text": text,
        "start_time": start,
        "end_time": end,
        "words": [
            {"word": w, "start_time": start + i * step, "end_time": start + (i + 1) * step}
            for i, w in enumerate(words)
        ],
        **extra,
    }


HOOKS = [
    line(0, "I get metaphysical", 33.0, 37.0),
    line(1, "It's a good day", 39.9, 43.0),
    line(2, "It's a good day", 89.2, 92.0),
]
REPORT = {
    "engine": "ctc",
    "vocal_regions": [[33.0, 62.5]],
    "uncovered_vocals": [{"start": 44.0, "end": 62.5}],
}


def stem(tmp_path) -> str:
    return write_test_wav(str(tmp_path / "v.wav"), 100.0, [{"start": 33, "end": 63, "freq": 300}])


def test_new_lyrics_get_the_repeats_they_leave_out(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    lines, report = review(stem(tmp_path), HOOKS, REPORT)
    assert sum(1 for entry in lines if entry.get("added") == "repeat") == MAX_ROUNDS
    assert report["lines_added_repeats"] == MAX_ROUNDS
    assert report["uncovered_vocals"] != REPORT["uncovered_vocals"]
    # What came in is left as it was
    assert len(HOOKS) == 3 and "lines_added_repeats" not in REPORT


def test_a_songs_own_lines_timed_again_get_no_new_lines(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    assert review(stem(tmp_path), HOOKS, REPORT, add_lines=False) == (HOOKS, REPORT)


def test_without_the_neural_aligner_nothing_is_changed(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    report = {**REPORT, "engine": "dsp"}
    assert review(stem(tmp_path), HOOKS, report) == (HOOKS, report)


@pytest.mark.parametrize(
    ("body", "adds"),
    [
        ({"custom_lyrics": "[00:02.00]one two three four\n[00:06.00]five six"}, True),
        ({"lines": [line(1, "one two three four", 2.0, 4.0)]}, False),
    ],
)
def test_a_resync_reviews_new_lyrics_fully_and_the_songs_own_lines_for_timing_only(
    client, tmp_path, monkeypatch, body, adds
):
    folder = main_mod.STEMS_DIR / "rv1"
    folder.mkdir(parents=True, exist_ok=True)
    vocals = write_test_wav(str(folder / "vocals.wav"), 12.0, [{"start": 2, "end": 8, "freq": 300}])
    main_mod.projects["rv1"] = {
        "id": "rv1",
        "title": "Song",
        "artist": "Band",
        "status": "ready",
        "duration": 12.0,
        "vocals_path": vocals,
        "lines": [line(1, "one two three four", 2.0, 4.0)],
        "lyric_source": "lrclib",
    }
    seen = []

    def spy(vocals_path, lines, report, **kwargs):
        seen.append(kwargs.get("add_lines", True))
        return [*lines, line(99, "added here", 9.0, 10.0, added="repeat")], {**report, "seen": 1}

    monkeypatch.setattr(realignment, "review", spy)
    res = client.post("/api/project/rv1/realign-lyrics", json={**body, "background": True})
    assert res.status_code == 202
    proj = client.get("/api/project/rv1").json()
    assert proj["sync_job"]["status"] == "done"
    assert seen == [adds]
    # What the review returns is what the song keeps
    assert proj["lines"][-1]["text"] == "added here"
    assert proj["sync_report"]["seen"] == 1


def test_still_uncovered_reads_the_reports_regions():
    report = {"vocal_regions": [[10.0, 30.0]]}
    covered = [line(0, "all of it", 10.0, 30.0)]
    assert sync_review.still_uncovered(report, covered) == []
    assert sync_review.still_uncovered(report, []) == [{"start": 10.0, "end": 30.0}]
