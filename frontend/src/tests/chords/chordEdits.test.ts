/**
 * Fixing chords by hand: every edit gives a list the server accepts (in order, none
 * overlapping), and none leaves a hole in the song.
 */
import { describe, expect, it } from 'vitest';
import {
  addChord,
  canMoveChord,
  chordNames,
  chordsAreInOrder,
  countNamed,
  moveChord,
  removeChords,
  renameChords,
  renameEvery,
} from '../../utils/chordEdits';
import type { ChordSegment } from '../../types';

const song = (): ChordSegment[] => [
  { id: 'chord-0', start: 0, end: 4, chord: 'C' },
  { id: 'chord-1', start: 4, end: 8, chord: 'Fmaj7' },
  { id: 'chord-2', start: 8, end: 12, chord: 'G' },
  { id: 'chord-3', start: 12, end: 16, chord: 'Fmaj7' },
];
const shape = (chords: ChordSegment[]) => chords.map((c) => `${c.chord}@${c.start}-${c.end}`);

describe('renaming', () => {
  it('renames the chords pressed and leaves the rest', () => {
    const out = renameChords(song(), [1], 'F');
    expect(shape(out)).toEqual(['C@0-4', 'F@4-8', 'G@8-12', 'Fmaj7@12-16']);
  });

  it('renames every chord of one name', () => {
    const before = song();
    expect(countNamed(before, 'Fmaj7')).toBe(2);
    const out = renameEvery(before, 'Fmaj7', 'F');
    expect(shape(out)).toEqual(['C@0-4', 'F@4-8', 'G@8-12', 'F@12-16']);
    // Nothing is changed in place
    expect(before[1].chord).toBe('Fmaj7');
  });

  it('ignores an empty name', () => {
    expect(shape(renameChords(song(), [0], '  '))).toEqual(shape(song()));
    expect(shape(renameEvery(song(), 'C', ''))).toEqual(shape(song()));
  });
});

describe('removing', () => {
  it('lets the chord before sound on through a removed chord', () => {
    const out = removeChords(song(), [1]);
    expect(shape(out)).toEqual(['C@0-8', 'G@8-12', 'Fmaj7@12-16']);
    expect(chordsAreInOrder(out)).toBe(true);
  });

  it('removes several at once', () => {
    expect(shape(removeChords(song(), [1, 2, 3]))).toEqual(['C@0-16']);
  });

  it('makes a first chord with nothing before it "no chord"', () => {
    const out = removeChords(song(), [0]);
    expect(shape(out)).toEqual(['N@0-4', 'Fmaj7@4-8', 'G@8-12', 'Fmaj7@12-16']);
  });
});

describe('adding', () => {
  it('splits the chord sounding at that moment', () => {
    const out = addChord(song(), 6, 'Am');
    expect(shape(out)).toEqual(['C@0-4', 'Fmaj7@4-6', 'Am@6-8', 'G@8-12', 'Fmaj7@12-16']);
    expect(chordsAreInOrder(out)).toBe(true);
  });

  it('renames a chord when added where it starts', () => {
    expect(shape(addChord(song(), 4.02, 'Dm'))).toEqual([
      'C@0-4',
      'Dm@4-8',
      'G@8-12',
      'Fmaj7@12-16',
    ]);
  });

  it('fills a stretch no chord covers up to the next chord', () => {
    const gappy: ChordSegment[] = [
      { start: 0, end: 2, chord: 'C' },
      { start: 6, end: 8, chord: 'G' },
    ];
    expect(shape(addChord(gappy, 3, 'Am'))).toEqual(['C@0-2', 'Am@3-6', 'G@6-8']);
  });

  it('adds after the last chord, to the end of the song', () => {
    const out = addChord(song(), 20, 'C', 30);
    expect(shape(out)[out.length - 1]).toBe('C@20-30');
    expect(chordsAreInOrder(out)).toBe(true);
  });

  it('adds to a song with no chords', () => {
    expect(shape(addChord([], 5, 'C', 60))).toEqual(['C@5-60']);
  });

  it('ignores an empty name or a time that is no time', () => {
    expect(shape(addChord(song(), 6, ''))).toEqual(shape(song()));
    expect(shape(addChord(song(), Number.NaN, 'C'))).toEqual(shape(song()));
  });
});

describe('moving', () => {
  it('starts a chord later: the chord before fills the time', () => {
    const out = moveChord(song(), 1, 5.5);
    expect(shape(out)).toEqual(['C@0-5.5', 'Fmaj7@5.5-8', 'G@8-12', 'Fmaj7@12-16']);
  });

  it('starts a chord earlier: the chord before gives way', () => {
    const out = moveChord(song(), 2, 6.5);
    expect(shape(out)).toEqual(['C@0-4', 'Fmaj7@4-6.5', 'G@6.5-12', 'Fmaj7@12-16']);
    expect(chordsAreInOrder(out)).toBe(true);
  });

  it('does not move a chord past its own end or before the chord before', () => {
    expect(shape(moveChord(song(), 1, 8))).toEqual(shape(song()));
    expect(shape(moveChord(song(), 1, 0))).toEqual(shape(song()));
  });

  it('says beforehand whether a chord can start somewhere', () => {
    expect(canMoveChord(song(), 1, 5.5)).toBe(true);
    expect(canMoveChord(song(), 2, 6.5)).toBe(true);
    // Past its own end, before the chord before it, where it already is, no such chord
    expect(canMoveChord(song(), 1, 8)).toBe(false);
    expect(canMoveChord(song(), 1, 0)).toBe(false);
    expect(canMoveChord(song(), 1, 4)).toBe(false);
    expect(canMoveChord(song(), 9, 5)).toBe(false);
  });

  it('moves the first chord, which has nothing before it', () => {
    expect(shape(moveChord(song(), 0, 1))[0]).toBe('C@1-4');
  });

  it('leaves a gap before a chord that did not touch the one before', () => {
    const gappy: ChordSegment[] = [
      { start: 0, end: 2, chord: 'C' },
      { start: 6, end: 8, chord: 'G' },
    ];
    expect(shape(moveChord(gappy, 1, 5))).toEqual(['C@0-2', 'G@5-8']);
    expect(shape(moveChord(gappy, 1, 1))).toEqual(['C@0-1', 'G@1-8']);
  });
});

describe('what a song has', () => {
  it('lists its chord names, most used first, without "no chord"', () => {
    const chords = [...song(), { start: 16, end: 20, chord: 'N' }];
    expect(chordNames(chords)).toEqual(['Fmaj7', 'C', 'G']);
  });
});
