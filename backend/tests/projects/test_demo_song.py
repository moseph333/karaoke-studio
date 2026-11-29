"""POST /api/demo-song: a song the studio makes itself in about a second, so there is one to
try before a first real song has been separated. It is written out like any other song, so
every route works on it and deleting it removes its files."""

import errno
import itertools
import json
import math
import shutil
import threading
from collections import namedtuple

import pytest
import soundfile as sf

import backend.main as main_mod
from backend import config, demo_song, project_store
from backend.demo_song import DEMO_ID
from backend.services import demo_tune

WAV = b"RIFF" + (36).to_bytes(4, "little") + b"WAVEfmt " + bytes(64)
DiskUsage = namedtuple("DiskUsage", "total used free")
MB = 1024 * 1024


@pytest.fixture
def fake_mix(monkeypatch):
    """The mixer without FFmpeg: it leaves a file where the mix would be."""
    calls: list[dict] = []

    def mix(*, output_filename, **kwargs):
        calls.append({"output_filename": output_filename, **kwargs})
        out = main_mod.OUTPUT_DIR / output_filename
        out.write_bytes(WAV + bytes(4096))
        return str(out)

    monkeypatch.setattr(main_mod.audio_mixer, "mix_and_shift", mix)
    return calls


def _files() -> list:
    return [
        main_mod.DOWNLOADS_DIR / f"{DEMO_ID}.wav",
        main_mod.DOWNLOADS_DIR / f"{DEMO_ID}.jpg",
        main_mod.STEMS_DIR / DEMO_ID / "vocals.wav",
        main_mod.STEMS_DIR / DEMO_ID / "instrumental.wav",
        main_mod.OUTPUT_DIR / f"{DEMO_ID}_master.wav",
    ]


def _left_behind() -> list[str]:
    """Every file of the demo song still on disk."""
    found = [str(path) for path in _files() if path.exists()]
    for folder in (main_mod.DOWNLOADS_DIR, main_mod.OUTPUT_DIR):
        found += [str(p) for p in folder.iterdir() if p.name.startswith(DEMO_ID)]
    if (main_mod.STEMS_DIR / DEMO_ID).exists():
        found.append(str(main_mod.STEMS_DIR / DEMO_ID))
    return sorted(set(found))


# --- Making it ----------------------------------------------------------------------------


def test_the_demo_song_is_made_ready_with_its_files(client, fake_mix):
    res = client.post("/api/demo-song")

    assert res.status_code == 200, res.text
    assert res.json() == {"project_id": DEMO_ID, "status": "ready", "created": True}
    assert all(path.exists() for path in _files())
    stored = json.loads(main_mod.PROJECTS_STORE_FILE.read_text(encoding="utf-8"))[DEMO_ID]
    assert stored["status"] == "ready"
    assert stored["created_by"] == "Karaoke Studio"
    # The first mix is the backing track alone, made by the mixer like any song's
    assert fake_mix[0]["guide_volume"] == 0.0
    assert fake_mix[0]["semitones"] == 0
    assert stored["master_audio_url"].startswith(f"/static/output/{DEMO_ID}_master.wav")


def test_it_is_a_whole_song_words_chords_cover_and_range(client, fake_mix):
    client.post("/api/demo-song")

    song = client.get(f"/api/project/{DEMO_ID}").json()

    assert song["title"] == "Neon Skyline"
    assert song["duration"] == demo_tune.DURATION
    assert len(song["lines"]) == len(demo_tune.DEMO_LINES)
    for line in song["lines"]:
        assert [word["word"] for word in line["words"]] == line["text"].split()
        assert line["start_time"] <= line["words"][0]["start_time"]
        assert line["words"][-1]["end_time"] <= line["end_time"]
        # Nothing was aligned, so nothing claims an aligner's confidence
        assert "confidence" not in line
    assert {line["singer"] for line in song["lines"]} == {"singer1", "singer2", "both"}
    assert [chord["chord"] for chord in song["chords"][:4]] == ["C", "Am", "F", "G"]
    assert song["thumbnail_url"] == f"/static/downloads/{DEMO_ID}.jpg"
    # No model separated its stems, and the song says so instead of naming one
    assert song["separation"]["preset"] == "custom"
    assert song["separation"]["label"] == "Made as two tracks, not separated"
    assert song["artist"] == "Demo song"
    # Read from its vocals by the analyser, not typed in
    assert song["vocal_range"]["is_voiced"] is True
    assert song["vocal_range"]["estimated_key"]


def test_the_audio_is_real_and_as_long_as_the_song(client, fake_mix):
    client.post("/api/demo-song")

    for path in _files()[:1] + _files()[2:4]:
        info = sf.info(str(path))
        assert info.samplerate == demo_tune.SAMPLE_RATE
        assert info.channels == 2
        assert info.duration == pytest.approx(demo_tune.DURATION, abs=0.01)


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="needs FFmpeg")
def test_the_real_mixer_makes_its_first_mix(client):
    res = client.post("/api/demo-song")

    assert res.status_code == 200, res.text
    master = main_mod.OUTPUT_DIR / f"{DEMO_ID}_master.wav"
    assert sf.info(str(master)).duration == pytest.approx(demo_tune.DURATION, abs=0.1)


def test_the_library_lists_it_and_its_melody_can_be_read(client, fake_mix):
    client.post("/api/demo-song")

    entry = client.get("/api/projects?summary=1").json()[DEMO_ID]
    assert (entry["title"], entry["status"]) == ("Neon Skyline", "ready")

    melody = client.get(f"/api/project/{DEMO_ID}/melody")
    assert melody.status_code == 200, melody.text
    assert melody.json()["detected"] is True


# --- Asking again -------------------------------------------------------------------------


def test_asked_for_again_it_is_the_same_song_as_it_was_left(client, fake_mix):
    client.post("/api/demo-song")
    client.patch(f"/api/project/{DEMO_ID}", json={"title": "My Version"})

    again = client.post("/api/demo-song")

    assert again.json() == {"project_id": DEMO_ID, "status": "ready", "created": False}
    assert main_mod.projects[DEMO_ID]["title"] == "My Version"
    assert len(fake_mix) == 1


def test_deleted_it_leaves_nothing_and_can_be_made_again(client, fake_mix):
    client.post("/api/demo-song")

    assert client.delete(f"/api/project/{DEMO_ID}").status_code == 200
    assert _left_behind() == []
    assert DEMO_ID not in main_mod.projects

    again = client.post("/api/demo-song")
    assert again.json()["created"] is True
    assert all(path.exists() for path in _files())


def test_two_requests_at_once_make_one_song(fake_mix, monkeypatch):
    started = threading.Event()
    release = threading.Event()
    real_write = demo_song._write_files

    def slow_write(main):
        started.set()
        release.wait(timeout=5)
        return real_write(main)

    monkeypatch.setattr(demo_song, "_write_files", slow_write)
    results: list[bool] = []

    def make():
        results.append(demo_song.make_demo_song()[1])

    first = threading.Thread(target=make)
    first.start()
    assert started.wait(timeout=5)
    second = threading.Thread(target=make)
    second.start()
    release.set()
    first.join(timeout=10)
    second.join(timeout=10)

    assert sorted(results) == [False, True]
    assert len(fake_mix) == 1


# --- When it cannot be made ---------------------------------------------------------------


def test_a_full_disk_answers_507_and_leaves_nothing(client, fake_mix, monkeypatch):
    def no_space(_fd):
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(project_store.os, "fsync", no_space)

    res = client.post("/api/demo-song")

    assert res.status_code == 507, res.text
    assert DEMO_ID not in main_mod.projects
    assert _left_behind() == []


def test_too_little_free_space_refuses_before_anything_is_written(client, fake_mix, monkeypatch):
    monkeypatch.setattr(config, "DISK_MIN_FREE_MB", 1024)
    monkeypatch.setattr(
        project_store.shutil,
        "disk_usage",
        lambda _path: DiskUsage(40_000 * MB, 39_900 * MB, 100 * MB),
    )

    res = client.post("/api/demo-song")

    assert res.status_code == 507
    assert fake_mix == []
    assert _left_behind() == []


def test_a_mix_that_fails_leaves_no_song_and_no_files(client, monkeypatch):
    def broken(**_kwargs):
        raise RuntimeError("FFmpeg is not installed")

    monkeypatch.setattr(main_mod.audio_mixer, "mix_and_shift", broken)

    with pytest.raises(RuntimeError):
        client.post("/api/demo-song")

    assert DEMO_ID not in main_mod.projects
    assert _left_behind() == []


# --- The tune -----------------------------------------------------------------------------

C_MAJOR = {0, 2, 4, 5, 7, 9, 11}  # pitch classes, C = 0


def _pitch_class(hz: float) -> int:
    return round(69 + 12 * math.log2(hz / 440.0)) % 12


def test_both_voices_sing_in_the_songs_key():
    for ratio in (1.0, demo_tune.SECOND_VOICE_RATIO):
        sung = {_pitch_class(hz * ratio) for hz in demo_tune.MELODY_HZ}
        assert sung <= C_MAJOR, f"voice at x{ratio} leaves C major: {sorted(sung - C_MAJOR)}"


def test_every_word_has_a_note_inside_the_song():
    lines = demo_tune.build_lines()

    assert lines[-1]["end_time"] < demo_tune.DURATION
    for before, after in itertools.pairwise(lines):
        assert before["end_time"] <= after["start_time"]
    vocals = demo_tune.synth_vocals(lines)
    first = int(lines[0]["start_time"] * demo_tune.SAMPLE_RATE)
    assert not vocals[: first - 1].any()
    assert vocals[first : first + demo_tune.SAMPLE_RATE].any()
