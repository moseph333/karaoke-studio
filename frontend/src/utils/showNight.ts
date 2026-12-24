/**
 * The night on the server: the copy of a show's queue that outlasts this browser.
 *
 * The host screen still orders the queue and keeps it in this browser, so a night never
 * depends on the server being reachable. It also saves the night to the server after every
 * change (`saveNight`, on top of the revision it last saw) and reads it from there when it
 * opens, so another computer finds the night. One screen is the host across devices: it says
 * it is there every few seconds (`hostBeat`), which also brings the sign-ups guests left from
 * their phones (their cheers for the singer who is on come by `collectCheers`); a second screen is told the show is run elsewhere and can take it over, or
 * run a separate show in a room of its own (`utils/showRoom`): every request names its room.
 *
 * Every answer is read defensively: a server from before this, or one that cannot be
 * reached, leaves the host screen working from its own copy as it always did.
 */

import rules from '@shared/show_line.json';
import { apiFetch, readApiError } from '../api';
import { ConnectionError } from './connection';
import { afterShowMs } from './showClock';
import { asCheers, type Cheers } from './showCheers';
import { asCommands, type HostStatus, type SentCommand } from './showRemote';
import { addressNamesRoom, rememberedRoom, roomKey, showRoom } from './showRoom';
import { cleanWheel, type RouletteWheel } from './showRoulette';
import { cleanShowTheme } from './showThemes';
import {
  cleanShowTitle,
  loadShowQueue,
  restoreInterrupted,
  validShowQueue,
  type ShowQueue,
  type ShowSource,
} from './showQueue';
import type { RequestBody } from '../apiSchema';

export const SHOW_HOST_ID_STORAGE_KEY = 'karaoke_show_host_id';
/** Which revision of the server's night this browser's queue is, and whether it has changes
 *  the server has not taken yet. */
export const SHOW_SYNC_STORAGE_KEY = 'karaoke_show_sync_v1';

/** How many songs one phone may have waiting at once: what the host can set it to. */
export const PHONE_SONGS = {
  min: rules.phone_songs_min,
  max: rules.phone_songs_max,
  default: rules.phone_songs_default,
} as const;
/** The last calls the host screen offers, in minutes from now; 0 is now. */
export const LAST_CALL_MINUTES: readonly number[] = rules.last_call_minutes;

export interface ShowSignupSettings {
  /** Guests can sign up from their phones. */
  open: boolean;
  /** Sign-ups join the queue by themselves, without the host adding each. */
  auto: boolean;
  /** The stage window shows the sign-up code between singers. */
  on_stage: boolean;
  /** The venue's code, in the QR; empty until sign-up has been opened once. */
  code: string;
  /** How many songs one phone may have waiting at once. */
  limit: number;
  /** A first-timers night: a guest's phone asks whether it is their first time singing
   *  here, the host says so on a singer's row, and the TV welcomes a first-timer. */
  first_timers: boolean;
  /** Last call: when sign-up stops taking new songs, by this computer's clock
   *  (`Date.now()`); null while the host has called none. The server is told the seconds
   *  left and answers them, since its clock is another. */
  lastCall: number | null;
}

export const DEFAULT_SIGNUP: ShowSignupSettings = {
  open: false,
  auto: true,
  on_stage: true,
  code: '',
  limit: PHONE_SONGS.default,
  first_timers: false,
  lastCall: null,
};

/** How many songs one phone may have waiting, among whatever was sent or picked. */
export function cleanPhoneSongs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return PHONE_SONGS.default;
  return Math.max(PHONE_SONGS.min, Math.min(PHONE_SONGS.max, value));
}

/** The seconds left of a last call: 0 once its time is up, null while there is none. */
export function lastCallLeft(lastCall: number | null, now: number = Date.now()): number | null {
  return lastCall === null ? null : Math.max(0, Math.ceil((lastCall - now) / 1000));
}

/** What a save says of the last call: the seconds left, or -1 for none. */
export function lastCallToSave(lastCall: number | null, now: number = Date.now()): number {
  return lastCallLeft(lastCall, now) ?? -1;
}

/** Seconds as a clock counts them down: "4:32", "0:07". */
export function clockLeft(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Seconds as a room is told them: "5 minutes", "1 minute", "less than a minute". */
export function minutesLeft(seconds: number): string {
  if (seconds < 60) return 'less than a minute';
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

/** A guest's name and song, waiting for the host screen to collect it. */
export interface ShowSignup {
  id: string;
  singer: string;
  /** Who else sings it, for a duet or a group. */
  partners?: string[];
  source: ShowSource;
  /** The guest said it is their first time singing here. */
  first?: true;
}

/** What a singer asked to change about a song of their own in the queue, from their
 *  phone: another song for the place it holds, or one place later. */
export type ShowChange =
  | { id: string; entry: string; kind: 'song'; source: ShowSource }
  | { id: string; entry: string; kind: 'later' };

export interface ShowNight {
  rev: number;
  title: string;
  /** The night's theme (`utils/showThemes`); '' for none. */
  theme: string;
  turns: boolean;
  /** What the roulette's wheel holds (`utils/showRoulette`). */
  wheel: RouletteWheel;
  queue: ShowQueue;
  /** When it was last saved, in seconds; 0 for a night nobody has saved. */
  savedAt: number;
  signup: ShowSignupSettings;
  inbox: ShowSignup[];
  /** Whether this screen is the host (or nobody is). */
  hostHere: boolean;
  /** The server's copy had a song on stage (here it is waiting again): its host screen went
   *  while the song played, and the server has not been told. */
  interrupted?: boolean;
}

/** What a heartbeat brings back. */
export interface HostBeat {
  hostHere: boolean;
  /** For a screen that is not the host: whether the one that is said a song was on stage
   *  when it was last heard from, and how many seconds ago that was. */
  hostPlaying: boolean;
  hostQuiet: number;
  rev: number | null;
  signup: ShowSignupSettings | null;
  inbox: ShowSignup[];
  /** The ids of the sign-ups their singers took back, until this screen says it has heard. */
  cancels: string[];
  /** What singers asked to change about their own songs, until this screen says it has
   *  heard. */
  changes: ShowChange[];
  /** A remote is there (the host's phone, `utils/showRemote`): it is worth saying more
   *  often that this screen is there. */
  remote: boolean;
  /** What a remote asked for, until this screen says it has carried it out. */
  commands: SentCommand[];
}

/** What a host screen says to a remote with its heartbeat. */
export interface BeatForRemote {
  /** What the player is doing. */
  status?: HostStatus | null;
  /** The remote's commands this screen has carried out. */
  ran?: string[];
}

export type SaveResult =
  | { ok: true; night: ShowNight | null }
  /** `host`: another screen runs the show. `revision`: the save was made from an older
   *  copy. `offline`: the server could not be reached. `said`: the words to show. */
  | {
      ok: false;
      reason: 'host' | 'revision' | 'offline' | 'error';
      night: ShowNight | null;
      said?: string;
    };

/** How long a night save may go unanswered before the next save is allowed to try. */
export const SAVE_ANSWER_MS = 15_000;

const SAVE_SLOW = 'The server is taking too long to save the night. It will try again.';
const SAVE_AWAY = 'The server cannot be reached. Sign-ups arrive when it is back.';

let memoryHostId: string | null = null;

/** This browser's name as a host, the same in every tab: tabs are told apart by the tab
 *  lock (`useShowHostLock`), devices by this. */
export function showHostId(): string {
  try {
    const stored = localStorage.getItem(SHOW_HOST_ID_STORAGE_KEY);
    if (stored) return stored;
  } catch {
    // Falls through to a name for this page
  }
  if (!memoryHostId) {
    memoryHostId = `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  }
  try {
    localStorage.setItem(SHOW_HOST_ID_STORAGE_KEY, memoryHostId);
  } catch {
    // Kept for this page
  }
  return memoryHostId;
}

export interface ShowSync {
  rev: number;
  dirty: boolean;
}

export function loadShowSync(): ShowSync | null {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(roomKey(SHOW_SYNC_STORAGE_KEY)) ?? 'null'
    );
    if (!stored || typeof stored !== 'object') return null;
    const { rev, dirty } = stored as { rev?: unknown; dirty?: unknown };
    return typeof rev === 'number' && Number.isFinite(rev) ? { rev, dirty: dirty === true } : null;
  } catch {
    return null;
  }
}

/**
 * Whether this browser opens the main show without ever having run a show here: nobody
 * sent it to a room, it remembers none, and it keeps nothing of the main show (a browser
 * that ran it before rooms were remembered still has its queue or its revision). Such a
 * browser may be somebody else's than the main show's host, and is asked before it takes
 * that show up (`hooks/useShowNight`).
 */
export function hostsForTheFirstTime(): boolean {
  return (
    !addressNamesRoom() &&
    rememberedRoom() === null &&
    loadShowSync() === null &&
    loadShowQueue().length === 0
  );
}

export function saveShowSync(sync: ShowSync): void {
  try {
    localStorage.setItem(roomKey(SHOW_SYNC_STORAGE_KEY), JSON.stringify(sync));
  } catch {
    // The next opening then takes the server's copy, which is the safe side
  }
}

export function asSignupSettings(raw: unknown): ShowSignupSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  return {
    open: value.open === true,
    auto: value.auto === true,
    on_stage: value.on_stage !== false,
    code: typeof value.code === 'string' ? value.code : '',
    limit: cleanPhoneSongs(value.limit),
    first_timers: value.first_timers === true,
    // The server answers the seconds left: from now, by this computer's clock
    lastCall:
      typeof value.last_call === 'number' &&
      Number.isFinite(value.last_call) &&
      value.last_call >= 0
        ? Date.now() + value.last_call * 1000
        : null,
  };
}

export function asSignups(raw: unknown): ShowSignup[] {
  if (!Array.isArray(raw)) return [];
  // A sign-up is a queue entry in waiting: the same checks apply
  return validShowQueue(raw.map((item) => ({ ...(item as object), status: 'waiting' }))).map(
    ({ id, singer, source, partners, first }) => ({
      id,
      singer,
      source,
      ...(partners ? { partners } : {}),
      ...(first === true ? { first } : {}),
    })
  );
}

/** The changes among whatever the server sent: one of a kind this screen does not know,
 *  or without the song it names, is left out. */
export function asChanges(raw: unknown): ShowChange[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown> | null>).flatMap((item): ShowChange[] => {
    if (!item || typeof item.id !== 'string' || typeof item.entry !== 'string') return [];
    const { id, entry } = item;
    if (item.kind === 'later') return [{ id, entry, kind: 'later' }];
    if (item.kind !== 'song') return [];
    // A song is a queue entry's: the same checks apply
    const [sung] = validShowQueue([{ id, singer: '', status: 'waiting', source: item.source }]);
    return sung ? [{ id, entry, kind: 'song', source: sung.source }] : [];
  });
}

/** A night as the server sent it, or null for an answer that is not one. */
export function asShowNight(raw: unknown): ShowNight | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.rev !== 'number' || !Array.isArray(value.queue)) return null;
  const saved = validShowQueue(value.queue);
  return {
    rev: value.rev,
    title: cleanShowTitle(typeof value.title === 'string' ? value.title : ''),
    theme: cleanShowTheme(value.theme),
    turns: value.turns !== false,
    wheel: cleanWheel(value.wheel),
    // A song that was on stage when its host went is waiting again, at the head of the line
    queue: restoreInterrupted(saved),
    interrupted: saved.some((entry) => entry.status === 'playing'),
    savedAt: typeof value.saved_at === 'number' ? value.saved_at : 0,
    signup: asSignupSettings(value.signup) ?? DEFAULT_SIGNUP,
    inbox: asSignups(value.inbox),
    hostHere: value.host_here !== false,
  };
}

/** The night as the server has it, or null when it cannot be read. */
export async function readNight(hostId: string): Promise<ShowNight | null> {
  try {
    const res = await apiFetch(
      `/api/show/night?host=${encodeURIComponent(hostId)}&room=${encodeURIComponent(showRoom())}`
    );
    if (!res.ok) return null;
    return asShowNight(await res.json());
  } catch {
    return null;
  }
}

export interface NightToSave {
  host: string;
  rev: number;
  title: string;
  theme: string;
  turns: boolean;
  wheel: RouletteWheel;
  queue: ShowQueue;
  /** `last_call` is the seconds left of it, or -1 for none (`lastCallToSave`). */
  signup: Pick<ShowSignupSettings, 'open' | 'auto' | 'on_stage' | 'limit' | 'first_timers'> & {
    last_call: number;
  };
  new_night?: boolean;
  new_code?: boolean;
  /** Entries the host put back with Undo, so they are not counted as sung. */
  put_back?: string[];
}

export async function saveNight(body: NightToSave): Promise<SaveResult> {
  const limit = new AbortController();
  let tooSlow = false;
  const stopLimit = afterShowMs(SAVE_ANSWER_MS, () => {
    tooSlow = true;
    limit.abort();
  });
  let res: Response;
  try {
    res = await apiFetch('/api/show/night', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      signal: limit.signal,
      body: JSON.stringify({ ...body, room: showRoom() } satisfies RequestBody<
        '/api/show/night',
        'put'
      >),
    });
  } catch (err) {
    if (tooSlow) return { ok: false, reason: 'offline', night: null, said: SAVE_SLOW };
    return {
      ok: false,
      reason: err instanceof ConnectionError ? 'offline' : 'error',
      night: null,
      said: SAVE_AWAY,
    };
  } finally {
    stopLimit();
  }
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return { ok: true, night: asShowNight(data) };
  if (res.status === 409) {
    const conflict = (data ?? {}) as { reason?: unknown; night?: unknown };
    return {
      ok: false,
      reason: conflict.reason === 'host' ? 'host' : 'revision',
      night: asShowNight(conflict.night),
    };
  }
  // A proxy's answer for a server that is away counts as away
  const away = res.status === 502 || res.status === 503 || res.status === 504;
  const said =
    typeof (data as { detail?: unknown } | null)?.detail === 'string'
      ? String((data as { detail: string }).detail)
      : away
        ? SAVE_AWAY
        : 'The server did not take this change.';
  return { ok: false, reason: away ? 'offline' : 'error', night: null, said };
}

/**
 * What the switch that takes sign-ups by phone says of itself while it is on. Turning it
 * off closes the code, and with it every phone's view of the line, its place in it and its
 * way to take a song back: a host who only wanted no more new songs meant Last call.
 */
export const CLOSING_SIGNUP_NOTE =
  'Turning this off also stops guests’ phones following the line. To take no more new songs, call last call.';

/**
 * What "Start a new night" asks before it clears the queue, which has no undo. Sign-ups
 * from phones that nobody has added are cleared with it: it says how many, since the host
 * who opens the screen on the night sees an old queue above and may not look at them.
 */
export function newNightQuestion(signUps: number): string {
  const cleared = 'Start a new night? Everybody waiting and everybody who has sung is cleared';
  if (signUps <= 0) return `${cleared}.`;
  return signUps === 1
    ? `${cleared}, and so is the sign-up from a phone that nobody has added. That phone is told.`
    : `${cleared}, and so are the ${signUps} sign-ups from phones that nobody has added. Those phones are told.`;
}

/** Says this screen is there; `take` takes the show from the screen that has it. Null when
 *  the server could not be asked. */
export async function hostBeat(
  hostId: string,
  playing: boolean,
  take = false,
  forRemote: BeatForRemote = {}
): Promise<HostBeat | null> {
  const { status, ran } = forRemote;
  try {
    const res = await apiFetch('/api/show/host', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: hostId,
        room: showRoom(),
        playing,
        take,
        ...(status ? { status } : {}),
        ...(ran && ran.length > 0 ? { ran } : {}),
      } satisfies RequestBody<'/api/show/host', 'post'>),
    });
    if (!res.ok) return null;
    const data = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return {
      hostHere: data.host_here !== false,
      hostPlaying: data.host_playing === true,
      hostQuiet: typeof data.host_quiet === 'number' ? Math.max(0, data.host_quiet) : 0,
      rev: typeof data.rev === 'number' ? data.rev : null,
      signup: asSignupSettings(data.signup),
      inbox: asSignups(data.inbox),
      cancels: Array.isArray(data.cancels)
        ? data.cancels.filter((id): id is string => typeof id === 'string')
        : [],
      changes: asChanges(data.changes),
      remote: data.remote === true,
      commands: asCommands(data.commands),
    };
  } catch {
    return null;
  }
}

/** The cheers guests tapped on their phones since this screen last asked, which the server
 *  hands over once (`utils/showCheers`). Asking is also what tells the phones that cheers
 *  are shown. Null when the server could not be asked, or is from before there were any. */
export async function collectCheers(hostId: string): Promise<Cheers | null> {
  try {
    const res = await apiFetch('/api/show/cheers/collect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: hostId, room: showRoom() } satisfies RequestBody<
        '/api/show/cheers/collect',
        'post'
      >),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { cheers?: unknown } | null;
    return asCheers(data?.cheers);
  } catch {
    return null;
  }
}

/** Tells the server these sign-ups are dealt with (`ids`), which of them the host turned
 *  away (`away`: their phones are told so), and that this screen has heard these were taken
 *  back by their singers (`heard`). False when it could not be told. */
export async function takeSignups(
  hostId: string,
  ids: string[],
  heard: string[] = [],
  away: string[] = []
): Promise<boolean> {
  if (ids.length === 0 && heard.length === 0) return true;
  try {
    const res = await apiFetch('/api/show/signups/taken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host: hostId,
        room: showRoom(),
        ids,
        ...(heard.length > 0 ? { heard } : {}),
        ...(away.length > 0 ? { away } : {}),
      } satisfies RequestBody<'/api/show/signups/taken', 'post'>),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The reason a refused sign-in or a server error gave, for a toast. */
export const readNightError = readApiError;

/** What this browser holds of the night when the host screen opens. */
export interface LocalNight {
  queue: ShowQueue;
  /** When it was last saved here, in milliseconds; null when nobody knows. */
  savedAt: number | null;
  sync: ShowSync | null;
}

/**
 * Which copy of the night a host screen starts from: this browser's or the server's.
 *
 * This browser's when the server has none, or has the very revision this browser saved (its
 * own copy may be ahead, with changes made while the server was away). The server's when
 * another screen has saved since: this browser is behind. One exception: changes made here
 * that the server never took, later than the server's last save, are a night that was run
 * from here while the server was away, and that night is the room's.
 */
export function startsFromServer(server: ShowNight | null, local: LocalNight): boolean {
  if (!server || server.rev === 0) return false;
  if (local.sync && local.sync.rev === server.rev) return false;
  if (local.queue.length === 0) return true;
  const ranHereSince =
    local.sync?.dirty === true && local.savedAt !== null && local.savedAt > server.savedAt * 1000;
  return !ranHereSince;
}
