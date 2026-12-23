"""A song started again keeps its name.

"Try again" replaced the failed song with an empty one, so its name was gone from the waiting
screen until the download ended. And when that download reused the audio already on disk
while YouTube would not say what the video is, the song came back as "Track <id>" by
"Unknown Artist", which also finds no lyrics.

The download, separation, lyric lookup, alignment and mix are stand-ins."""

from unittest.mock import MagicMock, patch

import pytest

import backend.main as main_mod
import backend.pipeline as pipeline
from backend.main import active_cancellations, projects
from backend.project_store import find_project
from backend.services.downloader import DETAILS_MISSING, TrackDownloader
from backend.services.lyric_sync import SyncResult
from backend.services.voice_parts import VoiceParts
from backend.tests.helpers.media import generate_sine_wave_wav

VIDEO_ID = "KeepsName01"
URL = f"https://www.youtube.com/watch?v={VIDEO_ID}"


@pytest.fixture
def studio(monkeypatch):
    """Stand-ins for the pipeline's steps. ``studio.separation_fails`` fails the song after
    its download; ``studio.details_unread`` makes the download answer as one that reused its
    audio and could not read the song's details; ``studio.lyrics_asked`` lists the lookups."""
    state = type("State", (), {})()
    state.separation_fails = False
    state.details_unread = False
    state.lyrics_asked = []

    def extract(url, progress_hook=None, **kwargs):
        wav = generate_sine_wave_wav(main_mod.DOWNLOADS_DIR / f"{VIDEO_ID}.wav", duration=0.25)
        found = {"id": VIDEO_ID, "audio_path": str(wav), "url": URL}
        if state.details_unread:
            return {
                **found,
                "title": f"Track {VIDEO_ID}",
                "raw_title": f"Track {VIDEO_ID}",
                "artist": "Unknown Artist",
                "duration": 0,
                DETAILS_MISSING: True,
            }
        return {
            **found,
            "title": "The Song",
            "raw_title": "The Band - The Song (Official Video)",
            "artist": "The Band",
            "duration": 215,
        }

    def separate(**kwargs):
        if state.separation_fails:
            raise RuntimeError("The separation failed")
        return {"vocals_path": kwargs["audio_path"], "instrumental_path": kwargs["audio_path"]}

    def fetch_lyrics(title, artist, duration=None):
        state.lyrics_asked.append((title, artist, duration))
        return {"source": "lrclib", "synced": True, "lines": [{"text": "la", "start": 1, "end": 2}]}

    monkeypatch.setattr(main_mod.downloader, "extract_info_and_download", extract)
    monkeypatch.setattr(main_mod.separator, "separate_stems", separate)
    monkeypatch.setattr(main_mod.lyrics_service, "fetch_lyrics", fetch_lyrics)
    monkeypatch.setattr(
        pipeline,
        "sync_lyrics",
        lambda vocals, lines, **kw: SyncResult(lines=lines, report={}, lyric_timing="line"),
    )
    monkeypatch.setattr(pipeline, "analyze_project_stems", lambda *a, **k: [])
    monkeypatch.setattr(pipeline, "hear_voice_parts", lambda path, lines: VoiceParts(False))
    monkeypatch.setattr(main_mod.audio_mixer, "mix_and_shift", lambda **kw: kw["instrumental_path"])
    yield state
    projects.pop(VIDEO_ID, None)
    active_cancellations.pop(VIDEO_ID, None)


def _start(client, **fields) -> dict:
    """Starts the song and returns it as the pipeline left it (the test client runs the
    pipeline before it answers)."""
    active_cancellations.pop(VIDEO_ID, None)
    res = client.post("/api/process", json={"url_or_id": URL, **fields})
    assert res.status_code == 200, res.text
    return find_project(res.json()["project_id"])


def _failed_song(client, studio) -> dict:
    studio.separation_fails = True
    failed = _start(client)
    assert failed["status"] == "error"
    assert failed["title"] == "The Song"
    studio.separation_fails = False
    return failed


def test_a_song_started_again_is_named_while_it_waits(client, studio, monkeypatch):
    _failed_song(client, studio)
    # The pipeline does not run: the song is read as the request left it, queued
    monkeypatch.setattr(main_mod, "run_pipeline", lambda *args: None)

    queued = _start(client, retry=True)

    assert queued["status"] == "queued"
    assert (queued["title"], queued["artist"]) == ("The Song", "The Band")
    assert queued["raw_title"] == "The Band - The Song (Official Video)"
    # Nothing of the failure comes along with the name
    assert "error" not in queued and "failed_step" not in queued


def test_a_retry_that_cannot_read_the_details_keeps_the_ones_it_had(client, studio):
    _failed_song(client, studio)
    studio.details_unread = True
    studio.lyrics_asked.clear()

    song = _start(client, retry=True)

    assert song["status"] == "ready", song.get("error")
    assert (song["title"], song["artist"], song["duration"]) == ("The Song", "The Band", 215)
    assert song["raw_title"] == "The Band - The Song (Official Video)"
    # The lyrics are looked up by the song's name, not by "Track <id>"
    assert studio.lyrics_asked == [("The Song", "The Band", 215)]
    assert DETAILS_MISSING not in song


def test_a_song_never_named_takes_the_placeholder(client, studio):
    studio.details_unread = True

    song = _start(client)

    assert song["status"] == "ready", song.get("error")
    assert song["title"] == f"Track {VIDEO_ID}"
    assert DETAILS_MISSING not in song


def test_a_picked_name_stands_when_the_details_cannot_be_read(client, studio):
    studio.details_unread = True

    song = _start(client, title="Picked Title", artist="Picked Artist")

    assert (song["title"], song["artist"]) == ("Picked Title", "Picked Artist")
    assert studio.lyrics_asked[0][:2] == ("Picked Title", "Picked Artist")


def test_the_downloader_says_when_reused_audio_could_not_be_named(tmp_path):
    (tmp_path / f"{VIDEO_ID}.wav").write_bytes(b"RIFF" + b"\x00" * 100)

    with patch("yt_dlp.YoutubeDL") as ydl_cls:
        ydl = MagicMock()
        ydl.extract_info.side_effect = RuntimeError("Sign in to confirm you’re not a bot")
        ydl_cls.return_value.__enter__.return_value = ydl
        unread = TrackDownloader(output_dir=tmp_path).extract_info_and_download(VIDEO_ID)

    assert unread[DETAILS_MISSING] is True
    assert unread["title"] == f"Track {VIDEO_ID}"

    with patch("yt_dlp.YoutubeDL") as ydl_cls:
        ydl = MagicMock()
        ydl.extract_info.return_value = {
            "id": VIDEO_ID,
            "title": "The Band - The Song",
            "uploader": "The Band",
            "duration": 215,
        }
        ydl_cls.return_value.__enter__.return_value = ydl
        read = TrackDownloader(output_dir=tmp_path).extract_info_and_download(VIDEO_ID)

    assert DETAILS_MISSING not in read
    assert read["artist"] == "The Band"
