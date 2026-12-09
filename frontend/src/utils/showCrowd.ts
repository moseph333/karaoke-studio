/**
 * What the room made of each song tonight: the cheers guests sent from their phones while it
 * was sung (`utils/showCheers`) and the score the applause meter gave it afterwards
 * (`utils/showApplause`).
 *
 * It is the host screen's own, like a shout-out: kept in this browser (so a reload does not
 * lose the night's count), never sent to the server, and emptied by "Start a new night".
 * Each song is written down with its singer's name and its title, not only the queue
 * entry's id, so the count outlasts the entry ("Clear finished").
 *
 * At the end of the night two honours come of it for the credits (`crowdHonours`): whose
 * song the phones cheered most, and whose got the loudest applause. Each is given only
 * where one song stands alone at the top.
 */

import type { StageCredits } from './stageLink';
import { roomKey } from './showRoom';
import { billedName, type ShowEntry } from './showQueue';

export const SHOW_CROWD_STORAGE_KEY = 'karaoke_show_crowd_v1';
/** As many songs as a long night has; older ones give way. */
export const CROWD_SONGS_MAX = 300;
/** Fewer cheers than this are no honour. */
export const HONOUR_CHEERS = 5;

export interface CrowdSong {
  /** The queue entry's id. */
  id: string;
  singer: string;
  song: string;
  /** Cheers from the room's phones while it was sung. */
  cheers: number;
  /** The applause meter's score, 0 to 100; null where the room was not measured. */
  applause: number | null;
}

/** A queue entry as the crowd's count names it: a library song with its artist, a video by
 *  its title (as the credits do). */
export function crowdSongOf(entry: ShowEntry): Pick<CrowdSong, 'id' | 'singer' | 'song'> {
  const { source } = entry;
  return {
    id: entry.id,
    singer: billedName(entry),
    song:
      source.kind === 'library' && source.artist
        ? `${source.title} · ${source.artist}`
        : source.title,
  };
}

function isCrowdSong(value: unknown): value is CrowdSong {
  if (!value || typeof value !== 'object') return false;
  const song = value as Partial<CrowdSong>;
  return (
    typeof song.id === 'string' &&
    typeof song.singer === 'string' &&
    typeof song.song === 'string' &&
    typeof song.cheers === 'number' &&
    Number.isFinite(song.cheers) &&
    (song.applause === null ||
      (typeof song.applause === 'number' && Number.isFinite(song.applause)))
  );
}

export function loadShowCrowd(): CrowdSong[] {
  try {
    const raw = window.localStorage.getItem(roomKey(SHOW_CROWD_STORAGE_KEY));
    const saved: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(saved) ? saved.filter(isCrowdSong).slice(-CROWD_SONGS_MAX) : [];
  } catch {
    return [];
  }
}

export function saveShowCrowd(crowd: CrowdSong[]): void {
  try {
    const key = roomKey(SHOW_CROWD_STORAGE_KEY);
    if (crowd.length > 0) window.localStorage.setItem(key, JSON.stringify(crowd));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage is full or blocked: the count lasts until the page is reloaded
  }
}

/** The crowd's count with `change` made to the song `of` an entry, which is written down
 *  first when it is new. */
function withSong(
  crowd: CrowdSong[],
  of: Pick<CrowdSong, 'id' | 'singer' | 'song'>,
  change: (song: CrowdSong) => CrowdSong
): CrowdSong[] {
  const known = crowd.some((song) => song.id === of.id);
  const all = known ? crowd : [...crowd, { ...of, cheers: 0, applause: null }];
  return all
    .map((song) =>
      song.id === of.id ? change({ ...song, singer: of.singer, song: of.song }) : song
    )
    .slice(-CROWD_SONGS_MAX);
}

/** The count with `cheers` more for the song on stage. */
export function withCheers(
  crowd: CrowdSong[],
  of: Pick<CrowdSong, 'id' | 'singer' | 'song'>,
  cheers: number
): CrowdSong[] {
  if (!Number.isFinite(cheers) || cheers <= 0) return crowd;
  return withSong(crowd, of, (song) => ({ ...song, cheers: song.cheers + Math.floor(cheers) }));
}

/** The count with the applause meter's score for a song that has just ended. A singer who
 *  goes again under the same entry keeps their loudest. */
export function withApplause(
  crowd: CrowdSong[],
  of: Pick<CrowdSong, 'id' | 'singer' | 'song'>,
  score: number
): CrowdSong[] {
  if (!Number.isFinite(score)) return crowd;
  const rounded = Math.min(100, Math.max(0, Math.round(score)));
  return withSong(crowd, of, (song) => ({
    ...song,
    applause: song.applause === null ? rounded : Math.max(song.applause, rounded),
  }));
}

/** How many cheers a song has had. */
export function cheersFor(crowd: CrowdSong[], id: string | null | undefined): number {
  return (id && crowd.find((song) => song.id === id)?.cheers) || 0;
}

/** The night's loudest applause so far, leaving one song out (the one being measured);
 *  null when no other has been measured. */
export function loudestApplause(crowd: CrowdSong[], except?: string): number | null {
  const scores = crowd
    .filter((song) => song.id !== except && song.applause !== null)
    .map((song) => song.applause as number);
  return scores.length > 0 ? Math.max(...scores) : null;
}

/** The one song at the top by `measure`, or null when two share it or none reaches `least`. */
function alone(
  crowd: CrowdSong[],
  measure: (song: CrowdSong) => number | null,
  least: number
): CrowdSong | null {
  let top: CrowdSong | null = null;
  let best = -Infinity;
  let shared = false;
  for (const song of crowd) {
    const value = measure(song);
    if (value === null || value < least) continue;
    if (value > best) {
      top = song;
      best = value;
      shared = false;
    } else if (value === best) {
      shared = true;
    }
  }
  return shared ? null : top;
}

/** The honours the crowd gives at the end of the night, as the credits name them. The
 *  loudest applause is an honour only among two songs measured or more. */
export function crowdHonours(crowd: CrowdSong[]): StageCredits['honours'] {
  const honours: StageCredits['honours'] = [];
  const cheered = alone(crowd, (song) => song.cheers, HONOUR_CHEERS);
  if (cheered) {
    honours.push({ label: `Most cheered: ${cheered.cheers} cheers`, name: cheered.singer });
  }
  const measured = crowd.filter((song) => song.applause !== null).length;
  const loudest = measured > 1 ? alone(crowd, (song) => song.applause, 1) : null;
  if (loudest) {
    honours.push({ label: `Loudest applause: ${loudest.applause}`, name: loudest.singer });
  }
  return honours;
}
