"""The key a song is in, on the shared cases the studio runs too
(`frontend/src/tests/chords/songKeyCases.test.ts`)."""

import pytest

from backend.services.song_key import key_from_chords, song_key
from backend.shared_assets import load

CASES = load("song_key_cases")


def segments(chords):
    """[["C", 4], ["Am", 2]] as chord segments laid end to end."""
    out, at = [], 0.0
    for name, seconds in chords:
        out.append({"start": at, "end": at + seconds, "chord": name})
        at += seconds
    return out


@pytest.mark.parametrize("case", CASES["chords"], ids=[c["name"] for c in CASES["chords"]])
def test_the_key_of_a_chord_progression(case):
    read = key_from_chords(segments(case["chords"]))
    if case["key"] is None:
        assert read is None
    else:
        assert read == {"name": case["key"], "sure": case["sure"]}


@pytest.mark.parametrize("case", CASES["songs"], ids=[c["name"] for c in CASES["songs"]])
def test_the_key_of_a_song(case):
    song = dict(case["song"])
    if "chords" in song:
        song["chords"] = segments(song["chords"])
    assert song_key(song) == case["key"]


def test_chords_that_are_not_chord_segments_are_passed_over():
    chords = [
        None,
        "C",
        {"chord": "G"},
        {"start": "soon", "end": 4, "chord": "G"},
        {"start": 4, "end": 2, "chord": "G"},
        {"start": 0, "end": 4, "chord": 7},
        {"start": 0, "end": 4, "chord": "D"},
    ]
    assert key_from_chords(chords) == {"name": "D Major", "sure": False}
    assert key_from_chords("C Am F G") is None
    assert key_from_chords(None) is None
