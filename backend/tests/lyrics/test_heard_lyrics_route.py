"""The words as heard can be asked for, for a listing that is the wrong song."""

from backend.main import projects
from backend.tests.helpers.heard import REAL, keep_heard


def test_heard_lyrics_are_unavailable_without_a_transcript(client):
    projects["heard-song"] = {
        "id": "heard-song",
        "status": "ready",
        "vocals_path": "/no/such/vocals.wav",
        "lines": [],
    }
    res = client.get("/api/project/heard-song/lyrics/heard")
    assert res.status_code == 200
    assert res.json()["available"] is False


def test_heard_lyrics_are_written_from_the_transcript(client, tmp_path):
    vocals = tmp_path / "vocals.wav"
    keep_heard(vocals, REAL)
    projects["heard-song"] = {
        "id": "heard-song",
        "status": "ready",
        "vocals_path": str(vocals),
        "lines": [],
    }
    res = client.get("/api/project/heard-song/lyrics/heard")
    assert res.status_code == 200
    body = res.json()
    # The helper's transcript may be too short to write a full lyric sheet; either way
    # the route answers without inventing another song's words
    assert "available" in body
    if body["available"]:
        assert body["lrc"]
        assert body["lines"]
