"""How a chord is written for a key, on the shared cases the studio runs too
(`frontend/src/tests/chords/chordSpellingCases.test.ts`)."""

import pytest

from backend.services.ass_frame import chord_events
from backend.services.chord_detector import (
    read_key,
    respell_chord,
    shown_key,
    spell_key,
    transpose_chord,
    write_chord,
)
from backend.shared_assets import load

CASES = load("chord_spelling_cases")


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_a_chord_is_written_as_the_shared_cases_say(case):
    key = shown_key(case["key"], case["semitones"])
    assert key == case["shown_key"]
    written = [write_chord(chord, case["semitones"], key) for chord in case["chords"]]
    assert written == case["written"]


UNMOVED = [case for case in CASES if case["semitones"] == 0]


@pytest.mark.parametrize("case", UNMOVED, ids=[case["name"] for case in UNMOVED])
def test_the_video_writes_an_unmoved_songs_chords_as_the_shared_cases_say(case):
    chords = [
        {"start": float(i), "end": float(i + 1), "chord": chord}
        for i, chord in enumerate(case["chords"])
    ]
    events = chord_events(chords, case["semitones"], case["key"])
    drawn = [event.rsplit("}", 1)[-1] for event in events]
    assert drawn == [name for name in case["written"] if name not in ("N", "N.C.")]


def test_a_key_is_read_whatever_way_it_is_written():
    assert read_key("A# Major") == (10, False)
    assert read_key("Bb") == (10, False)
    assert read_key("f# minor") == (6, True)
    assert read_key("Am") == (9, True)
    assert read_key("E♭ major") == (3, False)
    for nothing in ("Unknown", "", None, "loud", "H Major", "C Lydian", 7):
        assert read_key(nothing) is None


def test_a_stored_key_is_written_with_flats_where_the_key_has_flats():
    assert spell_key("A# Major") == "Bb Major"
    assert spell_key("G# Major") == "Ab Major"
    assert spell_key("D# Minor") == "Eb Minor"
    assert spell_key("G# Minor") == "G# Minor"
    assert spell_key("F# Major") == "Gb Major"
    assert spell_key("C# Minor") == "C# Minor"
    assert spell_key("Unknown") is None


def test_respelling_never_changes_which_notes_a_chord_has():
    for key in ("Bb Major", "E Major", "C Major", "A Minor", "Eb Minor"):
        for chord in ("A#", "Bb", "C#m7", "Dbmaj7", "F#/A#", "Gb/Bb", "G", "D#7"):
            again = respell_chord(chord, key)
            # Moving both by the same amount with no key gives names that only depend on
            # the notes when the accidentals agree, so compare pitch classes through a key
            assert transpose_chord(again, 1, "C# Major") == transpose_chord(chord, 1, "C# Major")
