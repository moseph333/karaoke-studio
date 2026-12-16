/**
 * How a chord is written for a key, on the shared cases the backend runs too
 * (backend/tests/chords/test_chord_spelling_cases.py).
 */
import { describe, expect, it } from 'vitest';
import cases from '@shared/chord_spelling_cases.json';
import { readKey, shownKey, spellKey, writeChord } from '../../utils/chords';

describe('a chord written for a key', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const key = shownKey(c.key, c.semitones);
    expect(key).toBe(c.shown_key);
    expect(c.chords.map((chord) => writeChord(chord, c.semitones, key))).toEqual(c.written);
  });

  it('reads a key whatever way it is written', () => {
    expect(readKey('A# Major')).toEqual({ pitchClass: 10, minor: false });
    expect(readKey('Bb')).toEqual({ pitchClass: 10, minor: false });
    expect(readKey('f# minor')).toEqual({ pitchClass: 6, minor: true });
    expect(readKey('Am')).toEqual({ pitchClass: 9, minor: true });
    expect(readKey('E♭ major')).toEqual({ pitchClass: 3, minor: false });
    for (const nothing of ['Unknown', '', null, undefined, 'loud', 'H Major', 'C Lydian', 7]) {
      expect(readKey(nothing)).toBeNull();
    }
  });

  it('writes a stored key with flats where the key has flats', () => {
    expect(spellKey('A# Major')).toBe('Bb Major');
    expect(spellKey('G# Major')).toBe('Ab Major');
    expect(spellKey('D# Minor')).toBe('Eb Minor');
    expect(spellKey('G# Minor')).toBe('G# Minor');
    expect(spellKey('F# Major')).toBe('Gb Major');
    expect(spellKey('C# Minor')).toBe('C# Minor');
    expect(spellKey('Unknown')).toBeNull();
  });
});
