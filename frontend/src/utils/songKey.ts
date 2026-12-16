/**
 * The key a song is in, read from its chords.
 *
 * A key is taken to be the one whose six everyday chords (in C major: C, Dm, Em, F, G, Am)
 * cover the most of the song's chord time; a major key and its relative minor share those
 * six, so between the two, and between any others that cover as much, the one whose own chord
 * sounds longest wins. Sevenths are taken off first.
 *
 * Whoever knows better sets the key by hand (`chosen_key` on the song), which always wins; a
 * song without chords falls back to the key its vocal melody suggests, which is never sure.
 *
 * Same rule as backend/services/song_key.py; both suites run
 * backend/assets/shared/song_key_cases.json.
 */

import { NOTE_TO_PITCH_CLASS, keyName, parseChordSymbol, spellKey } from './chords';

export interface KeyReading {
  name: string;
  sure: boolean;
}

export interface SongKey extends KeyReading {
  /** Who says so: somebody chose it, the chords are in it, or the vocal melody suggests it. */
  source: 'chosen' | 'chords' | 'vocals';
}

interface ChordLike {
  start?: unknown;
  end?: unknown;
  chord?: unknown;
}

export interface SongWithKey {
  chosen_key?: unknown;
  chords?: readonly ChordLike[] | null;
  vocal_range?: { estimated_key?: unknown } | null;
  estimated_key?: unknown;
}

// The six chords of a major key, as [semitones above its tonic, minor?]
const KEY_CHORDS: readonly (readonly [number, boolean])[] = [
  [0, false],
  [2, true],
  [4, true],
  [5, false],
  [7, false],
  [9, true],
];

// How much the tonic chord's own share of the time adds to a key's score
const TONIC_WEIGHT = 0.5;

// A key read from chords is "sure" when at least three different chords say so, its chords
// cover this share of the chord time and no key of other notes comes within this margin
const SURE_CHORDS = 3;
const SURE_COVER = 0.8;
const SURE_MARGIN = 0.05;

const MINOR_QUALITY = /^(m(?!aj)|min|-)/;

/** A chord with its seventh and bass taken off, as one number: root * 2 + (minor ? 1 : 0). */
function triad(chord: unknown): number | null {
  const parsed = typeof chord === 'string' ? parseChordSymbol(chord) : null;
  if (!parsed) return null;
  const root = NOTE_TO_PITCH_CLASS[parsed.root.toUpperCase()];
  return root * 2 + (MINOR_QUALITY.test(parsed.quality) ? 1 : 0);
}

/** The key a chord progression is in; null without chords. */
export function keyFromChords(chords: readonly ChordLike[] | null | undefined): KeyReading | null {
  const time = new Map<number, number>();
  let total = 0;
  for (const segment of Array.isArray(chords) ? chords : []) {
    if (!segment || typeof segment !== 'object') continue;
    const which = triad(segment.chord);
    const length = Number(segment.end) - Number(segment.start);
    if (which === null || !(length > 0)) continue;
    time.set(which, (time.get(which) ?? 0) + length);
    total += length;
  }
  if (!(total > 0)) return null;

  const share = (root: number, minor: boolean) =>
    (time.get((((root % 12) + 12) % 12) * 2 + (minor ? 1 : 0)) ?? 0) / total;
  const scored: { score: number; cover: number; tonic: number; minor: boolean }[] = [];
  for (let majorTonic = 0; majorTonic < 12; majorTonic++) {
    let cover = 0;
    for (const [up, minor] of KEY_CHORDS) cover += share(majorTonic + up, minor);
    cover = Math.round(cover * 1000) / 1000;
    for (const [tonic, minor] of [
      [majorTonic, false],
      [(majorTonic + 9) % 12, true],
    ] as const) {
      scored.push({ score: cover + TONIC_WEIGHT * share(tonic, minor), cover, tonic, minor });
    }
  }
  // The highest score; between equals the first in the order above (C major first)
  let best = scored[0];
  for (const entry of scored) if (entry.score > best.score) best = entry;
  const relative = best.minor ? (best.tonic + 3) % 12 : (best.tonic + 9) % 12;
  let runnerUp = -Infinity;
  for (const entry of scored) {
    const same = entry.tonic === best.tonic && entry.minor === best.minor;
    const itsRelative = entry.tonic === relative && entry.minor !== best.minor;
    if (!same && !itsRelative) runnerUp = Math.max(runnerUp, entry.score);
  }
  const sure =
    time.size >= SURE_CHORDS && best.cover >= SURE_COVER && best.score - runnerUp >= SURE_MARGIN;
  return { name: keyName(best.tonic, best.minor), sure };
}

/**
 * The song's key: the one somebody chose, else the one its chords are in, else the vocal
 * melody's guess (never sure). Null when nothing says.
 */
export function songKey(song: SongWithKey | null | undefined): SongKey | null {
  if (!song) return null;
  const chosen = spellKey(song.chosen_key);
  if (chosen) return { name: chosen, source: 'chosen', sure: true };
  const read = keyFromChords(song.chords);
  if (read) return { ...read, source: 'chords' };
  const guess = spellKey(song.vocal_range?.estimated_key) ?? spellKey(song.estimated_key);
  if (guess) return { name: guess, source: 'vocals', sure: false };
  return null;
}

/** A key's name inside a sentence: "Bb Major" as "B flat major", "F# Minor" as "F sharp minor". */
export function keyInWords(name: string): string {
  const [root, mode = ''] = name.trim().split(/\s+/);
  const accidental = root.slice(1);
  const said = accidental === 'b' ? ' flat' : accidental === '#' ? ' sharp' : '';
  return `${root[0]}${said} ${mode.toLowerCase()}`.trim();
}
