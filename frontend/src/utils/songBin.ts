/**
 * The bin: deleted songs the server still keeps (`GET /api/admin/bin`, `services/song_bin.py`).
 * A finished song that is deleted leaves the library at once and stays in the bin for a
 * week, where the owner can put it back from the Server stats page.
 */

export interface BinnedSong {
  /** The bin's name for it: what a restore or a delete for good is asked with. */
  entry: string;
  id: string;
  title: string;
  artist: string;
  madeBy: string;
  deletedBy: string;
  /** Seconds since the epoch. */
  deletedAt: number;
  /** Seconds until the server removes it for good. */
  secondsLeft: number;
  bytes: number;
}

export interface SongBin {
  /** How many days a deleted song is kept; 0 when the bin is switched off. */
  keepDays: number;
  songs: BinnedSong[];
  bytes: number;
}

/** Fired on `window` when the library changed behind the list on screen (a song restored). */
export const LIBRARY_CHANGED_EVENT = 'karaoke_library_changed';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const amount = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

/** The bin as the server answered it, or null for anything else (an older server). */
export function asSongBin(value: unknown): SongBin | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as { keep_days?: unknown; songs?: unknown; bytes?: unknown };
  if (typeof data.keep_days !== 'number' || !Array.isArray(data.songs)) return null;
  const songs: BinnedSong[] = [];
  for (const item of data.songs as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const song = item as Record<string, unknown>;
    if (!text(song.entry)) continue;
    songs.push({
      entry: text(song.entry),
      id: text(song.id),
      title: text(song.title),
      artist: text(song.artist),
      madeBy: text(song.made_by),
      deletedBy: text(song.deleted_by),
      deletedAt: amount(song.deleted_at),
      secondsLeft: amount(song.seconds_left),
      bytes: amount(song.bytes),
    });
  }
  return { keepDays: Math.max(0, Math.round(data.keep_days)), songs, bytes: amount(data.bytes) };
}

const HOUR = 3600;
const DAY = 24 * HOUR;

/** How long a song still has: "6 days", "1 day", "5 hours", "under an hour". */
export function binTimeLeft(seconds: number): string {
  if (seconds >= 1.5 * DAY) return `${Math.round(seconds / DAY)} days`;
  if (seconds >= DAY) return '1 day';
  if (seconds >= 1.5 * HOUR) return `${Math.round(seconds / HOUR)} hours`;
  if (seconds >= HOUR) return '1 hour';
  return 'under an hour';
}

/** What a song is called in a sentence: its title, else "this song". */
export const binSongName = (song: Pick<BinnedSong, 'title'>): string =>
  song.title.trim() ? `“${song.title.trim()}”` : 'this song';

/** "7 days", "1 day". */
export const keepDaysWords = (days: number): string => (days === 1 ? '1 day' : `${days} days`);
