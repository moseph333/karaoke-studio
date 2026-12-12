"""A new song's intake chooses its lyrics by ear before timing them, and its sync report says
how well the lines match what is sung. The download, separation, timing and mix are
stand-ins; the lyric listings are real and the transcript is what a cloud separation left."""

import copy

import pytest

import backend.main as main_mod
import backend.pipeline as pipeline
from backend.main import active_cancellations, projects
from backend.project_store import find_project, save_projects
from backend.services.lyric_sync import SyncResult
from backend.services.lyrics import LyricsService
from backend.tests.helpers.heard import heard_from_lines, keep_heard
from backend.tests.helpers.lrclib_listings import (
    METAPHYSICAL,
    METAPHYSICAL_NETEASE,
    as_lyric_data,
)

HOOK_ONCE = as_lyric_data(METAPHYSICAL)
FULLER = as_lyric_data(METAPHYSICAL_NETEASE, "netease")
SUNG = heard_from_lines(LyricsService.parse_lrc(METAPHYSICAL_NETEASE), mishear_every=7)


@pytest.fixture
def song(monkeypatch, tmp_path):
    """A song whose lookup answers the listing that writes the hook once, while the fuller
    one is among its other listings. Records what was timed and what was asked."""
    state = type("State", (), {})()
    state.vocals = str(tmp_path / "vocals.wav")
    state.timed, state.others_asked = None, []

    def extract(url, progress_hook=None):
        return {
            "id": "heard_vid",
            "title": "Metaphysical",
            "artist": "HBMS",
            "duration": 206.0,
            "audio_path": str(tmp_path / "song.wav"),
        }

    def separate(**kwargs):
        return {"vocals_path": state.vocals, "instrumental_path": str(tmp_path / "missing.wav")}

    def other_listings(title, artist, duration=None):
        state.others_asked.append((title, artist, duration))
        return copy.deepcopy([HOOK_ONCE, FULLER])

    def sync(vocals_path, lines, **kwargs):
        state.timed = lines
        return SyncResult(lines=lines, report={"engine": "dsp"}, lyric_timing="line")

    monkeypatch.setattr(main_mod.downloader, "extract_info_and_download", extract)
    monkeypatch.setattr(main_mod.separator, "separate_stems", separate)
    monkeypatch.setattr(main_mod.lyrics_service, "fetch_lyrics", lambda *a, **k: HOOK_ONCE)
    monkeypatch.setattr(main_mod.lyrics_service, "other_listings", other_listings)
    monkeypatch.setattr(pipeline, "sync_lyrics", sync)
    monkeypatch.setattr(pipeline, "analyze_project_stems", lambda *a, **k: [])
    monkeypatch.setattr(
        main_mod.audio_mixer, "mix_and_shift", lambda **k: str(tmp_path / "master.wav")
    )
    return state


def start(project_id: str) -> None:
    projects[project_id] = {"id": project_id, "status": "queued"}
    save_projects()
    active_cancellations.pop(project_id, None)


def test_a_link_is_timed_with_the_listing_that_matches_what_is_sung(song):
    keep_heard(song.vocals, SUNG)
    start("heard_link")

    pipeline.run_pipeline("heard_link", "heard_vid")

    proj = find_project("heard_link")
    assert proj["status"] == "ready", proj.get("error")
    assert song.timed == FULLER["lines"]
    assert song.others_asked == [("Metaphysical", "HBMS", 206.0)]
    assert proj["lyric_source"] == "netease" and proj["lyric_source_id"] is None
    assert proj["is_synced"] is True
    check = proj["sync_report"]["lyrics_check"]
    assert check["match"] >= 0.7 and check["doubt"] is False and check["tried"] == 2
    assert check["switched_from"]["source"] == "lrclib"
    assert check["switched_from"]["source_id"] == METAPHYSICAL["id"]
    assert check["switched_from"]["match"] < check["match"]
    # The choice itself is not kept on the song, only what the report says of it
    assert "lyrics_choice" not in proj and "lyrics_choice" not in proj["sync_report"]


def test_an_upload_is_timed_with_the_listing_that_matches_what_is_sung(song, monkeypatch):
    keep_heard(song.vocals, SUNG)
    start("heard_upload")
    wav = main_mod.DOWNLOADS_DIR / "heard_upload.wav"
    wav.write_bytes(b"")

    class Info:
        format = "WAV"
        duration = 206.0

    monkeypatch.setattr(main_mod.sf, "info", lambda path: Info())
    try:
        pipeline.run_local_pipeline("heard_upload", str(wav), title="Metaphysical", artist="HBMS")
    finally:
        wav.unlink(missing_ok=True)

    proj = find_project("heard_upload")
    assert proj["status"] == "ready", proj.get("error")
    assert song.timed == FULLER["lines"] and proj["lyric_source"] == "netease"
    assert proj["sync_report"]["lyrics_check"]["switched_from"]["source"] == "lrclib"


def test_pasted_lyrics_are_timed_as_pasted_and_the_report_says_how_they_match(song):
    keep_heard(song.vocals, SUNG)
    start("heard_pasted")

    pipeline.run_pipeline("heard_pasted", "heard_vid", custom_lyrics=METAPHYSICAL["plainLyrics"])

    proj = find_project("heard_pasted")
    assert proj["status"] == "ready", proj.get("error")
    assert proj["lyric_source"] == "custom"
    assert song.timed[0]["text"].startswith("Hyposes scientifical")
    assert song.timed[-1]["text"] == "It's a good day"
    assert song.others_asked == []
    check = proj["sync_report"]["lyrics_check"]
    assert check["tried"] == 1 and "switched_from" not in check


def test_a_song_nobody_listened_to_is_timed_with_what_the_lookup_answered(song):
    with open(song.vocals, "wb") as handle:
        handle.write(b"RIFF-a-local-separation")
    start("heard_nothing")

    pipeline.run_pipeline("heard_nothing", "heard_vid")

    proj = find_project("heard_nothing")
    assert proj["status"] == "ready", proj.get("error")
    assert song.timed == HOOK_ONCE["lines"] and proj["lyric_source"] == "lrclib"
    assert song.others_asked == []
    assert "lyrics_check" not in proj["sync_report"]


NO_LYRICS = {"source": "none", "synced": False, "plain_lyrics": "", "lrc": "", "lines": []}


def test_a_song_no_listing_was_found_for_gets_its_lyrics_as_they_were_heard(song, monkeypatch):
    monkeypatch.setattr(main_mod.lyrics_service, "fetch_lyrics", lambda *a, **k: NO_LYRICS)
    keep_heard(song.vocals, SUNG)
    start("heard_written")

    pipeline.run_pipeline("heard_written", "heard_vid")

    proj = find_project("heard_written")
    assert proj["status"] == "ready", proj.get("error")
    assert proj["lyric_source"] == "heard" and proj["lyric_source_id"] is None
    assert proj["is_synced"] is True
    assert len(song.timed) > 40 and song.timed[0]["text"] == "Metaphysical style"
    assert song.timed[0]["start_time"] == pytest.approx(1.34, abs=0.01)
    assert song.others_asked == []
    assert not any(entry.get("added") for entry in proj["lines"])


def test_without_a_transcript_a_song_with_no_listing_stays_without_lyrics(song, monkeypatch):
    monkeypatch.setattr(main_mod.lyrics_service, "fetch_lyrics", lambda *a, **k: NO_LYRICS)
    with open(song.vocals, "wb") as handle:
        handle.write(b"RIFF-a-local-separation")
    start("heard_none")

    pipeline.run_pipeline("heard_none", "heard_vid")

    proj = find_project("heard_none")
    assert proj["status"] == "ready", proj.get("error")
    assert proj["lyric_source"] == "none" and song.timed == []
