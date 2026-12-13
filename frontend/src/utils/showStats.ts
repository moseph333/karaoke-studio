/**
 * A venue's numbers as the server counts them (`GET /api/show/stats`,
 * `services/show_stats.py`): what a room's shows have sung over a stretch of nights.
 *
 * A song counts once its singer has finished it. A night is a day that starts at six in the
 * morning by this browser's clock, which the request carries, so a show that runs past
 * midnight is one night.
 */

import { apiFetch, readApiError } from '../api';
import { clockMinutes } from './statsFormat';

/** A song that was sung, with how often. */
export interface SungSong {
  title: string;
  /** The song's artist; for a karaoke video the channel that uploaded it. */
  artist: string;
  /** `library`: the venue's own song. `youtube`: a karaoke video. `song`: every video of
   *  one recording, counted together. */
  source: 'library' | 'youtube' | 'song';
  count: number;
  singers: number;
}

export interface SungSinger {
  singer: string;
  songs: number;
  nights: number;
}

/** A song the room loved while it was sung (`POST /api/show/loves`), with how many people
 *  did. Nobody's name but the singer's comes with it. */
export interface LovedSong {
  /** Who sang it: a duet or a group by all its names. */
  singer: string;
  title: string;
  /** The song's artist; for a karaoke video the channel that uploaded it. */
  artist: string;
  source: 'library' | 'youtube';
  loves: number;
  /** When it was sung, in seconds since 1970. */
  sung_at: number;
}

export interface SungNight {
  /** The night's date, "2025-12-05". */
  day: string;
  /** The name the night ended under. */
  name: string;
  songs: number;
  singers: number;
  from_phones: number;
}

export interface ShowStats {
  /** How many nights back the numbers go, tonight included; 0 is everything counted. */
  days: number;
  /** When the first song was counted here, in seconds since 1970; null when none was. */
  since: number | null;
  songs: number;
  singers: number;
  nights: number;
  from_phones: number;
  library: number;
  videos: number;
  top_songs: SungSong[];
  top_singers: SungSinger[];
  /** The songs loved most, the most loved first; empty where nobody loved one, and from a
   *  server from before loves. */
  top_loved: LovedSong[];
  by_night: SungNight[];
}

/** The stretches the page offers, in nights back from tonight; 0 is everything. */
export const STAT_STRETCHES = [
  { value: '1', label: 'Tonight' },
  { value: '7', label: '7 nights' },
  { value: '30', label: '30 nights' },
  { value: '0', label: 'All' },
] as const;

export type StatStretch = (typeof STAT_STRETCHES)[number]['value'];

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function rows<T>(value: unknown, read: (item: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const found: T[] = [];
  for (const item of value as unknown[]) {
    const row = item && typeof item === 'object' ? read(item as Record<string, unknown>) : null;
    if (row) found.push(row);
  }
  return found;
}

/** The server's answer as the page reads it; null for anything that is not one. */
export function parseShowStats(body: unknown): ShowStats | null {
  if (!body || typeof body !== 'object') return null;
  const data = body as Record<string, unknown>;
  if (typeof data.songs !== 'number' || !Array.isArray(data.top_songs)) return null;
  return {
    days: count(data.days),
    since: count(data.since) || null,
    songs: count(data.songs),
    singers: count(data.singers),
    nights: count(data.nights),
    from_phones: count(data.from_phones),
    library: count(data.library),
    videos: count(data.videos),
    top_songs: rows(data.top_songs, (item) =>
      text(item.title)
        ? {
            title: text(item.title),
            artist: text(item.artist),
            source: item.source === 'library' || item.source === 'song' ? item.source : 'youtube',
            count: count(item.count),
            singers: count(item.singers),
          }
        : null
    ),
    top_singers: rows(data.top_singers, (item) =>
      text(item.singer)
        ? { singer: text(item.singer), songs: count(item.songs), nights: count(item.nights) }
        : null
    ),
    top_loved: rows(data.top_loved, (item) =>
      text(item.title) && count(item.loves)
        ? {
            singer: text(item.singer),
            title: text(item.title),
            artist: text(item.artist),
            source: item.source === 'library' ? 'library' : 'youtube',
            loves: count(item.loves),
            sung_at: count(item.sung_at),
          }
        : null
    ),
    by_night: rows(data.by_night, (item) =>
      text(item.day)
        ? {
            day: text(item.day),
            name: text(item.name),
            songs: count(item.songs),
            singers: count(item.singers),
            from_phones: count(item.from_phones),
          }
        : null
    ),
  };
}

export type ShowStatsResult = { ok: true; stats: ShowStats } | { ok: false; error: string };

const NOT_READ = 'The numbers could not be read.';

/** The room's numbers over a stretch of nights. */
export async function fetchShowStats(room: string, stretch: StatStretch): Promise<ShowStatsResult> {
  const query = new URLSearchParams({ room, days: stretch, tz: String(clockMinutes()) });
  try {
    const response = await apiFetch(`/api/show/stats?${query.toString()}`);
    if (!response.ok) return { ok: false, error: await readApiError(response, NOT_READ) };
    const stats = parseShowStats(await response.json());
    return stats ? { ok: true, stats } : { ok: false, error: NOT_READ };
  } catch {
    return { ok: false, error: 'Could not reach the server. Try again in a moment.' };
  }
}
