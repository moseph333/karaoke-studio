"""A new song from end to end, with what the cloud GPU heard: the lyrics the lookup found are
timed by the real alignment code (the neural worker is the tests' stand-in), and the review
adds the sung parts they leave out before the song is ready. Only the download, the
separation and the mix are stand-ins."""

import json

import pytest

import backend.main as main_mod
import backend.pipeline as pipeline
from backend.main import active_cancellations, projects
from backend.project_store import find_project, save_projects
from backend.services import transcript_cache
from backend.services.lyrics import LyricsService
from backend.tests.helpers.audio_signals import write_test_wav
from backend.tests.helpers.fake_ctc_worker import install_fake_ctc
from backend.tests.helpers.heard import heard_phrase, transcript

LRC = (
    "[00:10.00]City lights are shining on the water\n"
    "[00:14.00]We are dancing in the rain forever\n"
    "[00:30.00]Hold me now until the morning comes\n"
)
# The singing: the three lines, then the first line again and words the lyrics never held
SUNG = transcript(
    heard_phrase("City lights are shining on the water", 10.0, 13.0),
    heard_phrase("we are dancing in the rain forever", 14.0, 17.0),
    heard_phrase("hold me now until the morning comes", 30.0, 33.0),
    heard_phrase("city lights are shining on the water", 41.0, 44.0),
    heard_phrase("and nobody knows the way back home", 50.0, 53.0),
)
LOUD = [
    {"start": 10.0, "end": 17.5, "freq": 300},
    {"start": 30.0, "end": 33.5, "freq": 300},
    {"start": 40.5, "end": 54.5, "freq": 300},
]


@pytest.fixture
def intake(monkeypatch, tmp_path):
    install_fake_ctc(tmp_path, monkeypatch)
    vocals = write_test_wav(str(tmp_path / "vocals.wav"), 60.0, LOUD)
    lines = LyricsService.parse_lrc(LRC)
    listing = {"source": "lrclib", "source_id": 7, "synced": True, "lrc": LRC, "lines": lines}
    listing["plain_lyrics"] = "\n".join(line["text"] for line in lines)

    def extract(url, progress_hook=None):
        return {
            "id": "self_vid",
            "title": "City Lights",
            "artist": "Band",
            "duration": 60.0,
            "audio_path": str(tmp_path / "song.wav"),
        }

    def separate(**kwargs):
        # As a cloud separation leaves it: the stems, and what was heard kept for the vocals
        with open(vocals, "rb") as handle:
            transcript_cache.store(handle.read(), json.dumps(SUNG).encode())
        return {"vocals_path": vocals, "instrumental_path": str(tmp_path / "missing.wav")}

    monkeypatch.setattr(main_mod.downloader, "extract_info_and_download", extract)
    monkeypatch.setattr(main_mod.separator, "separate_stems", separate)
    monkeypatch.setattr(main_mod.lyrics_service, "fetch_lyrics", lambda *a, **k: listing)
    monkeypatch.setattr(main_mod.lyrics_service, "other_listings", lambda *a, **k: [])
    monkeypatch.setattr(pipeline, "analyze_project_stems", lambda *a, **k: [])
    monkeypatch.setattr(
        main_mod.audio_mixer, "mix_and_shift", lambda **k: str(tmp_path / "master.wav")
    )
    projects["self_song"] = {"id": "self_song", "status": "queued"}
    save_projects()
    active_cancellations.pop("self_song", None)


def test_a_new_song_arrives_with_the_sung_parts_its_lyrics_left_out(intake):
    pipeline.run_pipeline("self_song", "self_vid")

    proj = find_project("self_song")
    assert proj["status"] == "ready", proj.get("error")
    assert proj["lyric_source"] == "lrclib" and proj["lyric_source_id"] == 7
    report = proj["sync_report"]
    assert report["engine"] == "ctc"

    lines = proj["lines"]
    heard = [entry for entry in lines if entry.get("added") == "heard"]
    assert [entry["text"] for entry in heard] == ["And nobody knows the way back home"]
    assert 49.0 < heard[0]["start_time"] < 53.0 and heard[0]["align_method"] == "ctc"
    assert all(w["start_time"] < w["end_time"] for w in heard[0]["words"])
    repeats = [entry for entry in lines if entry.get("added") == "repeat"]
    assert repeats and repeats[0]["text"] == "City lights are shining on the water"
    assert 40.0 < repeats[0]["start_time"] < 44.0
    assert report["lines_added_heard"] == 1
    assert report["lines_added_repeats"] == len(repeats)
    # The three lines of the lyrics are all still there, in time order with the new ones
    assert len([entry for entry in lines if not entry.get("added")]) == 3
    assert lines == sorted(lines, key=lambda entry: entry["start_time"])
    assert len({entry["id"] for entry in lines}) == len(lines)

    check = report["lyrics_check"]
    assert check["doubt"] is False and check["tried"] == 1 and check["language"] == "en"
    assert check["lyrics_heard"] > 0.6
