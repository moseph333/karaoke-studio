"""A lyric or chord save carries the revision it was made from, so a stale tab cannot
overwrite newer work without a word."""

from backend.main import projects

LINES = [
    {
        "id": 1,
        "text": "First words",
        "start_time": 1.0,
        "end_time": 3.0,
        "words": [{"word": "First", "start_time": 1.0, "end_time": 2.0}],
    }
]
NEWER = [
    {
        "id": 1,
        "text": "Newer words",
        "start_time": 1.0,
        "end_time": 3.0,
        "words": [{"word": "Newer", "start_time": 1.0, "end_time": 2.0}],
    }
]
CHORDS = [{"id": "c1", "start": 0.0, "end": 2.0, "chord": "C"}]
NEWER_CHORDS = [{"id": "c1", "start": 0.0, "end": 2.0, "chord": "G"}]


def _song(song_id: str = "rev-song") -> str:
    projects[song_id] = {
        "id": song_id,
        "status": "ready",
        "title": "Revision Song",
        "artist": "Studio",
        "duration": 30.0,
        "lines": [dict(LINES[0])],
        "chords": [dict(CHORDS[0])],
        "lyrics_rev": 1,
        "chords_rev": 1,
        "semitones": 0,
        "guide_volume": 0.0,
    }
    return song_id


def test_a_lyric_save_from_the_current_revision_is_kept(client):
    song = _song()
    res = client.post(f"/api/project/{song}/lyrics", json={"lines": NEWER, "rev": 1})
    assert res.status_code == 200
    assert res.json()["lyrics_rev"] == 2
    assert projects[song]["lines"][0]["text"] == "Newer words"
    assert client.get(f"/api/project/{song}").json()["lyrics_rev"] == 2


def test_a_lyric_save_from_a_stale_revision_is_refused(client):
    song = _song()
    first = client.post(f"/api/project/{song}/lyrics", json={"lines": NEWER, "rev": 1})
    assert first.status_code == 200
    stale = client.post(f"/api/project/{song}/lyrics", json={"lines": LINES, "rev": 1})
    assert stale.status_code == 409
    assert "somewhere else" in stale.json()["detail"]
    assert projects[song]["lines"][0]["text"] == "Newer words"
    assert projects[song]["lyrics_rev"] == 2


def test_a_lyric_save_without_a_revision_still_saves(client):
    song = _song()
    res = client.post(f"/api/project/{song}/lyrics", json={"lines": NEWER})
    assert res.status_code == 200
    assert projects[song]["lines"][0]["text"] == "Newer words"


def test_a_chord_save_from_a_stale_revision_is_refused(client):
    song = _song()
    first = client.post(f"/api/project/{song}/chords", json={"chords": NEWER_CHORDS, "rev": 1})
    assert first.status_code == 200
    assert first.json()["chords_rev"] == 2
    stale = client.post(f"/api/project/{song}/chords", json={"chords": CHORDS, "rev": 1})
    assert stale.status_code == 409
    assert projects[song]["chords"][0]["chord"] == "G"
