"""The tool that runs a new song's review over the songs already in the library."""

import json

import pytest

import backend.main as main_mod
from backend.tests.helpers.audio_signals import write_test_wav
from backend.tests.helpers.fake_ctc_worker import install_fake_ctc
from backend.tests.helpers.timed_lines import timed_line as line
from backend.tools import review_library

REPORT = {
    "engine": "ctc",
    "low_confidence_lines": 1,
    "mean_confidence": 0.7,
    "vocal_regions": [[1.0, 3.0], [3.8, 6.0]],
    "uncovered_vocals": [],
}


def song(project_id: str, **changes) -> dict:
    """A ready song whose second line sits in silence; its words are sung from 3.8 s."""
    folder = main_mod.STEMS_DIR / project_id
    folder.mkdir(parents=True, exist_ok=True)
    sung = [{"start": 1.0, "end": 3.0, "freq": 300}, {"start": 3.8, "end": 6.0, "freq": 300}]
    proj = {
        "id": project_id,
        "title": "Song",
        "status": "ready",
        "duration": 16.0,
        "vocals_path": write_test_wav(str(folder / "vocals.wav"), 16.0, sung),
        "lines": [
            line(0, "first line here", 1.0, 3.0),
            line(1, "second line now", 9.0, 10.0, method="dsp", confidence=0.3),
            line(2, "third line then", 12.0, 14.0),
        ],
        "sync_report": dict(REPORT),
        **changes,
    }
    main_mod.projects[project_id] = proj
    return proj


@pytest.fixture
def library(tmp_path, monkeypatch):
    install_fake_ctc(tmp_path, monkeypatch)
    song("weak")
    song("dsp", sync_report={**REPORT, "engine": "dsp"})
    song("busy", sync_job={"id": "j", "status": "running"})
    song("empty", lines=[])
    yield
    for project_id in ("weak", "dsp", "busy", "empty"):
        main_mod.projects.pop(project_id, None)


def test_a_dry_run_says_what_would_change_and_saves_nothing(library, tmp_path, capsys):
    out = tmp_path / "figures.json"
    assert review_library.main(["--json", str(out)]) == 0
    printed = capsys.readouterr().out
    assert "1 reviewed, 1 would change" in printed
    assert "skipped dsp: not timed by the neural aligner" in printed
    assert "skipped empty: no lyrics" in printed
    assert "skipped busy: The lyrics of this song are already being re-aligned" in printed
    figures = json.loads(out.read_text())
    (reviewed,) = figures["reviewed"]
    assert (reviewed["id"], reviewed["retimed"], reviewed["added"]) == ("weak", 1, 0)
    assert (reviewed["before"]["low"], reviewed["after"]["low"]) == (1, 0)
    assert reviewed["after"]["mean"] > reviewed["before"]["mean"]
    assert "lines" not in reviewed
    assert main_mod.projects["weak"]["lines"][1]["start_time"] == 9.0


def test_apply_keeps_the_reviewed_lines_and_report(library, capsys):
    assert review_library.main(["--project", "weak", "--apply"]) == 0
    assert "1 reviewed, 1 changed and saved" in capsys.readouterr().out
    proj = main_mod.projects["weak"]
    assert proj["lines"][1]["start_time"] == 3.8
    assert proj["sync_report"]["lines_retimed"] == 1
    assert proj["sync_report"]["low_confidence_lines"] == 0
    # A second run finds nothing left to do
    assert review_library.main(["--project", "weak", "--apply"]) == 0
    assert "1 reviewed, 0 changed and saved" in capsys.readouterr().out


def test_an_unknown_song_is_refused(library, capsys):
    assert review_library.main(["--project", "nope"]) == 2
    assert "No such song: nope" in capsys.readouterr().err


def test_figures_are_taken_from_the_lines_as_they_are_now():
    lines = [line(0, "kept", 10.0, 20.0), line(1, "edited", 20.0, 30.0, confidence=0.2)]
    report = {"low_confidence_lines": 0, "mean_confidence": 0.9, "vocal_regions": [[10.0, 40.0]]}
    assert review_library.figures(report, lines) == {
        "lines": 2,
        "low": 1,
        "mean": 0.55,
        # Each line counts 0.3 s past its end
        "uncovered_seconds": 9.7,
    }
