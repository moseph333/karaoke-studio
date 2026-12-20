"""A song that fails keeps the step it failed at, so the activity log and the owner's alert
can say where it stopped."""

import backend.main as main_mod
import backend.pipeline as pipeline
from backend.background_jobs import INTERRUPTED_BY_RESTART
from backend.main import projects, settle_all_stale_jobs
from backend.project_store import find_project, save_projects


def _downloaded(monkeypatch, tmp_path):
    monkeypatch.setattr(
        main_mod.downloader,
        "extract_info_and_download",
        lambda url, progress_hook=None: {
            "id": "stepvid",
            "title": "Song",
            "artist": "Singer",
            "duration": 200.0,
            "audio_path": str(tmp_path / "song.wav"),
        },
    )


def _new_song(pid: str, **fields) -> None:
    projects[pid] = {"id": pid, "status": "queued", **fields}
    save_projects()


def test_a_song_whose_download_fails_failed_while_downloading(monkeypatch):
    def refused(url, progress_hook=None):
        raise RuntimeError("ERROR: [youtube] stepvid: Sign in to confirm you’re not a bot")

    monkeypatch.setattr(main_mod.downloader, "extract_info_and_download", refused)
    _new_song("stepdown")

    pipeline.run_pipeline("stepdown", "stepvid")

    song = find_project("stepdown")
    assert (song["status"], song["failed_step"]) == ("error", "downloading")


def test_a_song_whose_separation_fails_failed_while_separating(monkeypatch, tmp_path):
    def broken(**kwargs):
        raise RuntimeError("separation exploded")

    _downloaded(monkeypatch, tmp_path)
    monkeypatch.setattr(main_mod.separator, "separate_stems", broken)
    _new_song("stepsep")

    pipeline.run_pipeline("stepsep", "stepvid")

    song = find_project("stepsep")
    assert (song["status"], song["failed_step"]) == ("error", "separating")


def test_an_uploaded_song_that_fails_keeps_its_step_too(monkeypatch, tmp_path):
    def broken(**kwargs):
        raise RuntimeError("separation exploded")

    monkeypatch.setattr(main_mod.separator, "separate_stems", broken)
    audio = tmp_path / "upload.wav"
    audio.write_bytes(b"RIFF")
    _new_song("local_step")

    pipeline.run_local_pipeline("local_step", str(audio), "Song", "Singer")

    song = find_project("local_step")
    assert song["status"] == "error"
    assert song["failed_step"] in ("processing", "separating")


def test_a_cancelled_song_did_not_fail_anywhere(monkeypatch):
    import threading

    event = threading.Event()
    event.set()
    main_mod.active_cancellations["stepcancel"] = event
    _new_song("stepcancel")

    pipeline.run_pipeline("stepcancel", "stepvid")

    song = find_project("stepcancel")
    assert song["status"] == "cancelled"
    assert "failed_step" not in song


def test_a_song_the_restart_cut_off_keeps_the_step_it_was_in():
    _new_song("stepcut", status="aligning", heartbeat=1)

    settle_all_stale_jobs()

    song = find_project("stepcut")
    assert (song["error"], song["failed_step"]) == (INTERRUPTED_BY_RESTART, "aligning")
