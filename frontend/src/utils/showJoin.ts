/**
 * Signing up for a song from a phone: the address in the venue's QR, and what a guest's page
 * asks the server (`/?join=CODE`).
 *
 * The code is all a guest holds. It is sent in `X-Join-Code` and opens the line, the song
 * lists and a sign-up, nothing of the studio. A sign-up does not join the queue by itself:
 * the host screen collects it and the host adds it, once the singer has handed over their
 * ticket where the venue uses them. A guest takes a song of their own back (`takeBack`): one
 * that is in the queue leaves it when the host screen has taken it off, and is `leaving`
 * until then. A song nobody could find is asked for (`askForSong`), for another night.
 * A song of their own is also sung to another song in the place it holds (`changeSong`) or
 * moved one place back, behind the next singer (`goLater`): the host screen does both to
 * its queue within seconds, and the line says so until it has (`changing`, `later`). While
 * the show is moving, the phone's own songs come with a rough `wait` (`utils/showWait`).
 * Songs to pick without a search (`readSungHere`): the ones this phone signed up for and
 * sang here before, and the ones this room sings most. Nobody's name comes with either, and
 * a phone is shown its own sign-ups only, never what somebody else sang.
 * Tonight's songs of one singer (`readSetlist`), for the picture the phone makes of them
 * (`utils/setlist`): this phone's own, and a paper slip's by the name the host called.
 * What the venue does not take (its do-not-play list, `utils/showBlocklist`) a guest is
 * never offered: a search says what it ran into (`GuestSearch.blocked`), and a sign-up or
 * a request for one is refused in words.
 * While somebody sings and the host screen shows cheers (`ShowLine.cheers`), a phone sends
 * the shapes its owner tapped (`sendCheers`, `utils/showCheers`); no name goes with them.
 * A guest loves the song somebody else is singing (`loveSong`), and finds it again in the
 * list of songs their phone loved (`readLoved`), tonight's and other nights', where a love
 * is taken back too (`takeLoveBack`). The singer is told how many people loved their song
 * (`LineEntry.loves`, and `loves` in their setlist), never who.
 */

import { ConnectionError, noteAnswer, noteNoAnswer } from './connection';
import { formatApiDetail } from '../api';
import type { ShowSource } from './showQueue';
import { parseBlockedNotes, type BlockedNote } from './showBlocklist';
import { parseSetlist, type Setlist } from './setlist';
import type { Cheers } from './showCheers';
import { asSource } from './showHistory';
import { cleanShowTheme } from './showThemes';
import { asVideoResults, type ShowVideoResult } from './showVideos';
import type { RequestBody } from '../apiSchema';

export {
  JOIN_PARAM,
  SLIPS_PARAM,
  joinCode,
  joinUrl,
  joinUrlParts,
  joinUrlShown,
  slipsCode,
  slipsUrl,
} from './joinLink';

export const JOIN_NAME_STORAGE_KEY = 'karaoke_join_name';
export const JOIN_DEVICE_STORAGE_KEY = 'karaoke_join_device';

let memoryDevice: string | null = null;

/** This phone's name to the server: how its own sign-ups are told from other people's. It
 *  says nothing about the phone or its owner. */
export function joinDevice(): string {
  try {
    const stored = localStorage.getItem(JOIN_DEVICE_STORAGE_KEY);
    if (stored && stored.length >= 8) return stored;
  } catch {
    // Falls through to a name for this page
  }
  if (!memoryDevice) {
    memoryDevice = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  }
  try {
    localStorage.setItem(JOIN_DEVICE_STORAGE_KEY, memoryDevice);
  } catch {
    // Kept for this page
  }
  return memoryDevice;
}

/** A name for one sign-up, made when its song is picked and sent with every try at it. A
 *  phone on a venue's wifi can lose the answer to a sign-up that went through: asked for
 *  again under the same name, the venue answers the sign-up it already has. */
export function signUpRequest(): string {
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export function loadJoinName(): string {
  try {
    return localStorage.getItem(JOIN_NAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveJoinName(name: string): void {
  try {
    localStorage.setItem(JOIN_NAME_STORAGE_KEY, name);
  } catch {
    // Typed again next time
  }
}

export interface LineEntry {
  singer: string;
  title: string;
  /** This phone signed up for it. Of the song on stage too: its singer is told they are
   *  on, and is not asked to cheer for themselves. */
  yours?: boolean;
  /** What this phone's own song is taken back by; nobody else's has one. */
  id?: string;
  /** Taken back, and still in the queue until the host screen has taken it off. */
  leaving?: boolean;
  /** The song this one is sung to instead, asked for from this phone, until the host
   *  screen has changed it. */
  changing?: string;
  /** It moves one place back, asked for from this phone, until the host screen has moved
   *  it. */
  later?: boolean;
  /** Roughly how many seconds until it is called, while the show is moving; only the
   *  phone's own songs have one. */
  wait?: number;
  /** Of this phone's own waiting song: its video is known not to play here (it only plays
   *  on YouTube itself, and the venue's server has no copy of it). */
  trouble?: boolean;
  /** The host has put its singer on hold: they were called and were not there. They keep
   *  their place, and the singers behind them are called meanwhile. */
  hold?: boolean;
  /** Of the song on stage: this phone loves it (`loveSong`). Never of the phone's own. */
  loved?: boolean;
  /** Of this phone's own song on stage: how many people love it, once somebody does. */
  loves?: number;
}

/** A song of this phone's that is no longer in the line, and not by its own doing. */
export interface GoneSong {
  title: string;
  /** `away`: the host did not add the sign-up. `off`: the host took it off the line.
   *  `skipped`: its turn came and the host skipped it. `new-night`: the host started a new
   *  night, which empties the line. */
  why: 'away' | 'off' | 'skipped' | 'new-night';
}

const GONE_WHYS: readonly GoneSong['why'][] = ['away', 'off', 'skipped', 'new-night'];

/** What a guest is told of a song the host did not keep: what happened, and what to do. */
export function goneWords(song: GoneSong): string {
  if (song.why === 'away') {
    return `The host did not add “${song.title}”. Ask them, or pick another song.`;
  }
  if (song.why === 'skipped') {
    return `Your turn for “${song.title}” came and the host skipped it. Tell the host if you still want to sing.`;
  }
  if (song.why === 'new-night') {
    return `The host started a new night, so “${song.title}” is no longer in the line. Sign up again to sing tonight.`;
  }
  return `The host took “${song.title}” off the line. Ask them, or sign up again.`;
}

/** The night as a guest sees it. */
export interface ShowLine {
  title: string;
  /** The night's theme (`utils/showThemes`), which the page wears; '' for none. */
  theme: string;
  open: boolean;
  /** A sign-up waits for the host to add it (the venue takes a ticket), rather than joining
   *  the line by itself. */
  held: boolean;
  hostOn: boolean;
  now: LineEntry | null;
  waiting: LineEntry[];
  /** This phone's sign-ups the host has not added yet. */
  pending: LineEntry[];
  /** How many songs a phone may have waiting. */
  limit: number;
  /** A first-timers night: the page asks whether it is the guest's first time singing here. */
  firstTimers: boolean;
  /** Last call: the seconds left to sign up for a new song as the venue last said, 0 once
   *  it has passed; null while the host has called none. */
  lastCall: number | null;
  /** How many songs of the queue have been sung: when it moves, a song has ended. */
  sung: number;
  /** Somebody is singing and the host screen shows cheers: a shape tapped now floats up
   *  the stage window. */
  cheers: boolean;
  /** The singing has begun: a song is on, or one was within the last minutes. */
  moving?: boolean;
  /** No host screen has been heard from for a while: a sign-up is kept, and nobody is
   *  there to add it yet. Steadier than `hostOn`, which a few missed heartbeats turn off. */
  hostAway?: boolean;
  /** Songs of this phone's that the host did not keep, until the phone signs up again:
   *  said in words, since a song that only vanishes reads as a fault of the page. */
  gone?: GoneSong[];
}

/** This phone's turn, when its song is the next to be sung or the one being sung. */
export interface YourTurn {
  /** `next`: after the singer who is on. `up`: nobody is on, and the stage is calling.
   *  `first`: nobody is on and nobody has sung yet (or not for a while), so the song is
   *  first in a line that is not moving: the host calls when the singing starts.
   *  `on`: this phone's song is the one on stage. */
  kind: 'next' | 'up' | 'first' | 'on';
  /** The song this phone signed up for. */
  song: string;
  /** Who is singing now, when somebody is. */
  after?: string;
  /** What tells this turn from another: the song's id where the line gives one. */
  key: string;
}

/** How many singers are called before a waiting song: the ones ahead of it who are not on
 *  hold. 0 is the next to sing. */
export function calledAhead(line: ShowLine, entry: LineEntry): number {
  const at = line.waiting.indexOf(entry);
  return line.waiting.slice(0, Math.max(at, 0)).filter((ahead) => !ahead.hold).length;
}

/** Whether this phone's song is on stage or the next to be sung, and how near that is. A song being
 *  taken back has no turn, and nor has one whose singer is on hold: the next is the first
 *  singer who is not. */
export function yourTurn(line: ShowLine | null): YourTurn | null {
  // On stage comes before anything waiting: a second song of theirs is not "next" yet
  if (line?.now?.yours) return { kind: 'on', song: line.now.title, key: `on:${line.now.title}` };
  const first = line?.waiting.find((entry) => !entry.hold);
  if (!line || !first?.yours || first.leaving) return null;
  const key = first.id ?? first.title;
  if (line.now) return { kind: 'next', song: first.title, after: line.now.singer, key };
  // Doors open and nobody singing yet: first in the line is not yet "head for the stage"
  return { kind: line.moving ? 'up' : 'first', song: first.title, key };
}

/** A karaoke video as a guest's search lists it: what the host screen is told of it. */
export type GuestVideo = ShowVideoResult;

/** What a guest's search found, and what of the venue's do-not-play list it ran into:
 *  videos of those are left out. */
export interface GuestSearch {
  videos: GuestVideo[];
  blocked: BlockedNote[];
}

export interface GuestSong {
  id: string;
  title: string;
  artist: string;
  duration?: number | null;
}

/** What went wrong, in words for the guest; `ended` when the code itself is not in use. */
export class JoinError extends Error {
  constructor(
    message: string,
    readonly ended = false
  ) {
    super(message);
  }
}

/** The venue's answer when the name typed is held tonight for somebody else: the phone asks
 *  whether that is the guest (`nameTakenQuestion`) instead of showing `message`. */
export class NameTakenError extends JoinError {
  constructor(
    message: string,
    readonly name: string
  ) {
    super(message);
  }
}

/** What the phone asks when `name` is already singing tonight. */
export const nameTakenQuestion = (name: string): string =>
  `${name} is already singing tonight, signed up from another phone or by the host. Is that you?`;

const AWAY = 'Cannot reach the venue’s server. Check your connection and try again.';
const SLOW =
  'The venue’s server is taking too long to answer. Check your connection and try again.';

/**
 * How long a guest's request may go unanswered. A bar's Wi-Fi drops requests without
 * refusing them, and a browser then waits for minutes: "Signing up" span that long, with
 * the button switched off and nothing to press. A search of YouTube through the server can
 * take several seconds, so the limit is well above that.
 */
export const GUEST_ANSWER_MS = 30_000;

async function ask<T>(code: string, path: string, init: RequestInit = {}): Promise<T> {
  const sentAt = performance.now();
  const limit = new AbortController();
  let tooSlow = false;
  const timer = setTimeout(() => {
    tooSlow = true;
    limit.abort();
  }, GUEST_ANSWER_MS);
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      signal: limit.signal,
      // No cookies: a guest's page holds no sign-in, and must not send a studio's
      credentials: 'omit',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        'X-Join-Code': code,
      },
    });
  } catch (err) {
    if (tooSlow) {
      noteNoAnswer();
      throw new JoinError(SLOW);
    }
    if (!(err instanceof TypeError)) throw err;
    noteNoAnswer();
    throw new JoinError(new ConnectionError(err).message || AWAY);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 502 || res.status === 504) noteNoAnswer();
  else noteAnswer(sentAt);
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return data as T;
  const detail = formatApiDetail((data as { detail?: unknown } | null)?.detail, AWAY);
  const taken = (data as { name_taken?: unknown } | null)?.name_taken;
  if (res.status === 409 && typeof taken === 'string' && taken) {
    throw new NameTakenError(detail, taken);
  }
  // 401: no code, or a studio that never opened sign-up. 403 on the line: the code is not
  // in use (any more)
  const ended = res.status === 401 || (res.status === 403 && path.startsWith('/api/show/line'));
  throw new JoinError(
    ended ? 'This sign-up code is not in use. Scan the code on the screen again.' : detail,
    ended
  );
}

export function asLine(raw: unknown): ShowLine {
  const value = (raw ?? {}) as Record<string, unknown>;
  const entries = (list: unknown): LineEntry[] =>
    Array.isArray(list)
      ? list
          .filter((item): item is LineEntry =>
            Boolean(item && typeof (item as LineEntry).singer === 'string')
          )
          .map((item) => ({
            singer: item.singer,
            title: String(item.title ?? ''),
            yours: item.yours === true,
            ...(typeof item.id === 'string' && item.id ? { id: item.id } : {}),
            ...(item.leaving === true ? { leaving: true } : {}),
            ...(typeof item.changing === 'string' && item.changing
              ? { changing: item.changing }
              : {}),
            ...(item.later === true ? { later: true } : {}),
            ...(item.hold === true ? { hold: true } : {}),
            ...(item.trouble === true ? { trouble: true } : {}),
            ...(typeof item.wait === 'number' && Number.isFinite(item.wait) && item.wait >= 0
              ? { wait: item.wait }
              : {}),
          }))
      : [];
  const now = value.now as LineEntry | null | undefined;
  return {
    title: typeof value.title === 'string' && value.title ? value.title : 'Karaoke night',
    theme: cleanShowTheme(value.theme),
    open: value.open === true,
    held: value.held !== false,
    hostOn: value.host_on === true,
    now:
      now && typeof now.singer === 'string'
        ? {
            singer: now.singer,
            title: String(now.title ?? ''),
            ...(now.yours === true ? { yours: true } : {}),
            ...(now.loved === true ? { loved: true } : {}),
            ...(typeof now.loves === 'number' && Number.isFinite(now.loves) && now.loves > 0
              ? { loves: Math.round(now.loves) }
              : {}),
          }
        : null,
    waiting: entries(value.waiting),
    pending: entries(value.pending),
    limit: typeof value.limit === 'number' ? value.limit : 3,
    firstTimers: value.first_timers === true,
    lastCall:
      typeof value.last_call === 'number' && Number.isFinite(value.last_call)
        ? Math.max(0, value.last_call)
        : null,
    sung: typeof value.sung === 'number' ? value.sung : 0,
    cheers: value.cheers === true,
    ...(value.moving === true ? { moving: true } : {}),
    ...(value.host_away === true ? { hostAway: true } : {}),
    gone: Array.isArray(value.gone)
      ? value.gone
          .filter(
            (item): item is GoneSong =>
              Boolean(item) &&
              typeof (item as GoneSong).title === 'string' &&
              GONE_WHYS.includes((item as GoneSong).why)
          )
          .map((item) => ({ title: item.title, why: item.why }))
      : [],
  };
}

export const KEPT_LINE_STORAGE_KEY = 'karaoke_join_line';
/** How long the phone shows a line it kept: a night's length, and gone before the next. */
export const KEPT_LINE_SEC = 6 * 3600;

/** Whether the line holds a song of this phone's: one waiting, or one the host has not
 *  added yet. */
const hasOwnSong = (line: ShowLine): boolean =>
  line.pending.length > 0 || line.waiting.some((entry) => entry.yours);

/** Keeps the line this phone last read under the venue's code, while a song of its own is
 *  in it; forgets the one kept once none is. A venue's code opens nothing after the host
 *  closes sign-up, so a page opened again then has only this to show its singer. */
export function keepLine(code: string, line: ShowLine, now: number = Date.now()): void {
  try {
    if (!hasOwnSong(line)) {
      localStorage.removeItem(KEPT_LINE_STORAGE_KEY);
      return;
    }
    // Written as the venue's server answers it, so that it is read back by `asLine`
    const answered = {
      ...line,
      host_on: line.hostOn,
      first_timers: line.firstTimers,
      last_call: line.lastCall,
    };
    localStorage.setItem(KEPT_LINE_STORAGE_KEY, JSON.stringify({ code, at: now, line: answered }));
  } catch {
    // Shown while the page is open
  }
}

/** The line kept for this code and when it was read, while it is recent enough to be
 *  tonight's and still holds a song of this phone's. Nothing in it is being followed: the
 *  show is not said to be on, and nothing in it can be cheered. */
export function keptLine(
  code: string,
  now: number = Date.now()
): { line: ShowLine; at: number } | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEPT_LINE_STORAGE_KEY) ?? 'null');
    const raw = (stored ?? {}) as { code?: unknown; at?: unknown; line?: unknown };
    if (raw.code !== code || typeof raw.at !== 'number' || !Number.isFinite(raw.at)) return null;
    if (raw.at > now || (now - raw.at) / 1000 >= KEPT_LINE_SEC) return null;
    const line = { ...asLine(raw.line), open: false, hostOn: false, cheers: false };
    return hasOwnSong(line) ? { line, at: raw.at } : null;
  } catch {
    return null;
  }
}

/** When a kept line was read, as the phone writes the time of day. */
export const lineReadAt = (at: number): string =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export async function readLine(code: string, device: string): Promise<ShowLine> {
  return asLine(await ask(code, `/api/show/line?device=${encodeURIComponent(device)}`));
}

/** Karaoke videos for the typed song; `more` asks for twice as many of them. */
export async function searchVideos(
  code: string,
  device: string,
  query: string,
  more = false
): Promise<GuestSearch> {
  const data = await ask<unknown>(code, '/api/show/search', {
    method: 'POST',
    body: JSON.stringify({ query, device, more } satisfies RequestBody<'/api/show/search', 'post'>),
  });
  return { videos: asVideoResults(data), blocked: parseBlockedNotes(data) };
}

export async function readSongs(code: string): Promise<GuestSong[]> {
  const data = await ask<{ songs?: GuestSong[] }>(code, '/api/show/songs');
  return Array.isArray(data?.songs) ? data.songs : [];
}

/** Leaves a sign-up for the host and answers the line as it now stands for this phone.
 *  `partners` are who sings it with them, for a duet or a group; `first` says it is the
 *  guest's first time singing here, on a first-timers night. `request` names this sign-up
 *  (`signUpRequest`): the same name on a second try signs the phone up once. `same` says
 *  the guest is the singer already under that name tonight. */
export async function signUp(
  code: string,
  device: string,
  singer: string,
  source: ShowSource,
  partners: readonly string[] = [],
  first = false,
  request = '',
  same = false
): Promise<ShowLine> {
  const data = await ask<{ line?: unknown }>(code, '/api/show/signups', {
    method: 'POST',
    body: JSON.stringify({
      singer,
      device,
      source,
      ...(partners.length > 0 ? { partners } : {}),
      ...(first ? { first: true } : {}),
      ...(request ? { request } : {}),
      ...(same ? { same: true } : {}),
    } satisfies RequestBody<'/api/show/signups', 'post'>),
  });
  return asLine(data?.line);
}

/** Takes back a song of this phone's own and answers the line as it now stands. */
export async function takeBack(code: string, device: string, id: string): Promise<ShowLine> {
  const data = await ask<{ line?: unknown }>(
    code,
    `/api/show/signups/${encodeURIComponent(id)}?device=${encodeURIComponent(device)}`,
    { method: 'DELETE' }
  );
  return asLine(data?.line);
}

/** Sings another song in the place a sign-up of this phone's own holds, and answers the
 *  line as it now stands: the song is `changing` there until the host screen has done it. */
export async function changeSong(
  code: string,
  device: string,
  id: string,
  source: ShowSource
): Promise<ShowLine> {
  const data = await ask<{ line?: unknown }>(code, `/api/show/signups/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ device, source } satisfies RequestBody<
      '/api/show/signups/{signup_id}',
      'put'
    >),
  });
  return asLine(data?.line);
}

/** Lets the singer behind go first: a song of this phone's own moves one place back, once
 *  the host screen has moved it. Answers the line as it now stands. */
export async function goLater(code: string, device: string, id: string): Promise<ShowLine> {
  const data = await ask<{ line?: unknown }>(
    code,
    `/api/show/signups/${encodeURIComponent(id)}/later`,
    {
      method: 'POST',
      body: JSON.stringify({ device } satisfies RequestBody<
        '/api/show/signups/{signup_id}/later',
        'post'
      >),
    }
  );
  return asLine(data?.line);
}

/** A song that was sung here before, ready to be picked. */
export interface SungHereSong {
  source: ShowSource;
  times: number;
  /** When it was last sung, in seconds since 1970; 0 where the venue does not say. */
  lastAt: number;
}

export interface SungHere {
  /** What this phone signed up for and sang, the one sung last first. */
  yours: SungHereSong[];
  /** What this room sings most, the most sung first, without the phone's own. */
  most: SungHereSong[];
}

export const NOTHING_SUNG_HERE: SungHere = { yours: [], most: [] };

function asSungHere(list: unknown): SungHereSong[] {
  if (!Array.isArray(list)) return [];
  return (list as Array<Record<string, unknown> | null>).flatMap((item) => {
    const source = asSource(item?.source);
    if (!source) return [];
    const number = (value: unknown) => (typeof value === 'number' && value > 0 ? value : 0);
    return [{ source, times: number(item?.times) || 1, lastAt: number(item?.last_at) }];
  });
}

/** The songs this phone sang here before and the ones the room sings most. A venue whose
 *  server is from before this names none. */
export async function readSungHere(code: string, device: string): Promise<SungHere> {
  const data = await ask<{ yours?: unknown; most?: unknown }>(
    code,
    `/api/show/sung-here?device=${encodeURIComponent(device)}`
  );
  return { yours: asSungHere(data?.yours), most: asSungHere(data?.most) };
}

/** What this singer sang tonight, in the order they sang it: the songs sung from this
 *  phone's sign-ups and, with `name`, the ones sung under the name the host called (a singer
 *  who signed up on a paper slip). A venue whose server is from before setlists has none. */
export async function readSetlist(code: string, device: string, name = ''): Promise<Setlist> {
  const asked = `device=${encodeURIComponent(device)}${name ? `&name=${encodeURIComponent(name)}` : ''}`;
  return parseSetlist(await ask<unknown>(code, `/api/show/setlist?${asked}`));
}

/** Sends the cheers tapped since the last send, for the singer who is on. Answers how many
 *  the venue took: none while its host screen is not showing them. */
export async function sendCheers(code: string, device: string, cheers: Cheers): Promise<number> {
  const data = await ask<{ taken?: unknown }>(code, '/api/show/cheers', {
    method: 'POST',
    body: JSON.stringify({ device, cheers } satisfies RequestBody<'/api/show/cheers', 'post'>),
  });
  return typeof data?.taken === 'number' && data.taken > 0 ? data.taken : 0;
}

/** A song asked for, as the venue kept it, and how many times it has been asked for. */
export interface AskedSong {
  song: string;
  count: number;
}

/** Asks the venue for a song that could not be found, for another night. */
export async function askForSong(
  code: string,
  device: string,
  song: string,
  singer: string
): Promise<AskedSong> {
  const data = await ask<{ song?: unknown; count?: unknown }>(code, '/api/show/guest-requests', {
    method: 'POST',
    body: JSON.stringify({ song, singer, device } satisfies RequestBody<
      '/api/show/guest-requests',
      'post'
    >),
  });
  return {
    song: typeof data?.song === 'string' && data.song ? data.song : song,
    count: typeof data?.count === 'number' && data.count > 0 ? data.count : 1,
  };
}

/** How many people loved a song, in words: "1 person", "3 people". */
export const peopleWords = (count: number): string =>
  count === 1 ? '1 person' : `${count} people`;

/** Loves the song on stage from this phone, or takes the love back (`loved` false), and
 *  answers the line as it now stands. Refused in words while nobody sings, and for the
 *  phone's own song. */
export async function loveSong(code: string, device: string, loved: boolean): Promise<ShowLine> {
  return asLine(
    await ask<unknown>(code, '/api/show/loves', {
      method: 'POST',
      body: JSON.stringify({ device, loved } satisfies RequestBody<'/api/show/loves', 'post'>),
    })
  );
}

/** A song this phone loved, once it was sung. */
export interface LovedSong {
  /** What the love is taken back by; not the song's place in the queue. */
  id: string;
  /** Who sang it: a duet or a group by all its names. */
  singer: string;
  title: string;
  /** A library song's artist; a karaoke video's channel. */
  artist: string;
  kind: 'library' | 'youtube';
  /** When it was sung, in seconds since 1970. */
  at: number;
  /** The name of the night it was sung on. */
  night: string;
}

function asLoved(body: unknown): LovedSong[] {
  const list = (body as { songs?: unknown } | null)?.songs;
  if (!Array.isArray(list)) return [];
  return (list as Array<Record<string, unknown> | null>).flatMap((item) => {
    const id = typeof item?.id === 'string' ? item.id : '';
    const title = typeof item?.title === 'string' ? item.title.trim() : '';
    if (!/^[0-9a-f]{16}$/.test(id) || !title) return [];
    const words = (value: unknown) => (typeof value === 'string' ? value : '');
    return [
      {
        id,
        singer: words(item?.singer),
        title,
        artist: words(item?.artist),
        kind: item?.kind === 'library' ? 'library' : 'youtube',
        at: typeof item?.at === 'number' && item.at > 0 ? item.at : 0,
        night: words(item?.night),
      },
    ];
  });
}

/** The songs this phone loved, once they were sung, the one sung last first. A venue whose
 *  server is from before loves answers none. */
export async function readLoved(code: string, device: string): Promise<LovedSong[]> {
  return asLoved(await ask<unknown>(code, `/api/show/loves?device=${encodeURIComponent(device)}`));
}

/** Takes back this phone's love of a song its list names, and answers the list as it now
 *  stands. */
export async function takeLoveBack(code: string, device: string, id: string): Promise<LovedSong[]> {
  return asLoved(
    await ask<unknown>(
      code,
      `/api/show/loves/${encodeURIComponent(id)}?device=${encodeURIComponent(device)}`,
      { method: 'DELETE' }
    )
  );
}
