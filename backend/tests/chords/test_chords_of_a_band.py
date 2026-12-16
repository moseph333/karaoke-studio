"""Chords read from sound that has a bass and drums in it, as every real song has.

The detector's other tests play chords as sine waves around middle C, where the detector
before this one scored 99%; with a bass an octave below, it wrote a major seventh on
plain major chords (a low note leaks into the semitone under it, which is the chord's
major seventh), and a drum hit cut a held chord in two. Measured on twelve recordings with
human chord charts, it named the right root 60% of the time; the detector these tests pin
names it 77% of the time.
"""

import numpy as np
import pytest

from backend.services import demo_tune
from backend.services.chord_detector import ChordDetector

SR = 22050
NOTE = {"C": 261.63, "D": 293.66, "E": 329.63, "F": 349.23, "G": 392.00, "A": 440.00, "B": 493.88}


def tone(hz: float, seconds: float, level: float = 0.2) -> np.ndarray:
    t = np.arange(int(seconds * SR)) / SR
    return (level * np.sin(2 * np.pi * hz * t)).astype(np.float32)


def chord_with_bass(notes: str, seconds: float, bass_level: float = 0.48) -> np.ndarray:
    """A triad around middle C with its root an octave lower, 2.4 times as loud: the level
    the demo tune's own bass has against its chords."""
    names = notes.split()
    sound = sum(tone(NOTE[name], seconds) for name in names)
    return sound + tone(NOTE[names[0]] / 2, seconds, bass_level)


def named(segments) -> list[str]:
    return [s["chord"] for s in segments if s["chord"] != "N"]


@pytest.fixture(scope="module")
def detector() -> ChordDetector:
    return ChordDetector()


def test_a_major_chord_over_its_bass_note_is_not_a_major_seventh(detector):
    audio = chord_with_bass("C E G", 6.0)

    assert named(detector.detect_chords(audio, sr=SR)) == ["C"]


def test_four_chords_over_a_bass_come_back_as_the_four_chords(detector):
    audio = np.concatenate(
        [chord_with_bass(notes, 2.0) for notes in ("C E G", "A C E", "F A C", "G B D")]
    )

    assert named(detector.detect_chords(audio, sr=SR)) == ["C", "Am", "F", "G"]


def test_the_demo_tune_is_read_as_it_was_written(detector):
    """The app's own demo instrumental: C, Am, F, G with a bass. It used to come back as
    Cmaj7, Am, Fmaj7, Gmaj7, so "Detect the chords again" on the demo song made it worse."""
    found = detector.detect_chords(demo_tune.synth_instrumental(), sr=demo_tune.SAMPLE_RATE)

    assert set(named(found)) == {"C", "Am", "F", "G"}
    written = demo_tune.build_chords()
    # Each bar's chord, read at the middle of the bar
    for bar in written[1:-1]:
        middle = (bar["start"] + bar["end"]) / 2
        at = next(s for s in found if s["start"] <= middle < s["end"])
        assert at["chord"] == bar["chord"], f"at {middle:.1f} s"


def test_a_seventh_that_stands_out_is_still_heard_over_a_bass(detector):
    cmaj7 = chord_with_bass("C E G", 4.0) + tone(NOTE["B"], 4.0)
    g7 = chord_with_bass("G B D", 4.0) + tone(NOTE["F"], 4.0, level=0.3)

    assert named(detector.detect_chords(cmaj7, sr=SR)) == ["Cmaj7"]
    assert named(detector.detect_chords(g7, sr=SR)) == ["G7"]


def test_a_faint_seventh_over_a_loud_bass_is_written_plain(detector):
    """The price of not writing sevenths that are not there: a dominant seventh no louder
    than the chord's other notes, under a bass 2.4 times as loud, comes out as the plain
    chord. The sheet shows plain chords by default for the same reason."""
    g7 = chord_with_bass("G B D", 4.0) + tone(NOTE["F"], 4.0)

    assert named(detector.detect_chords(g7, sr=SR)) == ["G"]


def test_a_drum_hit_does_not_cut_a_held_chord(detector):
    """A burst of noise flattens the spectrum for a moment. That says nothing about the
    chord, so the chord carries through it."""
    audio = chord_with_bass("A C E", 8.0)
    rng = np.random.default_rng(7)
    for at in (2.0, 4.0, 6.0):
        start = int(at * SR)
        burst = rng.normal(0.0, 0.5, int(0.08 * SR)).astype(np.float32)
        audio[start : start + len(burst)] += burst

    found = detector.detect_chords(audio, sr=SR)

    assert [s["chord"] for s in found] == ["Am"]


def test_a_chord_shorter_than_half_a_second_is_not_written(detector):
    """A passing quarter-second of another chord inside four seconds of C."""
    audio = np.concatenate(
        [
            chord_with_bass("C E G", 2.0),
            chord_with_bass("F A C", 0.25),
            chord_with_bass("C E G", 2.0),
        ]
    )

    found = detector.detect_chords(audio, sr=SR)

    assert named(found) == ["C"]
    assert all(s["end"] - s["start"] >= 0.5 for s in found)


def test_the_bass_note_names_the_chord_built_on_it(detector):
    """A, C and E with a C underneath are C6, which a player calls C or Am; with an A
    underneath it is A minor. The bass decides, as it does for a band."""
    notes = tone(NOTE["A"], 5.0) + tone(NOTE["C"] * 2, 5.0) + tone(NOTE["E"] * 2, 5.0)
    over_a = notes + tone(NOTE["A"] / 4, 5.0, 0.48)

    assert named(detector.detect_chords(over_a, sr=SR)) == ["Am"]


def test_silence_is_still_no_chord(detector):
    audio = np.concatenate([chord_with_bass("C E G", 3.0), np.zeros(3 * SR, dtype=np.float32)])

    found = detector.detect_chords(audio, sr=SR)

    assert [s["chord"] for s in found] == ["C", "N"]
    assert found[0]["end"] == pytest.approx(3.0, abs=0.25)


def test_a_recording_too_short_for_the_bass_window_is_still_read(detector):
    """Between one analysis window and two (0.19 to 0.37 s) there is no bass reading."""
    audio = chord_with_bass("C E G", 0.3)

    found = detector.detect_chords(audio, sr=SR)

    assert [s["chord"] for s in found] == ["C"]
