/**
 * The key a song is in, on the shared cases the backend runs too
 * (backend/tests/chords/test_song_key_cases.py).
 */
import { describe, expect, it } from 'vitest';
import cases from '@shared/song_key_cases.json';
import { keyFromChords, songKey, type SongWithKey } from '../../utils/songKey';

/** [["C", 4], ["Am", 2]] as chord segments laid end to end. */
function segments(chords: readonly (readonly (string | number)[])[]) {
  let at = 0;
  return chords.map(([name, seconds]) => {
    const segment = { start: at, end: at + Number(seconds), chord: String(name) };
    at += Number(seconds);
    return segment;
  });
}

describe('the key of a chord progression', () => {
  it.each(cases.chords.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const read = keyFromChords(segments(c.chords));
    if (c.key === null) expect(read).toBeNull();
    else expect(read).toEqual({ name: c.key, sure: c.sure });
  });

  it('passes over what is not a chord segment', () => {
    const chords = [
      null,
      'C',
      { chord: 'G' },
      { start: 'soon', end: 4, chord: 'G' },
      { start: 4, end: 2, chord: 'G' },
      { start: 0, end: 4, chord: 7 },
      { start: 0, end: 4, chord: 'D' },
    ];
    expect(keyFromChords(chords as never)).toEqual({ name: 'D Major', sure: false });
    expect(keyFromChords('C Am F G' as never)).toBeNull();
    expect(keyFromChords(null)).toBeNull();
  });
});

describe('the key of a song', () => {
  it.each(cases.songs.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const { chords, ...rest } = c.song as { chords?: (string | number)[][] };
    const song: SongWithKey = chords ? { ...rest, chords: segments(chords) } : rest;
    expect(songKey(song)).toEqual(c.key);
  });
});
