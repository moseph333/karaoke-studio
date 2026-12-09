/**
 * A night's credits: everybody who sang, rolled on the stage window when the night is over.
 *
 * `creditsOf` makes them from the night's songs in the order they were sung: the cast (each
 * singer once, in the order they first sang, with their songs), how many songs and singers
 * there were, and three honours a list of songs can prove: who opened the night, who closed
 * it, and who sang the most (only when one singer did). The songs come from the room's
 * history, which has every song of the night (`tonightsSongs` reads its latest night), or,
 * where that cannot be read, from the songs still in the queue (`sungInQueue`).
 *
 * `rollSeconds` is how long the roll takes: the stage window draws every row at a height it
 * knows (in hundredths of the screen's height), so the credits pass at one speed whatever
 * their length.
 */

import type { StageCredits } from './stageLink';
import type { PastNight, PastNightSong } from './showHistory';
import { billedName, OLD_QUEUE_MS, singerKey, singersOf, type ShowQueue } from './showQueue';

/** A song as the credits name it. */
export interface CreditSong {
  /** Who sang it, as they were called: a duet or a group by all its names. */
  singer: string;
  /** Each of them by name, for a duet or a group: the credits count every singer. */
  names?: string[];
  /** The song as a card names it: a library song with its artist, a video by its title. */
  song: string;
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "42 songs · 17 singers". */
export function creditsCounts(credits: Pick<StageCredits, 'songs' | 'singers'>): string {
  return `${plural(credits.songs, 'song')} · ${plural(credits.singers, 'singer')}`;
}

/** The credits of a night whose songs these were, in the order sung; null for no songs. */
export function creditsOf(title: string, sung: CreditSong[]): StageCredits | null {
  const songs = sung.filter((one) => one.singer.trim() && one.song.trim());
  if (songs.length === 0) return null;
  const cast = new Map<string, { singer: string; songs: string[] }>();
  for (const { singer, song } of songs) {
    const key = singerKey(singer);
    const part = cast.get(key) ?? { singer, songs: [] };
    part.songs.push(song);
    cast.set(key, part);
  }
  const parts = Array.from(cast.values());
  const honours: StageCredits['honours'] = [];
  if (parts.length > 1) {
    honours.push({ label: 'Opened the night', name: songs[0].singer });
    honours.push({ label: 'Closed the night', name: songs[songs.length - 1].singer });
    const most = Math.max(...parts.map((part) => part.songs.length));
    const leaders = parts.filter((part) => part.songs.length === most);
    if (most > 1 && leaders.length === 1) {
      honours.push({ label: `Sang the most: ${most} songs`, name: leaders[0].singer });
    }
  }
  // A duet is one part of the cast and two singers
  const singers = new Set(songs.flatMap((one) => (one.names ?? [one.singer]).map(singerKey)));
  return { title, cast: parts, songs: songs.length, singers: singers.size, honours };
}

/** A song of the room's history as the credits name it. */
export function creditOfPast(song: PastNightSong): CreditSong {
  return {
    singer: billedName(song),
    ...(song.partners ? { names: singersOf(song) } : {}),
    song: song.kind === 'library' && song.artist ? `${song.title} · ${song.artist}` : song.title,
  };
}

/** The night of the room's history that is tonight's: its latest, while that one's last
 *  song is younger than a night is long. */
export function tonight(nights: PastNight[], now: number = Date.now()): PastNight | null {
  const latest = nights[0];
  return latest && now - latest.endedAt * 1000 <= OLD_QUEUE_MS ? latest : null;
}

/** The songs sung that are still in the queue, the first sung first. The queue keeps them
 *  in the order they joined the line, which is near enough the order they were sung in. */
export function sungInQueue(queue: ShowQueue): CreditSong[] {
  return queue
    .filter((entry) => entry.status === 'done')
    .map((entry) => ({
      singer: billedName(entry),
      ...(entry.partners ? { names: singersOf(entry) } : {}),
      song:
        entry.source.kind === 'library' && entry.source.artist
          ? `${entry.source.title} · ${entry.source.artist}`
          : entry.source.title,
    }));
}

// --- The roll -------------------------------------------------------------------------------
// Heights in hundredths of the screen's height: the stage window sets each row to these, so
// the roll's length is known without measuring it.

export const ROLL = {
  /** The night's name and the line under it, at the top of the roll. */
  head: 34,
  /** A singer's name, with the space above it. */
  singer: 11,
  /** One of their songs. */
  song: 4.5,
  /** The counts, with the space round them. */
  counts: 26,
  /** One honour: its label and the singer's name. */
  honour: 16,
  /** The thanks at the end, with the space above it. */
  thanks: 30,
} as const;
/** How fast the credits pass, in hundredths of the screen's height a second. */
export const ROLL_SPEED = 11;

/** How tall the roll is, in hundredths of the screen's height. */
export function rollHeight(credits: StageCredits): number {
  return (
    ROLL.head +
    credits.cast.reduce((sum, part) => sum + ROLL.singer + part.songs.length * ROLL.song, 0) +
    ROLL.counts +
    credits.honours.length * ROLL.honour +
    ROLL.thanks
  );
}

/** How long the roll takes, in seconds: it comes up from under the screen and leaves over
 *  the top. */
export function rollSeconds(credits: StageCredits): number {
  return Math.round((100 + rollHeight(credits)) / ROLL_SPEED);
}
