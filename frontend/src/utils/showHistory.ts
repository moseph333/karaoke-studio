/**
 * What a room's shows have sung, as the server wrote it down (`services/show_history.py`).
 *
 * The queue is emptied for every new night; the history is not. The server writes each song
 * down when the host screen's save says it was sung, and the host screen reads it back
 * three ways: the nights (`fetchShowHistory`: when each was, how many songs and singers),
 * one night's songs in the order they were sung (`fetchPastNight`), and what one singer has
 * sung here before (`fetchSungBefore`), each song ready to be added to the queue again.
 * The same answer names everybody who has sung, for the Singer field to offer, and the songs
 * the room sings most (`mostSung`): karaoke videos of one song are counted as that song.
 *
 * Every answer is read defensively: a server from before this, or one that cannot be
 * reached, gives no history, and the host screen works without it.
 */

import { apiFetch, readApiError } from '../api';
import { cleanPartners, type ShowSource } from './showQueue';

export interface PastNight {
  id: string;
  title: string;
  /** When its first and last songs ended, in seconds since 1970. */
  startedAt: number;
  endedAt: number;
  songs: number;
  singers: number;
}

export interface PastSinger {
  /** The name as it was last written. */
  name: string;
  songs: number;
  lastAt: number;
}

/** A song the room has sung twice or more, named as the video or library song it was sung
 *  to most. */
export interface MostSung {
  title: string;
  /** A library song's artist; "" for a karaoke video, whose title names the act. */
  artist: string;
  kind: 'library' | 'youtube';
  times: number;
  /** How many people sang it. */
  singers: number;
  lastAt: number;
}

export interface ShowHistory {
  /** The latest first. */
  nights: PastNight[];
  /** Whoever sang last first. */
  singers: PastSinger[];
  /** The most sung first. */
  mostSung: MostSung[];
}

export interface PastNightSong {
  singer: string;
  /** Who else sang it, for a duet or a group. */
  partners?: string[];
  title: string;
  artist: string;
  kind: 'library' | 'youtube';
  at: number;
}

/** A song somebody has sung here before. */
export interface SungBefore {
  source: ShowSource;
  times: number;
  lastAt: number;
  /** A library song that has left the library: it is named and cannot be added. */
  gone: boolean;
  /** The host's verdict on the video since. */
  mark: 'like' | 'dislike' | null;
}

export const NO_HISTORY: ShowHistory = { nights: [], singers: [], mostSung: [] };

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

function asNight(value: unknown): PastNight | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id || !count(raw.started_at)) return null;
  return {
    id: raw.id,
    title: text(raw.title),
    startedAt: count(raw.started_at),
    endedAt: count(raw.ended_at) || count(raw.started_at),
    songs: count(raw.songs),
    singers: count(raw.singers),
  };
}

function asSinger(value: unknown): PastSinger | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const name = text(raw.name).trim();
  return name ? { name, songs: count(raw.songs), lastAt: count(raw.last_at) } : null;
}

function asMostSung(value: unknown): MostSung | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const title = text(raw.title).trim();
  if (!title || !count(raw.times)) return null;
  return {
    title,
    artist: text(raw.artist),
    kind: raw.kind === 'library' ? 'library' : 'youtube',
    times: count(raw.times),
    singers: count(raw.singers) || 1,
    lastAt: count(raw.last_at),
  };
}

/** The history in a response's body, or null when it is not one. A server from before the
 *  most sung were counted names none. */
export function parseShowHistory(body: unknown): ShowHistory | null {
  const raw = (body ?? {}) as { nights?: unknown; singers?: unknown; most_sung?: unknown };
  if (!Array.isArray(raw.nights)) return null;
  const singers = Array.isArray(raw.singers) ? raw.singers : [];
  const mostSung = Array.isArray(raw.most_sung) ? raw.most_sung : [];
  return {
    nights: raw.nights.map(asNight).filter((night): night is PastNight => night !== null),
    singers: singers.map(asSinger).filter((singer): singer is PastSinger => singer !== null),
    mostSung: mostSung.map(asMostSung).filter((song): song is MostSung => song !== null),
  };
}

/** A song as a queue entry holds it, read from a server's answer; null when it is not one. */
export function asSource(value: unknown): ShowSource | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const title = text(raw.title);
  if (!title) return null;
  const rest = {
    title,
    artist: text(raw.artist),
    duration: count(raw.duration) || null,
    thumbnail: text(raw.thumbnail) || null,
  };
  if (raw.kind === 'library' && typeof raw.projectId === 'string' && raw.projectId) {
    return { kind: 'library', projectId: raw.projectId, ...rest };
  }
  if (raw.kind === 'youtube' && typeof raw.videoId === 'string' && raw.videoId) {
    return { kind: 'youtube', videoId: raw.videoId, ...rest };
  }
  return null;
}

function asSungBefore(value: unknown): SungBefore | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const source = asSource(raw.source);
  if (!source) return null;
  return {
    source,
    times: count(raw.times) || 1,
    lastAt: count(raw.last_at),
    gone: raw.gone === true,
    mark: raw.mark === 'like' || raw.mark === 'dislike' ? raw.mark : null,
  };
}

const inRoom = (room: string): string => `room=${encodeURIComponent(room)}`;

/** The room's nights and singers, or null when the server did not give them. */
export async function fetchShowHistory(room: string): Promise<ShowHistory | null> {
  try {
    const response = await apiFetch(`/api/show/history?${inRoom(room)}`);
    if (!response.ok) return null;
    return parseShowHistory(await response.json());
  } catch {
    return null;
  }
}

/** One night's songs in the order they were sung, or null when they could not be read. */
export async function fetchPastNight(room: string, id: string): Promise<PastNightSong[] | null> {
  try {
    const response = await apiFetch(
      `/api/show/history/nights/${encodeURIComponent(id)}?${inRoom(room)}`
    );
    if (!response.ok) return null;
    const body = (await response.json()) as { night?: { songs?: unknown } } | null;
    const songs = body?.night?.songs;
    if (!Array.isArray(songs)) return null;
    return (songs as Array<Record<string, unknown> | null>).flatMap((song) => {
      const singer = text(song?.singer);
      const title = text(song?.title);
      if (!singer || !title) return [];
      const partners = cleanPartners(song?.partners, singer);
      return [
        {
          singer,
          ...(partners.length > 0 ? { partners } : {}),
          title,
          artist: text(song?.artist),
          kind: song?.kind === 'library' ? ('library' as const) : ('youtube' as const),
          at: count(song?.at),
        },
      ];
    });
  } catch {
    return null;
  }
}

/** What somebody of this name has sung in the room, the song sung last first; null when the
 *  server could not say. */
export async function fetchSungBefore(room: string, name: string): Promise<SungBefore[] | null> {
  try {
    const response = await apiFetch(
      `/api/show/history/singer?name=${encodeURIComponent(name)}&${inRoom(room)}`
    );
    if (!response.ok) return null;
    const songs = ((await response.json()) as { songs?: unknown } | null)?.songs;
    if (!Array.isArray(songs)) return null;
    return songs.map(asSungBefore).filter((song): song is SungBefore => song !== null);
  } catch {
    return null;
  }
}

export type RemoveNightResult = { ok: true; history: ShowHistory } | { ok: false; error: string };

/** Takes a night out of the room's history. The studio's own: a show sign-in is refused. */
export async function removePastNight(room: string, id: string): Promise<RemoveNightResult> {
  const fallback = 'That night could not be removed.';
  try {
    const response = await apiFetch(
      `/api/show/history/nights/${encodeURIComponent(id)}?${inRoom(room)}`,
      { method: 'DELETE' }
    );
    if (!response.ok) return { ok: false, error: await readApiError(response, fallback) };
    const history = parseShowHistory(await response.json());
    return history ? { ok: true, history } : { ok: false, error: fallback };
  } catch {
    return { ok: false, error: 'Could not reach the server. Try again in a moment.' };
  }
}

// --- In words -------------------------------------------------------------------------------

/** The day a night was, as a host says it: "Friday 27 November", with the year when it is
 *  not this one. */
export function nightDay(at: number, now: number = Date.now()): string {
  const day = new Date(at * 1000);
  const sameYear = day.getFullYear() === new Date(now).getFullYear();
  return day.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** The day without its weekday, for a line that is already long: "27 November". */
export function shortDay(at: number, now: number = Date.now()): string {
  const day = new Date(at * 1000);
  const sameYear = day.getFullYear() === new Date(now).getFullYear();
  return day.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** The time of day a song ended. */
export function songTime(at: number): string {
  return new Date(at * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "42 songs, 17 singers". */
export function nightCounts(night: Pick<PastNight, 'songs' | 'singers'>): string {
  return `${plural(night.songs, 'song')}, ${plural(night.singers, 'singer')}`;
}

const often = (times: number): string =>
  times <= 1 ? 'once' : times === 2 ? 'twice' : `${times} times`;

/** How often the room sang a song, and how many of its singers did: "Sung 9 times by 6
 *  singers", "Sung twice by one singer". */
export function mostSungNote(song: Pick<MostSung, 'times' | 'singers'>): string {
  const who = song.singers <= 1 ? 'one singer' : `${song.singers} singers`;
  return `Sung ${often(song.times)} by ${who}`;
}

/** How often and when: "Sung on 27 November", "Sung twice, last on 27 November". */
export function sungNote(song: Pick<SungBefore, 'times' | 'lastAt'>, now?: number): string {
  const when = song.lastAt ? shortDay(song.lastAt, now) : '';
  if (song.times <= 1) return when ? `Sung on ${when}` : 'Sung once';
  return when ? `Sung ${often(song.times)}, last on ${when}` : `Sung ${often(song.times)}`;
}
