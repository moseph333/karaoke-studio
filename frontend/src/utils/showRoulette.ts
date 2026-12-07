/**
 * Karaoke roulette: a singer lets the wheel pick their song.
 *
 * The host adds the singer without a song and the server draws one (`drawRoulette` in
 * `hooks/useShowRoulette`; the rules are the server's, `services/show_roulette.py`). The
 * queue entry carries the song like any other, with a `roulette` beside it that says the
 * wheel drew it and whether it has been `shown`. Until it has, nobody is told the song: the
 * TV's cards, the guests' phones and this host screen all say "Karaoke roulette" in its
 * place. When that singer is up the host spins the wheel: the stage runs through the `reel`,
 * a few other songs the wheel holds, and stops on theirs.
 *
 * The host says what the wheel holds (`RouletteWheel`): the songs everybody knows, each sung
 * to a karaoke video from YouTube, the library's own songs, or both. It is a setting of the
 * night, kept with it on the server (`utils/showNight`) and sent with each draw.
 *
 * This file is the entry's side of it: the shape, reading one that was stored or sent, and
 * what the wheel shows. It imports nothing of the queue but its types, since the queue reads
 * entries with it.
 */

import wheelSpec from '@shared/show_roulette.json';
import textLimits from '@shared/text_limits.json';
import type { ShowEntry, ShowQueue } from './showQueue';
import { roomKey } from './showRoom';

/** What stands for the song wherever it would be named, until the wheel has been spun. */
export const ROULETTE_NAME = 'Karaoke roulette';
/** How long the wheel turns before it stops, in milliseconds. The reel's animation takes
 *  its length from this too. */
export const SPIN_MS = 6000;
/** How long it is before the song is told where motion is reduced and no reel runs. */
export const SPIN_REDUCED_MS = 1500;
/** The rows the wheel passes before it stops on the song. */
export const REEL_ROWS = 24;
/** The most songs an entry keeps for its reel, and the longest key of a drawn song: the
 *  server stores no more (`schemas.ShowRoulette`). */
const REEL_MAX = 12;
const KEY_MAX = 700;

/**
 * What the wheel holds: `videos`, the songs everybody knows, each sung to a karaoke video
 * from YouTube, which is what a night starts with; `library`, the library's finished songs;
 * or `both`, with even odds between the two. The server knows the same three, and the same
 * one to start with (backend/assets/shared/show_roulette.json).
 */
export type RouletteWheel = 'videos' | 'library' | 'both';
const WHEELS: readonly string[] = wheelSpec.wheels;

export function isRouletteWheel(value: unknown): value is RouletteWheel {
  return typeof value === 'string' && WHEELS.includes(value);
}

/** What the wheel holds until the host says otherwise. */
export const DEFAULT_WHEEL: RouletteWheel = isRouletteWheel(wheelSpec.default)
  ? wheelSpec.default
  : 'videos';

/** A wheel as it is kept and sent: the one a night starts with for anything that is none. */
export function cleanWheel(value: unknown): RouletteWheel {
  return isRouletteWheel(value) ? value : DEFAULT_WHEEL;
}

/** The wheels as the host picks one, named as Add a singer's own tabs name the two lists. */
export const WHEEL_OPTIONS: ReadonlyArray<{ value: RouletteWheel; label: string }> = [
  { value: 'videos', label: 'Karaoke videos' },
  { value: 'library', label: 'Library' },
  { value: 'both', label: 'Both' },
];

/** What the wheel picks, to end "The wheel picks the song:". */
export const WHEEL_PICKS: Record<RouletteWheel, string> = {
  videos: 'one everybody knows, sung to a karaoke video from YouTube.',
  library: 'one from the library.',
  both: 'one everybody knows, or one from the library.',
};

export const SHOW_WHEEL_STORAGE_KEY = 'karaoke_show_wheel_v1';

/** What the wheel holds, as this browser last had it: where the server's night is not read. */
export function loadShowWheel(): RouletteWheel {
  try {
    return cleanWheel(window.localStorage.getItem(roomKey(SHOW_WHEEL_STORAGE_KEY)));
  } catch {
    return DEFAULT_WHEEL;
  }
}

export function saveShowWheel(wheel: RouletteWheel): void {
  try {
    window.localStorage.setItem(roomKey(SHOW_WHEEL_STORAGE_KEY), cleanWheel(wheel));
  } catch {
    // Storage is full or blocked: the setting lasts as long as the page does
  }
}

/** A song as the wheel names it. */
export interface RouletteSong {
  title: string;
  artist: string;
}

export interface ShowRoulette {
  /** Whether the wheel has been spun for the room. Until then nobody is told the song. */
  shown: boolean;
  /** The server's name for the drawn song: what a later draw leaves out. */
  key: string;
  song: RouletteSong;
  /** Other songs the wheel holds, which it passes before it stops. */
  reel: RouletteSong[];
}

function asSong(value: unknown): RouletteSong | null {
  if (!value || typeof value !== 'object') return null;
  const { title, artist } = value as Record<string, unknown>;
  if (typeof title !== 'string' || !title.trim()) return null;
  return {
    title: title.slice(0, textLimits.title),
    artist: typeof artist === 'string' ? artist.slice(0, textLimits.artist) : '',
  };
}

/** A roulette as it was stored or sent, or null for something that is not one. */
export function asRoulette(value: unknown): ShowRoulette | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const song = asSong(raw.song);
  if (!song) return null;
  const reel = Array.isArray(raw.reel) ? raw.reel : [];
  return {
    shown: raw.shown === true,
    key: typeof raw.key === 'string' ? raw.key.slice(0, KEY_MAX) : '',
    song,
    reel: reel
      .map(asSong)
      .filter((other): other is RouletteSong => other !== null)
      .slice(0, REEL_MAX),
  };
}

/** Whether an entry's song is still the wheel's secret. */
export function isRouletteHidden(entry: ShowEntry): boolean {
  return entry.roulette !== undefined && !entry.roulette.shown;
}

/** A song in one line, as the wheel and the host screen write it. */
export function rouletteSongLine(song: RouletteSong): string {
  return song.artist ? `${song.title} · ${song.artist}` : song.title;
}

/**
 * The rows the wheel shows, top to bottom: the entry's other songs over and over, then the
 * song it stops on, last. A wheel with no other songs has that one row.
 */
export function reelRows(roulette: ShowRoulette, rows = REEL_ROWS): RouletteSong[] {
  const others = roulette.reel.filter(
    (song) => song.title !== roulette.song.title || song.artist !== roulette.song.artist
  );
  if (others.length === 0) return [roulette.song];
  const passed = Array.from({ length: rows }, (_, index) => others[index % others.length]);
  return [...passed, roulette.song];
}

/**
 * What tonight's queue already holds, as the keys a draw leaves out: every song the wheel
 * drew, every library song and every video, sung or still waiting.
 */
export function rouletteTaken(queue: ShowQueue): string[] {
  const taken = new Set<string>();
  for (const entry of queue) {
    if (entry.roulette?.key) taken.add(entry.roulette.key);
    if (entry.source.kind === 'library') taken.add(`library:${entry.source.projectId}`);
    else taken.add(`video:${entry.source.videoId}`);
  }
  return Array.from(taken);
}
