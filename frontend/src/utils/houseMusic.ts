/**
 * A venue's house music: the songs the room hears while nobody is singing
 * (`/api/show/music`, a list per room; `services/show_music.py`).
 *
 * The host keeps the list on the host screen (`show/ShowHouseMusic`), and the host screen
 * plays it (`hooks/useHouseMusic`): before the first singer, between singers and after the
 * last one. The server keeps a copy of each song's sound, all at one loudness. This module
 * is the list as the host screen reads and changes it, and the rules of playing it, which
 * are plain functions so they can be tested without a player:
 *
 * - **When it sounds** (`houseWanted`): while it is switched on and nobody is on stage. A
 *   singer who is called, counted in or singing has the room; one whose video is still
 *   being copied has not started, and the music stays until they do.
 * - **How it comes and goes** (`fadeLevel`): it comes up a moment after a song ends
 *   (`HOUSE_APPLAUSE_MS`, the applause is the singer's), goes down under a count-in, and is
 *   paused once silent, so it picks up where it left off.
 * - **What plays next** (`nextHouseTrack`): a song the room has not heard since the list
 *   last went round, never the closing song, which waits for the credits, and never a song
 *   somebody is about to sing (`sungSoon`).
 *
 * A room also keeps **walk-up songs**, one a singer (`walkUps`, `walkUpFor`): the host
 * picks the song a singer comes up to the microphone to, and "Call up" plays it, in place
 * of the house music, until their song is started.
 */

import { apiFetch, readApiError } from '../api';
import { singerKey } from './showQueue';
import { roomKey } from './showRoom';
import { WALK_ON_MS } from './showWalkOn';
import type { RequestBody } from '../apiSchema';

export type HouseTrackStatus = 'ready' | 'fetching' | 'failed' | 'missing';

/** A song of the room's list, and where the server's copy of it stands. */
export interface HouseTrack {
  id: string;
  title: string;
  artist: string;
  /** Seconds, or null when the catalog gave none. */
  duration: number | null;
  status: HouseTrackStatus;
  /** How far a fetch has got, 0 to 100. */
  progress: number;
  /** Why the last fetch failed. */
  error: string | null;
  /** Where the copy plays from, once it is `ready`. */
  url: string | null;
}

/** The song a singer walks up to: a song like those of the list, kept under their name. */
export interface WalkUp extends HouseTrack {
  singer: string;
}

export interface HouseMusic {
  tracks: HouseTrack[];
  /** The singers' walk-up songs, one a singer, in the order they were chosen. */
  walkUps: WalkUp[];
  /** The id of the song played when the credits roll, or null. */
  closing: string | null;
  /** How many songs a list takes. */
  limit: number;
  /** Whether this server keeps copies at all: without them there is no house music. */
  downloads: boolean;
}

/** A song a search found, as a music catalog names it. */
export interface HouseSong {
  title: string;
  artist: string;
  album: string;
  year: number | null;
  duration: number | null;
  explicit: boolean;
  /** The room's list has it already. */
  listed: boolean;
}

export const NO_HOUSE_MUSIC: HouseMusic = {
  tracks: [],
  walkUps: [],
  closing: null,
  limit: 200,
  downloads: true,
};

/** After a song ends the music waits this long: the applause is the singer's. */
export const HOUSE_APPLAUSE_MS = 3000;
/** How long the music takes to come up. */
export const HOUSE_FADE_IN_MS = 2500;
/** How long it takes to go down when a song starts with no count. */
export const HOUSE_FADE_OUT_MS = 800;
/** Under a count-in it is gone a little before the count ends. */
export const HOUSE_COUNT_FADE_MS = WALK_ON_MS - 500;
/** A list that has songs being fetched is read again this often. */
export const HOUSE_POLL_MS = 3000;
export const HOUSE_DEFAULT_VOLUME = 0.5;
/** A walk-up song comes up fast: the singer is on their way. */
export const WALK_UP_FADE_IN_MS = 400;

// --- Reading the server's answers ---------------------------------------------------------

const STATUSES: readonly HouseTrackStatus[] = ['ready', 'fetching', 'failed', 'missing'];

function asTrack(value: unknown): HouseTrack | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.title !== 'string' || !raw.title.trim()) return null;
  const status = STATUSES.find((known) => known === raw.status) ?? 'missing';
  const url = typeof raw.url === 'string' && raw.url ? raw.url : null;
  return {
    id: raw.id,
    title: raw.title,
    artist: typeof raw.artist === 'string' ? raw.artist : '',
    duration: typeof raw.duration === 'number' && raw.duration > 0 ? raw.duration : null,
    // A copy with nowhere to play from is not one the player can use
    status: status === 'ready' && !url ? 'missing' : status,
    progress: typeof raw.progress === 'number' ? Math.min(100, Math.max(0, raw.progress)) : 0,
    error: typeof raw.error === 'string' && raw.error ? raw.error : null,
    url,
  };
}

function asWalkUp(value: unknown): WalkUp | null {
  const track = asTrack(value);
  const singer = (value as { singer?: unknown } | null)?.singer;
  return track && typeof singer === 'string' && singer.trim() ? { ...track, singer } : null;
}

/** The list in a response's body, or null when it is not one. */
export function parseHouseMusic(body: unknown): HouseMusic | null {
  const raw = body as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tracks)) return null;
  const tracks = raw.tracks.map(asTrack).filter((track): track is HouseTrack => track !== null);
  const closing = typeof raw.closing === 'string' ? raw.closing : null;
  const chosen = Array.isArray(raw.walkups) ? raw.walkups : [];
  return {
    tracks,
    walkUps: chosen.map(asWalkUp).filter((walkUp): walkUp is WalkUp => walkUp !== null),
    closing: closing && tracks.some((track) => track.id === closing) ? closing : null,
    limit: typeof raw.limit === 'number' && raw.limit > 0 ? raw.limit : NO_HOUSE_MUSIC.limit,
    downloads: raw.downloads !== false,
  };
}

function asSong(value: unknown): HouseSong | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.title !== 'string' || !raw.title.trim()) return null;
  return {
    title: raw.title,
    artist: typeof raw.artist === 'string' ? raw.artist : '',
    album: typeof raw.album === 'string' ? raw.album : '',
    year: typeof raw.year === 'number' ? raw.year : null,
    duration: typeof raw.duration === 'number' && raw.duration > 0 ? raw.duration : null,
    explicit: raw.explicit === true,
    listed: raw.listed === true,
  };
}

/** A pasted playlist: its name, and whether it may hold songs past the ones listed. */
export interface HousePlaylist {
  name: string;
  more: boolean;
}

export type HouseMusicResult = { ok: true; music: HouseMusic } | { ok: false; error: string };
export type HouseSearchResult =
  /** `answered` is false when no music catalog could be asked. `playlist` is set when the
   *  typed text was a playlist's link: the songs are then that playlist's, in its order. */
  | { ok: true; songs: HouseSong[]; answered: boolean; playlist: HousePlaylist | null }
  | { ok: false; error: string };
export type HouseAddAllResult =
  /** How many songs were added, how many the list had already, how many did not fit. */
  | { ok: true; music: HouseMusic; added: number; already: number; leftOut: number }
  | { ok: false; error: string };

const UNREACHABLE = 'Could not reach the server. Try again in a moment.';

async function answer(response: Response, fallback: string): Promise<HouseMusicResult> {
  if (!response.ok) return { ok: false, error: await readApiError(response, fallback) };
  const music = parseHouseMusic(await response.json());
  return music ? { ok: true, music } : { ok: false, error: fallback };
}

const inRoom = (room: string) => `room=${encodeURIComponent(room)}`;
const JSON_HEADERS = { 'Content-Type': 'application/json' };

/** The room's list, or null when the server did not give one. */
export async function fetchHouseMusic(room: string): Promise<HouseMusic | null> {
  try {
    const response = await apiFetch(`/api/show/music?${inRoom(room)}`);
    if (!response.ok) return null;
    return parseHouseMusic(await response.json());
  } catch {
    return null;
  }
}

/** Songs for the typed words, to add to the room's list. */
export async function searchHouseMusic(room: string, query: string): Promise<HouseSearchResult> {
  const fallback = 'The search did not answer. Try again in a moment.';
  try {
    const response = await apiFetch('/api/show/music/search', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ room, query } satisfies RequestBody<'/api/show/music/search', 'post'>),
    });
    if (!response.ok) return { ok: false, error: await readApiError(response, fallback) };
    const body = (await response.json()) as {
      results?: unknown;
      sources?: unknown;
      playlist?: { name?: unknown; more?: unknown } | null;
    } | null;
    const results = Array.isArray(body?.results) ? body.results : [];
    const playlist = body?.playlist;
    return {
      ok: true,
      songs: results.map(asSong).filter((song): song is HouseSong => song !== null),
      answered: Array.isArray(body?.sources) && body.sources.length > 0,
      playlist:
        playlist && typeof playlist === 'object'
          ? {
              name: typeof playlist.name === 'string' && playlist.name ? playlist.name : 'Playlist',
              more: playlist.more === true,
            }
          : null,
    };
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Puts a song on the room's list; the server starts looking for its recording. */
export async function addHouseMusic(
  room: string,
  song: Pick<HouseSong, 'title' | 'artist' | 'duration'>
): Promise<HouseMusicResult> {
  try {
    const response = await apiFetch('/api/show/music', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        room,
        title: song.title,
        artist: song.artist,
        ...(song.duration ? { duration: song.duration } : {}),
      } satisfies RequestBody<'/api/show/music', 'post'>),
    });
    return await answer(response, 'That song could not be added.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Puts a playlist's songs on the room's list in one go; the server fetches them in turn. */
export async function addAllHouseMusic(
  room: string,
  songs: Pick<HouseSong, 'title' | 'artist' | 'duration'>[]
): Promise<HouseAddAllResult> {
  const fallback = 'Those songs could not be added.';
  try {
    const response = await apiFetch('/api/show/music/all', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        room,
        songs: songs.map((song) => ({
          title: song.title,
          artist: song.artist,
          ...(song.duration ? { duration: song.duration } : {}),
        })),
      } satisfies RequestBody<'/api/show/music/all', 'post'>),
    });
    if (!response.ok) return { ok: false, error: await readApiError(response, fallback) };
    const body = (await response.json()) as Record<string, unknown> | null;
    const music = parseHouseMusic(body);
    if (!music) return { ok: false, error: fallback };
    const count = (value: unknown) => (typeof value === 'number' && value > 0 ? value : 0);
    return {
      ok: true,
      music,
      added: count(body?.added),
      already: count(body?.already),
      leftOut: count(body?.left_out),
    };
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Takes a song off the room's list. */
export async function removeHouseMusic(room: string, id: string): Promise<HouseMusicResult> {
  try {
    const response = await apiFetch(`/api/show/music/${encodeURIComponent(id)}?${inRoom(room)}`, {
      method: 'DELETE',
    });
    return await answer(response, 'That song could not be removed.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Has the server look for a song's recording again. */
export async function fetchHouseTrackAgain(room: string, id: string): Promise<HouseMusicResult> {
  try {
    const response = await apiFetch(
      `/api/show/music/${encodeURIComponent(id)}/fetch?${inRoom(room)}`,
      { method: 'POST' }
    );
    return await answer(response, 'That song could not be fetched.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Turns down the recording a song has (the wrong version) and has the server find another. */
export async function findAnotherHouseTrack(room: string, id: string): Promise<HouseMusicResult> {
  try {
    const response = await apiFetch(
      `/api/show/music/${encodeURIComponent(id)}/another?${inRoom(room)}`,
      { method: 'POST' }
    );
    return await answer(response, 'Another recording could not be looked for.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Makes a song the singer's walk-up song, in place of the one they had. */
export async function setWalkUp(
  room: string,
  singer: string,
  song: Pick<HouseSong, 'title' | 'artist' | 'duration'>
): Promise<HouseMusicResult> {
  try {
    const response = await apiFetch('/api/show/music/walkups', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        room,
        singer,
        title: song.title,
        artist: song.artist,
        ...(song.duration ? { duration: song.duration } : {}),
      } satisfies RequestBody<'/api/show/music/walkups', 'put'>),
    });
    return await answer(response, 'That walk-up song could not be saved.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Leaves a singer without a walk-up song. */
export async function removeWalkUp(room: string, id: string): Promise<HouseMusicResult> {
  try {
    const response = await apiFetch(
      `/api/show/music/walkups/${encodeURIComponent(id)}?${inRoom(room)}`,
      { method: 'DELETE' }
    );
    return await answer(response, 'That walk-up song could not be removed.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Chooses the song the credits roll to; null for none. */
export async function setHouseClosing(room: string, id: string | null): Promise<HouseMusicResult> {
  try {
    const response = await apiFetch('/api/show/music/closing', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ room, track: id } satisfies RequestBody<
        '/api/show/music/closing',
        'put'
      >),
    });
    return await answer(response, 'That could not be saved.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

// --- What the host chose, kept in this browser ----------------------------------------------

export const HOUSE_MUSIC_STORAGE_KEY = 'karaoke_show_house_music_v1';

export interface HouseChoice {
  /** Whether the music plays at all. */
  on: boolean;
  /** Its volume, 0 to 1, apart from the volume of the songs people sing. */
  volume: number;
}

export function cleanHouseVolume(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : HOUSE_DEFAULT_VOLUME;
}

/** On, at the default volume, until the host says otherwise. */
export function loadHouseChoice(): HouseChoice {
  try {
    const raw = window.localStorage.getItem(roomKey(HOUSE_MUSIC_STORAGE_KEY));
    const saved: unknown = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved !== 'object') return { on: true, volume: HOUSE_DEFAULT_VOLUME };
    const { on, volume } = saved as { on?: unknown; volume?: unknown };
    return { on: on !== false, volume: cleanHouseVolume(volume) };
  } catch {
    return { on: true, volume: HOUSE_DEFAULT_VOLUME };
  }
}

export function saveHouseChoice(choice: HouseChoice): void {
  try {
    window.localStorage.setItem(roomKey(HOUSE_MUSIC_STORAGE_KEY), JSON.stringify(choice));
  } catch {
    // Storage is full or blocked: the choice lasts until the page is reloaded
  }
}

// --- The rules of playing it ----------------------------------------------------------------

export interface HouseMoment {
  /** The host has the music switched on. */
  on: boolean;
  /** Somebody is on stage: called, counted in, singing or paused. */
  onStage: boolean;
  /** The song on stage has not started and cannot yet: its video is being copied. */
  waitingForSong: boolean;
  /** A singer's walk-up song has the room. */
  walkingUp?: boolean;
}

/** Whether the room should hear the house music now. */
export function houseWanted({ on, onStage, waitingForSong, walkingUp }: HouseMoment): boolean {
  return on && !walkingUp && (!onStage || waitingForSong);
}

/** The walk-up song of the singer with that name (capitals and spacing aside), or null. */
export function walkUpFor(walkUps: readonly WalkUp[], singer: string): WalkUp | null {
  const key = singerKey(singer);
  if (!key) return null;
  return walkUps.find((walkUp) => singerKey(walkUp.singer) === key) ?? null;
}

/** The walk-up song a queue entry comes up to: its singer's, or for a duet or a group the
 *  song of the first of them who has one. */
export function walkUpOf(
  walkUps: readonly WalkUp[],
  entry: { singer: string; partners?: readonly string[] }
): WalkUp | null {
  for (const name of [entry.singer, ...(entry.partners ?? [])]) {
    const song = walkUpFor(walkUps, name);
    if (song) return song;
  }
  return null;
}

export interface HouseFade {
  from: number;
  to: number;
  /** When it began, on the clock `fadeLevel` is asked with. */
  startedAt: number;
  ms: number;
}

/** How loud a fade is at `now`, between 0 and 1: a straight line from `from` to `to`. */
export function fadeLevel(fade: HouseFade, now: number): number {
  if (fade.ms <= 0 || now >= fade.startedAt + fade.ms) return fade.to;
  const along = Math.max(0, now - fade.startedAt) / fade.ms;
  return fade.from + (fade.to - fade.from) * along;
}

/** Lower case, no accents, and nothing but letters and digits between single spaces. */
function folded(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function hasWords(text: string, words: string): boolean {
  return words !== '' && ` ${text} `.includes(` ${words} `);
}

/** What a queue entry says of its song, for `sungSoon`: a library song's title and artist,
 *  a karaoke video's title ("Fleetwood Mac - Dreams (Karaoke Version)") and channel. */
export interface SongToSing {
  title: string;
  artist: string;
}

/**
 * Whether one of the songs people are about to sing is this track: hearing the record just
 * before somebody sings it takes the song from them.
 *
 * A title of two words or more is enough, whoever recorded it ("Wagon Wheel"). A title of
 * one word also needs the artist named beside it: "Dreams" by Fleetwood Mac is not
 * "Sweet Dreams", and not the Cranberries' "Dreams" either.
 */
export function sungSoon(
  track: Pick<HouseTrack, 'title' | 'artist'>,
  songs: SongToSing[]
): boolean {
  const title = folded(track.title);
  if (!title) return false;
  const artist = folded(track.artist);
  const oneWord = !title.includes(' ');
  return songs.some((song) => {
    const said = folded(song.title);
    if (!hasWords(said, title)) return false;
    if (!oneWord) return true;
    return said === title || hasWords(`${said} ${folded(song.artist)}`, artist);
  });
}

export interface HousePick {
  tracks: HouseTrack[];
  /** The closing song's id: it is kept for the credits. */
  closing: string | null;
  /** The ids played since the list last went round, the latest last. */
  heard: readonly string[];
  /** The songs people are about to sing. */
  songs?: SongToSing[];
  /** 0 to 1, `Math.random` unless a test says otherwise. */
  random?: () => number;
}

/**
 * The song to play next, or null when the list has none that can play. One the room has not
 * heard this time round; once every song has been heard the list goes round again, starting
 * with anything but the song that just played. A song somebody is about to sing is passed
 * over unless nothing else is left, and the closing song plays only when it is the whole list.
 */
export function nextHouseTrack({
  tracks,
  closing,
  heard,
  songs = [],
  random = Math.random,
}: HousePick): HouseTrack | null {
  const ready = tracks.filter((track) => track.status === 'ready' && track.url);
  if (ready.length === 0) return null;
  const rotation = ready.filter((track) => track.id !== closing);
  const pool = rotation.length > 0 ? rotation : ready;
  const free = pool.filter((track) => !sungSoon(track, songs));
  const from = free.length > 0 ? free : pool;
  const last = heard[heard.length - 1];
  const fresh = from.filter((track) => !heard.includes(track.id));
  const again = from.filter((track) => track.id !== last);
  const choices = fresh.length > 0 ? fresh : again.length > 0 ? again : from;
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
}

/** `heard` with a song added: the list starts again once every ready song is on it. */
export function heardAfter(
  heard: readonly string[],
  played: string,
  tracks: HouseTrack[]
): string[] {
  const next = [...heard.filter((id) => id !== played), played];
  const ready = tracks.filter((track) => track.status === 'ready');
  return ready.every((track) => next.includes(track.id)) ? [played] : next;
}

/** "3:45", or "" for a length nobody knows. */
export function houseLength(duration: number | null): string {
  if (!duration) return '';
  const seconds = Math.round(duration);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
