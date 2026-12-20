/**
 * What each person has done towards their achievements (`utils/achievements`), kept in this
 * browser under their nickname. Nothing about it is sent to the server: like practice
 * scores, achievements are the person's own, and a nickname is told apart whatever its
 * capitals, as it is for the songs somebody made.
 *
 * The studio says what happened in one line where it happens (`noteMark('demo')`,
 * `notePracticePass(…)`); this file counts it, decides what was earned by it and keeps the
 * result. An achievement once earned stays earned: deleting songs does not take "Setlist"
 * back. Each earned one is `told` once somebody has been shown it, which `useAchievements`
 * does in the studio. A show's host screen only counts, so what a night earns is said the
 * next time the studio is open.
 */

import { getAuthUser } from '../api';
import type { ProjectState } from '../types';
import { ACHIEVEMENTS, reached, type Mark, type Marks } from './achievements';
import { isFavorite } from './favorites';

export const ACHIEVEMENTS_KEY = 'karaoke_achievements_v1';
/** Fired on `window` when anybody's marks or achievements change in this tab. */
export const ACHIEVEMENTS_CHANGED_EVENT = 'karaoke_achievements_changed';

// The marks that count different things remember the latest of them, so the same song or
// day is not counted twice. Days only ever need the last; songs practised rarely pass this
const MAX_SEEN = 60;
// Nicknames remembered: the one used longest ago goes first
const MAX_PEOPLE = 20;
/** Practice after midnight counts until this hour. */
const LATE_UNTIL_HOUR = 4;

interface Earned {
  /** When it was earned, in milliseconds. */
  at: number;
  /** Whether the person has been shown it. */
  told: boolean;
}

interface Person {
  marks: Marks;
  seen: Partial<Record<Mark, string[]>>;
  earned: Record<string, Earned>;
}

interface Stored {
  people: Record<string, Person>;
  /** True when the person asked not to be told as each one is earned. */
  quiet?: boolean;
}

export interface AchievementState {
  marks: Marks;
  /** When each earned achievement was earned, by its id. */
  earned: Readonly<Record<string, number>>;
  /** Earned and not yet shown to the person, oldest first. */
  untold: readonly string[];
}

// Used where the browser refuses storage (a private window): kept for the page
let memory: Stored = { people: {} };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function cleanPerson(value: unknown): Person {
  const person: Person = { marks: {}, seen: {}, earned: {} };
  if (!isRecord(value)) return person;
  if (isRecord(value.marks)) {
    for (const [mark, count] of Object.entries(value.marks)) {
      if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
        person.marks[mark as Mark] = count;
      }
    }
  }
  if (isRecord(value.seen)) {
    for (const [mark, keys] of Object.entries(value.seen)) {
      if (Array.isArray(keys)) {
        person.seen[mark as Mark] = keys.filter((key): key is string => typeof key === 'string');
      }
    }
  }
  if (isRecord(value.earned)) {
    for (const [id, earned] of Object.entries(value.earned)) {
      if (isRecord(earned) && typeof earned.at === 'number') {
        person.earned[id] = { at: earned.at, told: earned.told === true };
      }
    }
  }
  return person;
}

function read(): Stored {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(ACHIEVEMENTS_KEY) ?? 'null');
    if (!isRecord(parsed)) return { people: {} };
    const people: Record<string, Person> = {};
    if (isRecord(parsed.people)) {
      for (const [name, person] of Object.entries(parsed.people))
        people[name] = cleanPerson(person);
    }
    return { people, ...(parsed.quiet === true ? { quiet: true } : {}) };
  } catch {
    return memory;
  }
}

function write(stored: Stored): void {
  memory = stored;
  try {
    window.localStorage.setItem(ACHIEVEMENTS_KEY, JSON.stringify(stored));
  } catch {
    // Kept in memory
  }
  window.dispatchEvent(new CustomEvent(ACHIEVEMENTS_CHANGED_EVENT));
}

const personKey = (user: string): string => user.trim().toLowerCase();

/** The songs this browser started, newest last. */
export const SONGS_STARTED_KEY = 'karaoke_songs_started_v1';
const MAX_STARTED = 500;
// Kept for the page where the browser refuses storage
let memoryStarted: string[] = [];
/** "Friend" is the nickname of everybody who gave none, so it is nobody's in particular. */
const NOBODY_IN_PARTICULAR = 'friend';

function songsStarted(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(SONGS_STARTED_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return memoryStarted;
  }
}

/**
 * This browser started a song (a link, an upload, a song of an album). It is what tells a
 * song somebody made under the default nickname from one a visitor only finds in the library.
 */
export function noteSongStarted(id: string | null | undefined): void {
  if (typeof window === 'undefined' || !id) return;
  const ids = [...songsStarted().filter((known) => known !== id), id].slice(-MAX_STARTED);
  memoryStarted = ids;
  try {
    window.localStorage.setItem(SONGS_STARTED_KEY, JSON.stringify(ids));
  } catch {
    // Kept in memory
  }
}

type MadeSong = Pick<ProjectState, 'status' | 'created_by'> & { id?: string };

/**
 * Whether the person made this finished song. A song made under a nickname is that
 * nickname's, on any device. Under "Friend" it is only the songs this browser started: on
 * a studio that asks for no nickname every song is Friend's, and a first visitor used to be
 * credited with all of them on arrival.
 */
function madeBy(song: MadeSong, name: string, started: readonly string[]): boolean {
  if (song.status !== 'ready' || song.created_by?.trim().toLowerCase() !== name) return false;
  return name !== NOBODY_IN_PARTICULAR || (Boolean(song.id) && started.includes(song.id ?? ''));
}

/**
 * Changes one person's record, awards what the change earned and saves it. `change` says
 * whether it changed anything; nothing is written, and nobody is told, when it did not.
 */
function update(user: string, change: (person: Person) => boolean): void {
  if (typeof window === 'undefined') return;
  const key = personKey(user);
  if (!key) return;
  const stored = read();
  const person = stored.people[key] ?? { marks: {}, seen: {}, earned: {} };
  if (!change(person)) return;
  const now = Date.now();
  for (const achievement of ACHIEVEMENTS) {
    if (!person.earned[achievement.id] && reached(achievement, person.marks)) {
      person.earned[achievement.id] = { at: now, told: false };
    }
  }
  // Written last, so the nickname used most recently is the last to be forgotten
  delete stored.people[key];
  stored.people[key] = person;
  const names = Object.keys(stored.people);
  for (const old of names.slice(0, Math.max(0, names.length - MAX_PEOPLE))) {
    delete stored.people[old];
  }
  write(stored);
}

const count = (person: Person, mark: Mark, by = 1): boolean => {
  person.marks[mark] = (person.marks[mark] ?? 0) + by;
  return true;
};

const reach = (person: Person, mark: Mark, value: number): boolean => {
  if (!(value > (person.marks[mark] ?? 0))) return false;
  person.marks[mark] = value;
  return true;
};

const countOnce = (person: Person, mark: Mark, key: string): boolean => {
  const seen = person.seen[mark] ?? [];
  if (!key || seen.includes(key)) return false;
  person.seen[mark] = [...seen, key].slice(-MAX_SEEN);
  return count(person, mark);
};

/** Where a person stands: their marks and what they have earned. */
export function readAchievements(user: string = getAuthUser()): AchievementState {
  const person = read().people[personKey(user)];
  if (!person) return { marks: {}, earned: {}, untold: [] };
  const earned: Record<string, number> = {};
  for (const [id, { at }] of Object.entries(person.earned)) earned[id] = at;
  const untold = Object.entries(person.earned)
    .filter(([, { told }]) => !told)
    .sort(([, a], [, b]) => a.at - b.at)
    .map(([id]) => id);
  return { marks: { ...person.marks }, earned, untold };
}

/** Something that is counted happened once more. */
export function noteMark(mark: Mark, user: string = getAuthUser()): void {
  update(user, (person) => count(person, mark));
}

/** The person has been shown these achievements. */
export function markTold(ids: readonly string[], user: string = getAuthUser()): void {
  update(user, (person) => {
    let changed = false;
    for (const id of ids) {
      const earned = person.earned[id];
      if (earned && !earned.told) {
        earned.told = true;
        changed = true;
      }
    }
    return changed;
  });
}

type LibrarySong = MadeSong & Pick<ProjectState, 'favorited_by'>;

/**
 * The library as it just loaded: the finished songs made under the nickname and the songs
 * it keeps as favourites. This is what gives somebody who has used the studio for a year
 * their "Songbook" on the day achievements arrive. Under the default nickname only the
 * songs this browser started are counted (`madeBy`).
 */
export function noteLibrary(songs: readonly LibrarySong[], user: string = getAuthUser()): void {
  const name = personKey(user);
  const started = songsStarted();
  const made = songs.filter((song) => madeBy(song, name, started)).length;
  const favorites = songs.filter((song) => isFavorite(song, user)).length;
  update(user, (person) => {
    const moreSongs = reach(person, 'songs', made);
    const moreFavorites = reach(person, 'favorites', favorites);
    return moreSongs || moreFavorites;
  });
}

/** A song is open and finished: one the nickname made counts as a song made. */
export function noteSongOpened(song: MadeSong, user: string = getAuthUser()): void {
  if (!madeBy(song, personKey(user), songsStarted())) return;
  update(user, (person) => reach(person, 'songs', 1));
}

/** A song was kept as a favourite from the studio (the library counts them all when it loads). */
export function noteFavorite(user: string = getAuthUser()): void {
  update(user, (person) => reach(person, 'favorites', 1));
}

export interface PracticePass {
  songId: string | undefined;
  /** The share of the pass sung in tune, 0 to 1. */
  share: number;
  /** The pass covered every line of the song that can be scored. */
  whole: boolean;
}

/** A practice pass was scored. */
export function notePracticePass(
  pass: PracticePass,
  now: Date = new Date(),
  user: string = getAuthUser()
): void {
  update(user, (person) => {
    count(person, 'passes');
    if (now.getHours() < LATE_UNTIL_HOUR) count(person, 'late');
    if (pass.whole) {
      reach(person, 'score', Math.round(Math.min(1, Math.max(0, pass.share)) * 100));
      if (pass.songId) countOnce(person, 'practised', pass.songId);
    }
    return true;
  });
}

/** The day as the person's own clock has it, so a day turns over at their midnight. */
const dayOf = (now: Date): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** The studio was opened: counts the day once. */
export function noteVisit(now: Date = new Date(), user: string = getAuthUser()): void {
  update(user, (person) => countOnce(person, 'days', dayOf(now)));
}

/** Whether a notice is shown as each achievement is earned (it is, until switched off). */
export function achievementNotices(): boolean {
  return read().quiet !== true;
}

export function setAchievementNotices(on: boolean): void {
  if (typeof window === 'undefined') return;
  const stored = read();
  if ((stored.quiet !== true) === on) return;
  if (on) delete stored.quiet;
  else stored.quiet = true;
  write(stored);
}
