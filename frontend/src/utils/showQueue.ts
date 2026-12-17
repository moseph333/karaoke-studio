/**
 * A show's queue: who sings what, in order.
 *
 * The host of a karaoke night (`/?show=1`) adds a singer and their song; a song is one from
 * the library or a karaoke video on YouTube. One entry at most is on stage (`playing`); the
 * ones `waiting` are sung in order; those `done` or `skipped` stay listed so a singer can go
 * again. The queue is kept in this browser (`localStorage`), so a reload or a closed tab
 * does not lose the night and a server that is away does not stop it; the host screen also
 * saves it to the server (`utils/showNight`), where another computer finds it. Each room
 * (`utils/showRoom`) has a queue of its own here, as it has on the server.
 *
 * Singers take turns (`turnPlace`) unless the host turns that off: a song that joins the
 * line goes behind everybody still waiting for a turn and ahead of the songs of singers who
 * will already have had one. Without it a song joins the end of the line.
 *
 * What the host does by hand can be undone, and each undo is the action's own opposite, not
 * a copy of the queue as it was: taking a singer off the line sets them aside (`set-aside`,
 * listed with those who have been on) and `recall` puts them back where they stood; ending
 * or skipping the song on stage is undone by `recall` with `head`, which calls that singer
 * next. So an undo changes one entry and leaves alone whatever happened since.
 *
 * A singer may let the wheel pick (`utils/showRoulette`): their entry carries the song the
 * server drew and a `roulette` that says so. Until the wheel is spun for the room (`reveal`),
 * or the song is started, nobody is told which song it is.
 *
 * A singer who is called and is not there is put on hold (`hold`): they keep their place at
 * the head of the line and the line goes on behind them. Nobody is told they are next, the
 * stage's cards leave them out, and the singer after them is the one called (`nextEntry`).
 * The host ends the hold when they are back; starting their song ends it too.
 *
 * A song may be sung by more than one person, a duet or a group: the entry's `singer` is
 * the one it was signed up by and `partners` are the others. It is billed with all their
 * names (`billedName`), and it is a turn for each of them (`turnPlace`), so neither partner
 * of a duet sings again before everybody waiting has sung.
 *
 * An entry may say whether it is its singer's first time singing here (`first`): the guest
 * said so signing up from their phone, or the host said yes or no on the row. Left out,
 * nobody said, and the room's history is asked (`utils/showWalkOn.isFirstTimer`). A singer
 * who has sung and goes again is no first-timer any more.
 */

import rules from '@shared/show_line.json';
import type { StageBilling } from './stageLink';
import { roomKey } from './showRoom';
import { ROULETTE_NAME, asRoulette, type ShowRoulette } from './showRoulette';

export const SHOW_QUEUE_STORAGE_KEY = 'karaoke_show_queue_v1';
export const SHOW_TITLE_STORAGE_KEY = 'karaoke_show_title_v1';
export const SHOW_TURNS_STORAGE_KEY = 'karaoke_show_turns_v1';
/** When the queue was last saved, in milliseconds: how the screen tells an old night's. */
export const SHOW_SAVED_AT_STORAGE_KEY = 'karaoke_show_saved_at_v1';
/** A queue last saved longer ago than this belongs to another night. */
export const OLD_QUEUE_MS = 12 * 60 * 60 * 1000;
export const DEFAULT_SHOW_TITLE = 'Karaoke night';
export const SINGER_MAX = 40;
const TITLE_MAX = 60;
/** How many people can sing a song with the singer it was signed up by. */
export const PARTNERS_MAX: number = rules.partners_max;

export type ShowSource =
  | {
      kind: 'library';
      projectId: string;
      title: string;
      artist: string;
      duration?: number | null;
      thumbnail?: string | null;
    }
  | {
      kind: 'youtube';
      videoId: string;
      title: string;
      /** The channel that uploaded the video. */
      artist: string;
      duration?: number | null;
      thumbnail?: string | null;
      /** The recording the video follows, when the search that found it named one: the
       *  song and who recorded it. The show's stats count the video as that song. */
      song?: string;
      by?: string;
    };

export type ShowEntryStatus = 'waiting' | 'playing' | 'done' | 'skipped';

export interface ShowEntry {
  id: string;
  /** Who signed up for the song; the one name of a song sung alone. */
  singer: string;
  /** Who else sings it, for a duet or a group. Never empty: a song sung alone has none. */
  partners?: string[];
  source: ShowSource;
  status: ShowEntryStatus;
  /** The wheel drew this song (`utils/showRoulette`), and whether it has been told yet. */
  roulette?: ShowRoulette;
  /** A waiting singer who was called and is not there: they keep their place while the
   *  singers behind them are called. Only ever `true`, and only on a waiting entry. */
  hold?: true;
  /** Whether it is the singer's first time singing here, as the guest or the host said;
   *  left out, nobody said. */
  first?: boolean;
}

export type ShowQueue = ShowEntry[];

export type ShowAction =
  /** `turns` puts the song where taking turns has it (`turnPlace`), not at the end. */
  | {
      type: 'add';
      id: string;
      singer: string;
      /** Who else sings it (`cleanPartners`). */
      partners?: readonly string[];
      source: ShowSource;
      turns?: boolean;
      /** The wheel drew the song: it joins the line untold. */
      roulette?: ShowRoulette;
      /** Whether it is the singer's first time here, when somebody said. */
      first?: boolean;
    }
  /** The wheel was spun for a waiting entry: its song is told from now on. */
  | { type: 'reveal'; id: string }
  /** The wheel drew another song for a waiting entry whose song it had drawn. */
  | { type: 'redraw'; id: string; source: ShowSource; roulette: ShowRoulette }
  /** A waiting entry sings another song in the place it holds: its singer changed their
   *  mind, from their phone. Not one whose song the wheel drew. */
  | {
      type: 'swap';
      id: string;
      source: ShowSource;
      /** The host's own swap, of a video that cannot be played: the singer on stage may
       *  take it too. A guest's change only ever reaches somebody waiting. */
      stage?: boolean;
    }
  | { type: 'remove'; id: string }
  /** Takes a waiting entry off the line without losing it: it is listed as passed over. */
  | { type: 'set-aside'; id: string }
  /** Undoes a `set-aside`, `finish` or `skip`: the entry waits again, where it stands in
   *  the list, or with `head` as the next to sing (the singer who was on stage). */
  | { type: 'recall'; id: string; head?: boolean }
  /** Moves a waiting entry one place earlier (-1) or later (1) among the waiting ones. */
  | { type: 'move'; id: string; by: -1 | 1 }
  /** Puts a waiting entry at a place among the waiting ones; 0 is the head of the line. */
  | { type: 'place'; id: string; at: number }
  /** Puts a waiting entry on hold (its singer is not there), or ends that. */
  | { type: 'hold'; id: string; on: boolean }
  /** The host says whether it is the entry's singer's first time singing here. */
  | { type: 'first'; id: string; on: boolean }
  /** The host gives a waiting entry's singer another name, to tell two of one name apart.
   *  Only who is waiting: the song on stage and the ones sung keep the name they had. */
  | { type: 'rename'; id: string; singer: string }
  /** Puts the entry on stage; whoever was on is done. */
  | { type: 'start'; id: string }
  | { type: 'finish'; id: string }
  | { type: 'skip'; id: string }
  /** A singer who has sung, or was skipped, joins the line again as a song just added does. */
  | { type: 'again'; id: string; turns?: boolean }
  | { type: 'clear-finished' }
  /** A new night: nobody waiting, nobody sung. */
  | { type: 'clear' };

export function cleanSinger(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, SINGER_MAX);
}

export function cleanShowTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || DEFAULT_SHOW_TITLE;
}

/** Two names are one singer when only their capitals and spacing differ. */
export const singerKey = (name: string): string => cleanSinger(name).toLowerCase();

/** Who sings a song with its `singer`, among whatever was typed, stored or sent: names,
 *  each once, never the singer's own, PARTNERS_MAX at most. */
export function cleanPartners(raw: unknown, singer: string): string[] {
  if (!Array.isArray(raw)) return [];
  const taken = new Set([singerKey(singer)]);
  const partners: string[] = [];
  for (const item of raw) {
    const name = typeof item === 'string' ? cleanSinger(item) : '';
    const key = singerKey(name);
    if (!name || taken.has(key) || partners.length >= PARTNERS_MAX) continue;
    taken.add(key);
    partners.push(name);
  }
  return partners;
}

/** The partners typed into one field: names told apart by a comma, "&", "+" or "and". */
export function typedPartners(text: string, singer: string): string[] {
  return cleanPartners(text.split(/\s*(?:,|&|\+|\band\b)\s*/i), singer);
}

/** Everybody who sings an entry: its singer first, then the partners. */
export function singersOf(entry: { singer: string; partners?: readonly string[] }): string[] {
  return [entry.singer, ...(entry.partners ?? [])];
}

/** Names as they are said together: "Ana", "Ana & Bo", "Ana, Bo & Cy". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 2) return names.join(' & ');
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/** How an entry is called on every screen: its singer, with the partners of a duet or a
 *  group. */
export function billedName(entry: { singer: string; partners?: readonly string[] }): string {
  return joinNames(singersOf(entry));
}

const keysOf = (entry: { singer: string; partners?: readonly string[] }): string[] =>
  singersOf(entry).map(singerKey);

/**
 * Where a singer's next song goes when singers take turns: a place among the waiting
 * entries, 0 being the head of the line.
 *
 * The line is read as rounds. A song's round is how many of its singer's songs are ahead of
 * it, the one on stage included: a singer's first is round 0, their next round 1. A song
 * that joins goes behind every song of its own round or an earlier one and ahead of the
 * later rounds. So everybody waiting sings before anybody sings again, a singer's own songs
 * keep their order, and nobody is put ahead of the singer the stage has called while
 * nobody is on. Rounds are read from the line as it stands: a singer the host moved stays
 * where they were put.
 *
 * A duet or a group is a song of each of its singers: its round is that of the one who has
 * the most songs ahead, and it counts as one ahead for all of them. `singer` is the one
 * name of a song sung alone, or everybody's names.
 */
export function turnPlace(queue: ShowQueue, singer: string | readonly string[]): number {
  const ahead = new Map<string, number>();
  const roundOf = (keys: string[]) => Math.max(0, ...keys.map((key) => ahead.get(key) ?? 0));
  const count = (keys: string[]) =>
    keys.forEach((key) => ahead.set(key, (ahead.get(key) ?? 0) + 1));
  const onStage = queue.find((e) => e.status === 'playing');
  if (onStage) count(keysOf(onStage));
  const rounds = queue
    .filter((e) => e.status === 'waiting')
    .map((entry) => {
      const keys = keysOf(entry);
      const round = roundOf(keys);
      count(keys);
      return round;
    });
  const round = roundOf((typeof singer === 'string' ? [singer] : [...singer]).map(singerKey));
  let place = 0;
  rounds.forEach((other, index) => {
    if (other <= round) place = index + 1;
  });
  return place;
}

/** Where a song joins the line, among the waiting entries: by turns, or at the end.
 *  `singer` is the one name of a song sung alone, or everybody's names. */
export function joinPlace(
  queue: ShowQueue,
  singer: string | readonly string[],
  turns: boolean
): number {
  return turns ? turnPlace(queue, singer) : queue.filter((e) => e.status === 'waiting').length;
}

/** What the host is told when a song joins the line: that it has, and where when that is
 *  not the end. Read before the song is added. `partners` are who else sings it. */
export function joinedNote(
  queue: ShowQueue,
  singer: string,
  turns: boolean,
  partners: readonly string[] = []
): string {
  const waiting = queue.filter((e) => e.status === 'waiting');
  const singers = [singer, ...partners];
  const place = joinPlace(queue, singers, turns);
  const [who, verb] = [joinNames(singers), singers.length > 1 ? 'are' : 'is'];
  if (place === waiting.length) return `${who} ${verb} in the queue`;
  const ahead = waiting[place - 1];
  return ahead
    ? `${who} ${verb} in the queue, after ${billedName(ahead)}`
    : `${who} ${verb} in the queue, next to sing`;
}

/** The queue with a waiting entry put at a place among the waiting ones. */
function joined(queue: ShowQueue, entry: ShowEntry, at: number): ShowQueue {
  const anchor = queue.filter((e) => e.status === 'waiting')[at];
  if (!anchor) return [...queue, entry];
  const index = queue.indexOf(anchor);
  return [...queue.slice(0, index), entry, ...queue.slice(index)];
}

/** An entry whose song is told: one the wheel drew is no longer its secret. */
const told = (entry: ShowEntry): ShowEntry =>
  entry.roulette && !entry.roulette.shown
    ? { ...entry, roulette: { ...entry.roulette, shown: true } }
    : entry;

/** An entry that is not on hold: a hold belongs to the place it was waiting in. */
function released(entry: ShowEntry): ShowEntry {
  if (!entry.hold) return entry;
  const { hold: _hold, ...rest } = entry;
  return rest;
}

const setStatus = (queue: ShowQueue, id: string, status: ShowEntryStatus): ShowQueue =>
  queue.map((entry) => (entry.id === id ? { ...released(entry), status } : entry));

/** The queue with one entry placed just before (`after: false`) or after another. */
/** An entry of which nobody says whether it is its singer's first time. */
function unsaid(entry: ShowEntry): ShowEntry {
  const { first: _first, ...rest } = entry;
  return rest;
}

function placed(queue: ShowQueue, id: string, anchorId: string, after: boolean): ShowQueue {
  const entry = queue.find((e) => e.id === id);
  if (!entry || id === anchorId) return queue;
  const rest = queue.filter((e) => e.id !== id);
  const at = rest.findIndex((e) => e.id === anchorId);
  if (at < 0) return queue;
  rest.splice(after ? at + 1 : at, 0, entry);
  return rest;
}

export function showQueueReducer(queue: ShowQueue, action: ShowAction): ShowQueue {
  switch (action.type) {
    case 'add': {
      const singer = cleanSinger(action.singer);
      if (!singer || queue.some((e) => e.id === action.id)) return queue;
      const partners = cleanPartners(action.partners ?? [], singer);
      const entry: ShowEntry = {
        id: action.id,
        singer,
        ...(partners.length > 0 ? { partners } : {}),
        source: action.source,
        status: 'waiting',
        ...(action.roulette ? { roulette: action.roulette } : {}),
        ...(typeof action.first === 'boolean' ? { first: action.first } : {}),
      };
      return joined(queue, entry, joinPlace(queue, singersOf(entry), action.turns === true));
    }
    case 'reveal':
      return queue.map((entry) => (entry.id === action.id ? told(entry) : entry));
    case 'redraw':
      return queue.map((entry) =>
        entry.id === action.id && entry.status === 'waiting' && entry.roulette
          ? { ...entry, source: action.source, roulette: action.roulette }
          : entry
      );
    case 'swap': {
      // The queue itself is answered where nothing changes, so a caller can tell
      const entry = queue.find((e) => e.id === action.id);
      const onStage = action.stage === true && entry?.status === 'playing';
      if (!entry || (entry.status !== 'waiting' && !onStage) || entry.roulette) return queue;
      if (sameSong(entry.source, action.source)) return queue;
      return queue.map((e) => (e === entry ? { ...e, source: action.source } : e));
    }
    case 'remove':
      return queue.filter((e) => e.id !== action.id);
    case 'set-aside': {
      const entry = queue.find((e) => e.id === action.id);
      return entry?.status === 'waiting' ? setStatus(queue, action.id, 'skipped') : queue;
    }
    case 'recall': {
      const entry = queue.find((e) => e.id === action.id);
      if (!entry || entry.status === 'waiting' || entry.status === 'playing') return queue;
      if (!action.head) return setStatus(queue, action.id, 'waiting');
      const rest = queue.filter((e) => e.id !== action.id);
      return joined(rest, { ...entry, status: 'waiting' }, 0);
    }
    case 'hold': {
      const entry = queue.find((e) => e.id === action.id);
      if (entry?.status !== 'waiting' || (entry.hold === true) === action.on) return queue;
      return queue.map((e) => {
        if (e !== entry) return e;
        return action.on ? { ...e, hold: true } : released(e);
      });
    }
    case 'first': {
      const entry = queue.find((e) => e.id === action.id);
      if (!entry || entry.first === action.on) return queue;
      return queue.map((e) => (e === entry ? { ...e, first: action.on } : e));
    }
    case 'rename': {
      const entry = queue.find((e) => e.id === action.id);
      const name = cleanSinger(action.singer);
      if (entry?.status !== 'waiting' || !name || name === entry.singer) return queue;
      const { partners: _partners, ...rest } = entry;
      const partners = cleanPartners(entry.partners, name);
      return queue.map((e) =>
        e === entry ? { ...rest, singer: name, ...(partners.length ? { partners } : {}) } : e
      );
    }
    case 'move': {
      const waiting = queue.filter((e) => e.status === 'waiting');
      const at = waiting.findIndex((e) => e.id === action.id);
      const neighbour = waiting[at + action.by];
      if (at < 0 || !neighbour) return queue;
      return placed(queue, action.id, neighbour.id, action.by > 0);
    }
    case 'place': {
      const waiting = queue.filter((e) => e.status === 'waiting');
      const from = waiting.findIndex((e) => e.id === action.id);
      if (from < 0 || !Number.isFinite(action.at)) return queue;
      const to = Math.min(Math.max(Math.round(action.at), 0), waiting.length - 1);
      if (to === from) return queue;
      return placed(queue, action.id, waiting[to].id, to > from);
    }
    case 'start': {
      if (!queue.some((e) => e.id === action.id)) return queue;
      return queue.map((entry) => {
        // A song that is on is no secret, whether or not the wheel was spun for it
        if (entry.id === action.id) return { ...released(told(entry)), status: 'playing' };
        return entry.status === 'playing' ? { ...entry, status: 'done' } : entry;
      });
    }
    case 'finish':
      return setStatus(queue, action.id, 'done');
    case 'skip':
      return setStatus(queue, action.id, 'skipped');
    case 'again': {
      const entry = queue.find((e) => e.id === action.id);
      if (!entry || entry.status === 'waiting' || entry.status === 'playing') return queue;
      const rest = queue.filter((e) => e.id !== action.id);
      const place = joinPlace(rest, singersOf(entry), action.turns === true);
      // Somebody who has sung is not here for the first time when they go again
      const back = entry.status === 'done' && entry.first === true ? unsaid(entry) : entry;
      return joined(rest, { ...back, status: 'waiting' }, place);
    }
    case 'clear-finished':
      return queue.filter((e) => e.status === 'waiting' || e.status === 'playing');
    case 'clear':
      return queue.length === 0 ? queue : [];
    default:
      return queue;
  }
}

/** The entry on stage. */
export function playingEntry(queue: ShowQueue): ShowEntry | null {
  return queue.find((e) => e.status === 'playing') ?? null;
}

/** The entries still to sing, in order. */
export function waitingEntries(queue: ShowQueue): ShowEntry[] {
  return queue.filter((e) => e.status === 'waiting');
}

/** The entries still to sing whose singers can be called, in order: the ones waiting and
 *  not on hold. What the room is told of the line. */
export function calledEntries(queue: ShowQueue): ShowEntry[] {
  return queue.filter((e) => e.status === 'waiting' && !e.hold);
}

/** Who sings next: the first one waiting who is not on hold. */
export function nextEntry(queue: ShowQueue): ShowEntry | null {
  return queue.find((e) => e.status === 'waiting' && !e.hold) ?? null;
}

/** The entries that have been on, or were passed over, latest first. */
export function finishedEntries(queue: ShowQueue): ShowEntry[] {
  return queue.filter((e) => e.status === 'done' || e.status === 'skipped').reverse();
}

/**
 * How the stage's cards name an entry. A video's "artist" is its uploader, so it is left out.
 * A song the wheel drew is "Karaoke roulette" until the wheel has been spun, and after that
 * the song by its own name, not by the title of the video it is sung to.
 */
export function billingOf(entry: ShowEntry): StageBilling {
  const { roulette } = entry;
  // A duet or a group is called by all its names
  const singer = billedName(entry);
  if (roulette && !roulette.shown) return { singer, title: ROULETTE_NAME };
  if (roulette) {
    const { title, artist } = roulette.song;
    return { singer, title, ...(artist ? { artist } : {}) };
  }
  const artist = entry.source.kind === 'library' ? entry.source.artist : undefined;
  return { singer, title: entry.source.title, ...(artist ? { artist } : {}) };
}

/** Whether two sources are the same library song or the same video. */
export function sameSong(one: ShowSource, other: ShowSource): boolean {
  if (one.kind === 'library') return other.kind === 'library' && other.projectId === one.projectId;
  return other.kind === 'youtube' && other.videoId === one.videoId;
}

export function newEntryId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function isSource(value: unknown): value is ShowSource {
  if (!value || typeof value !== 'object') return false;
  const source = value as Record<string, unknown>;
  if (typeof source.title !== 'string' || typeof source.artist !== 'string') return false;
  if (source.kind === 'library') return typeof source.projectId === 'string';
  if (source.kind === 'youtube') return typeof source.videoId === 'string';
  return false;
}

function isEntry(value: unknown): value is ShowEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.singer === 'string' &&
    ['waiting', 'playing', 'done', 'skipped'].includes(entry.status as string) &&
    isSource(entry.source)
  );
}

/** An entry with its roulette read (`asRoulette`): one that is not a roulette is left off. */
function withRoulette(entry: ShowEntry): ShowEntry {
  if (!('roulette' in entry)) return entry;
  const { roulette: stored, ...rest } = entry;
  const roulette = asRoulette(stored);
  return roulette ? { ...rest, roulette } : rest;
}

/** An entry with its hold read: only a waiting entry is on hold, and only by `true`. */
function withHold(entry: ShowEntry): ShowEntry {
  if (!('hold' in entry)) return entry;
  const { hold: stored, ...rest } = entry as ShowEntry & { hold?: unknown };
  return stored === true && rest.status === 'waiting' ? { ...rest, hold: true } : rest;
}

/** An entry with its partners read (`cleanPartners`): a song sung alone has no list. */
function withPartners(entry: ShowEntry): ShowEntry {
  if (!('partners' in entry)) return entry;
  const { partners: stored, ...rest } = entry as ShowEntry & { partners?: unknown };
  const partners = cleanPartners(stored, rest.singer);
  return partners.length > 0 ? { ...rest, partners } : rest;
}

/** An entry with its `first` read: only a yes or a no says anything. */
function withFirst(entry: ShowEntry): ShowEntry {
  return !('first' in entry) || typeof entry.first === 'boolean' ? entry : unsaid(entry);
}

/** The entries among whatever was stored or sent: anything else is dropped. */
export function validShowQueue(saved: unknown): ShowQueue {
  return Array.isArray(saved)
    ? saved.filter(isEntry).map(withRoulette).map(withHold).map(withPartners).map(withFirst)
    : [];
}

/**
 * A queue as it is picked up again: an entry that was on stage when its page went is
 * waiting again, at the head of the line. The song stopped with the page.
 */
export function restoreInterrupted(entries: ShowQueue): ShowQueue {
  const interrupted = entries.filter((e) => e.status === 'playing');
  if (interrupted.length === 0) return entries;
  const waiting = interrupted.map((e) => ({ ...e, status: 'waiting' as const }));
  const rest = entries.filter((e) => e.status !== 'playing');
  const firstWaiting = rest.findIndex((e) => e.status === 'waiting');
  const at = firstWaiting < 0 ? rest.length : firstWaiting;
  return [...rest.slice(0, at), ...waiting, ...rest.slice(at)];
}

/** Whether the queue saved in this browser was left with a song on stage: its page went
 *  while the song played, so the copy the server holds still says it is playing. */
export function leftOnStage(): boolean {
  try {
    const raw = window.localStorage.getItem(roomKey(SHOW_QUEUE_STORAGE_KEY));
    return validShowQueue(raw ? JSON.parse(raw) : []).some((e) => e.status === 'playing');
  } catch {
    return false;
  }
}

/** The queue saved in this browser, picked up again (`restoreInterrupted`). */
export function loadShowQueue(): ShowQueue {
  try {
    const raw = window.localStorage.getItem(roomKey(SHOW_QUEUE_STORAGE_KEY));
    return restoreInterrupted(validShowQueue(raw ? JSON.parse(raw) : []));
  } catch {
    return [];
  }
}

export function saveShowQueue(queue: ShowQueue): void {
  try {
    window.localStorage.setItem(roomKey(SHOW_QUEUE_STORAGE_KEY), JSON.stringify(queue));
    window.localStorage.setItem(roomKey(SHOW_SAVED_AT_STORAGE_KEY), String(Date.now()));
  } catch {
    // Storage is full or blocked: the queue lasts as long as the page does
  }
}

/** When the queue was last saved, or null when that was never written down (a queue from
 *  before it was) or cannot be read. */
export function loadShowSavedAt(): number | null {
  try {
    const saved = Number(window.localStorage.getItem(roomKey(SHOW_SAVED_AT_STORAGE_KEY)));
    return Number.isFinite(saved) && saved > 0 ? saved : null;
  } catch {
    return null;
  }
}

/** Whether a queue saved then is another night's: saved long ago, or nobody knows when. */
export function isOldQueue(savedAt: number | null, now: number): boolean {
  return savedAt === null || now - savedAt > OLD_QUEUE_MS;
}

export function loadShowTitle(): string {
  try {
    return cleanShowTitle(window.localStorage.getItem(roomKey(SHOW_TITLE_STORAGE_KEY)) ?? '');
  } catch {
    return DEFAULT_SHOW_TITLE;
  }
}

export function saveShowTitle(title: string): void {
  try {
    window.localStorage.setItem(roomKey(SHOW_TITLE_STORAGE_KEY), cleanShowTitle(title));
  } catch {
    // As above
  }
}

/** Whether singers take turns. They do until the host says otherwise. */
export function loadShowTurns(): boolean {
  try {
    return window.localStorage.getItem(roomKey(SHOW_TURNS_STORAGE_KEY)) !== 'off';
  } catch {
    return true;
  }
}

export function saveShowTurns(turns: boolean): void {
  try {
    window.localStorage.setItem(roomKey(SHOW_TURNS_STORAGE_KEY), turns ? 'on' : 'off');
  } catch {
    // As above
  }
}
