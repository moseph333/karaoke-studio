/**
 * Fixing a song's chords by hand: rename, rename all of one name, remove, add and move.
 *
 * Each function takes the song's stored chords (in time order, never overlapping) and gives
 * a new list the server accepts (`POST /api/project/{id}/chords`: every chord starts before
 * it ends, and none starts before the one before it ends). Nothing is changed in place. A
 * removed chord's time goes to the chord before it, so the song has no hole where the chord
 * was; an added chord splits the one sounding at that moment.
 */

import type { ChordSegment } from '../types';
import { NO_CHORD_VALUES } from './chords';

/** The shortest chord an edit leaves behind, in seconds. */
export const SHORTEST_CHORD = 0.05;

const isNoChord = (name: string) => NO_CHORD_VALUES.has(name.trim().toUpperCase());

const round = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** The chords at `indexes` given another name. */
export function renameChords(
  chords: readonly ChordSegment[],
  indexes: readonly number[],
  name: string
): ChordSegment[] {
  const which = new Set(indexes);
  const clean = name.trim();
  return chords.map((c, i) => (which.has(i) && clean ? { ...c, chord: clean } : { ...c }));
}

/** Every chord named `from` given the name `to` ("change every F#maj7 to F#"). */
export function renameEvery(
  chords: readonly ChordSegment[],
  from: string,
  to: string
): ChordSegment[] {
  const clean = to.trim();
  return chords.map((c) => (c.chord === from && clean ? { ...c, chord: clean } : { ...c }));
}

/** How many chords carry this name. */
export function countNamed(chords: readonly ChordSegment[], name: string): number {
  return chords.filter((c) => c.chord === name).length;
}

/**
 * The chords at `indexes` taken out. The chord before each one sounds on through its time;
 * a chord with nothing before it becomes "no chord".
 */
export function removeChords(
  chords: readonly ChordSegment[],
  indexes: readonly number[]
): ChordSegment[] {
  const which = new Set(indexes);
  const out: ChordSegment[] = [];
  chords.forEach((chord, i) => {
    if (!which.has(i)) {
      out.push({ ...chord });
      return;
    }
    const before = out[out.length - 1];
    if (before) before.end = Math.max(before.end, chord.end);
    else out.push({ ...chord, chord: 'N' });
  });
  return out;
}

/**
 * A chord added at `time`. It splits the chord sounding then, which keeps the part before
 * it; in a stretch no chord covers it lasts until the next chord. Adding where a chord
 * already starts renames that chord.
 */
export function addChord(
  chords: readonly ChordSegment[],
  time: number,
  name: string,
  songEnd?: number
): ChordSegment[] {
  const clean = name.trim();
  const out = chords.map((c) => ({ ...c }));
  if (!clean || !Number.isFinite(time) || time < 0) return out;
  const at = round(time);
  const added = (end: number): ChordSegment => ({
    id: `chord-added-${at}`,
    start: at,
    end: round(end),
    chord: clean,
  });

  const inside = out.findIndex((c) => at >= c.start && at < c.end);
  if (inside >= 0) {
    const chord = out[inside];
    // Where a chord starts (or a hair after): that chord takes the name
    if (at - chord.start < SHORTEST_CHORD) {
      chord.chord = clean;
      return out;
    }
    // A hair before the next chord: the next chord takes the name
    if (chord.end - at < SHORTEST_CHORD) {
      const next = out[inside + 1];
      if (next) next.chord = clean;
      return out;
    }
    const end = chord.end;
    chord.end = at;
    out.splice(inside + 1, 0, added(end));
    return out;
  }

  const next = out.findIndex((c) => c.start > at);
  const until =
    next >= 0 ? out[next].start : Math.max(at + 2, Number.isFinite(songEnd) ? songEnd! : 0);
  if (until - at < SHORTEST_CHORD) return out;
  out.splice(next >= 0 ? next : out.length, 0, added(until));
  return out;
}

/** Where the chord at `index` would start if moved to `time`; null when it cannot go there. */
function movedStart(chords: readonly ChordSegment[], index: number, time: number): number | null {
  const chord = chords[index];
  if (!chord || !Number.isFinite(time)) return null;
  const before = chords[index - 1];
  const at = round(Math.max(0, time));
  if (at === chord.start) return null;
  if (at >= chord.end - SHORTEST_CHORD) return null;
  if (before && at <= before.start + SHORTEST_CHORD) return null;
  return at;
}

/**
 * Whether the chord at `index` can be made to start at `time`: not past its own end (a
 * short chord ends before the next word begins) and not before the chord before it starts.
 */
export function canMoveChord(
  chords: readonly ChordSegment[],
  index: number,
  time: number
): boolean {
  return movedStart(chords, index, time) !== null;
}

/**
 * The chord at `index` made to start at `time` instead (earlier or later). The chord before
 * it ends there; it cannot move past its own end or before the start of the chord before.
 * Returns the list unchanged when the move is not possible (`canMoveChord`).
 */
export function moveChord(
  chords: readonly ChordSegment[],
  index: number,
  time: number
): ChordSegment[] {
  const out = chords.map((c) => ({ ...c }));
  const chord = out[index];
  const before = out[index - 1];
  const at = movedStart(chords, index, time);
  if (!chord || at === null) return out;
  if (before) {
    const touching = Math.abs(before.end - chord.start) < 0.011;
    // The chord before follows the boundary when the two touch, and gives way when the
    // moved chord now starts inside it
    if (touching || before.end > at) before.end = at;
  }
  chord.start = at;
  return out;
}

/** The chord names in a song, most used first, without "no chord". */
export function chordNames(chords: readonly ChordSegment[]): string[] {
  const count = new Map<string, number>();
  for (const c of chords) {
    if (!isNoChord(c.chord)) count.set(c.chord, (count.get(c.chord) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** Whether a list is one the server takes: in order, none overlapping, none empty. */
export function chordsAreInOrder(chords: readonly ChordSegment[]): boolean {
  return chords.every(
    (c, i) => c.start >= 0 && c.start < c.end && (i === 0 || chords[i - 1].end <= c.start)
  );
}
