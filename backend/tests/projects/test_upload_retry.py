"""A song from an uploaded file is tried again from the file the server kept.

The failed screen of an upload said "upload it again" for every failure, also when the file
was fine and on the server: a separation that ran out of memory, or a restart, cost the
person who added the song another upload of a file they might no longer have at hand.

The separation, lyric lookup, alignment and mix are stand-ins; the upload is a real WAV."""

import io

import pytest
from fastapi import HTTPException

import backend.main as main_mod
import backend.pipeline as pipeline
import backend.routers.uploads as uploads_router
from backend.main import active_cancellations, projects
from backend.project_store import find_project
from backend.services.lyric_sync import SyncResult
from backend.services.voice_parts import VoiceParts
from backend.tests.helpers.media import generate_sine_wave_wav

PASTED = "Line one of mine\nLine two of mine"


@pytest.fixture
def studio(monkeypatch, tmp_path):
    """Stand-ins for the pipeline's steps after the upload. ``studio.separation_fails``
    fails the song there; ``studio.separated`` lists the audio files that were separated."""
    state = type("State", (), {})()
    state.separation_fails = False
    state.separated = []
    state.wav = generate_sine_wave_wav(tmp_path / "mine.wav", duration=0.25).read_bytes()

    def separate(**kwargs):
        state.separated.append((kwargs["audio_path"], kwargs.get("model_name")))
        if state.separation_fails:
            raise RuntimeError("Demucs failed (exit -9): it ran out of memory")
        return {"vocals_path": kwargs["audio_path"], "instrumental_path": kwargs["audio_path"]}

    monkeypatch.setattr(main_mod.separator, "separate_stems", separate)
    monkeypatch.setattr(
        main_mod.lyrics_service,
        "fetch_lyrics",
        lambda *a, **k: {"source": "lrclib", "synced": True, "lines": [{"text": "la"}]},
    )
    monkeypatch.setattr(
        pipeline,
        "sync_lyrics",
        lambda vocals, lines, **kw: SyncResult(lines=lines, report={}, lyric_timing="line"),
    )
    monkeypatch.setattr(pipeline, "analyze_project_stems", lambda *a, **k: [])
    monkeypatch.setattr(pipeline, "hear_voice_parts", lambda path, lines: VoiceParts(False))
    monkeypatch.setattr(main_mod.audio_mixer, "mix_and_shift", lambda **kw: kw["instrumental_path"])
    started = []
    state.started = started
    yield state
    for pid in started:
        projects.pop(pid, None)
        active_cancellations.pop(pid, None)


def _upload(client, studio, **fields) -> dict:
    """Uploads the WAV; the test client runs the pipeline before it answers."""
    res = client.post(
        "/api/upload-track",
        files={"file": ("My Song.wav", io.BytesIO(studio.wav), "audio/wav")},
        data={"title": "My Song", "artist": "Me", "created_by": "Ana", **fields},
    )
    assert res.status_code == 200, res.text
    pid = res.json()["project_id"]
    studio.started.append(pid)
    return find_project(pid)


def _failed_upload(client, studio, **fields) -> dict:
    studio.separation_fails = True
    failed = _upload(client, studio, **fields)
    assert failed["status"] == "error"
    studio.separation_fails = False
    return failed


def _retry(client, pid, **body):
    return client.post(f"/api/project/{pid}/retry-upload", json=body)


def test_a_failed_upload_is_made_again_from_the_kept_file(client, studio):
    failed = _failed_upload(client, studio, custom_lyrics=PASTED)
    pid = failed["id"]

    res = _retry(client, pid)

    assert res.status_code == 200, res.text
    assert res.json() == {"project_id": pid, "status": "queued"}
    song = find_project(pid)
    assert song["status"] == "ready", song.get("error")
    assert (song["title"], song["artist"], song["created_by"]) == ("My Song", "Me", "Ana")
    assert song["created_at"] == failed["created_at"]
    # The same file both times: nothing was sent again
    assert [path for path, _ in studio.separated] == [studio.separated[0][0]] * 2
    assert studio.separated[0][0].endswith(f"{pid}.wav")
    # The lyrics pasted with the upload are the song's
    assert song["lyric_source"] == "custom"
    assert [line["text"] for line in song["lines"]] == PASTED.split("\n")
    assert "error" not in song and "failed_step" not in song


def test_a_retry_can_ask_for_another_stem_quality(client, studio):
    failed = _failed_upload(client, studio, separation_quality="best")

    res = _retry(client, failed["id"], separation_quality="fast")

    assert res.status_code == 200, res.text
    song = find_project(failed["id"])
    assert song["separation_quality"] == "fast"
    assert studio.separated[-1][1] == "fast"


def test_a_retry_keeps_the_songs_own_quality_when_none_is_asked(client, studio):
    failed = _failed_upload(client, studio, separation_quality="balanced")

    _retry(client, failed["id"])

    assert find_project(failed["id"])["separation_quality"] == "balanced"


def test_a_cancelled_upload_can_be_started_again(client, studio):
    failed = _failed_upload(client, studio)
    find_project(failed["id"])["status"] = "cancelled"

    res = _retry(client, failed["id"])

    assert res.status_code == 200
    assert find_project(failed["id"])["status"] == "ready"


def test_an_upload_whose_file_is_gone_says_to_upload_it_again(client, studio):
    failed = _failed_upload(client, studio)
    (main_mod.DOWNLOADS_DIR / f"{failed['id']}.wav").unlink()

    res = _retry(client, failed["id"])

    assert res.status_code == 409
    assert res.json()["detail"] == uploads_router.UPLOAD_GONE
    assert find_project(failed["id"])["status"] == "error"


def test_an_upload_never_converted_is_made_from_the_file_as_it_was_sent(client, studio):
    failed = _failed_upload(client, studio)
    pid = failed["id"]
    # As a restart leaves a queued upload: the file as sent, no WAV of it yet. FLAC is read
    # by soundfile, so the stand-in for FFmpeg has nothing to do here
    wav = main_mod.DOWNLOADS_DIR / f"{pid}.wav"
    sent = wav.rename(main_mod.DOWNLOADS_DIR / f"{pid}.flac")

    assert uploads_router.kept_upload(pid) == sent


def test_only_a_failed_upload_is_retried(client, studio):
    ready = _upload(client, studio)
    assert ready["status"] == "ready"
    assert _retry(client, ready["id"]).status_code == 409

    projects["dQw4w9WgXcQ"] = {"id": "dQw4w9WgXcQ", "status": "error", "error": "x"}
    studio.started.append("dQw4w9WgXcQ")
    res = _retry(client, "dQw4w9WgXcQ")
    assert res.status_code == 409
    assert "uploaded file" in res.json()["detail"]

    assert _retry(client, "local_nosuch1").status_code == 404
    assert _retry(client, "..%2Fprojects").status_code == 404


def test_a_song_picked_from_an_uploaded_album_is_not_retried_here(client, studio):
    projects["local_album1-t02"] = {
        "id": "local_album1-t02",
        "status": "error",
        "error": "x",
        "album_track": {"album_id": "local_album1", "number": 2},
    }
    studio.started.append("local_album1-t02")

    assert _retry(client, "local_album1-t02").status_code == 409


def test_a_full_disk_refuses_the_retry_and_leaves_the_song_failed(client, studio, monkeypatch):
    failed = _failed_upload(client, studio)

    def full():
        raise HTTPException(status_code=507, detail="This server is out of room.")

    monkeypatch.setattr(uploads_router, "ensure_free_space", full)
    res = _retry(client, failed["id"])

    assert res.status_code == 507
    assert find_project(failed["id"])["status"] == "error"
    assert len(studio.separated) == 1
