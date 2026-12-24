/**
 * A show run from the host's phone: what a remote asks the host screen to do, and what the
 * host screen says of its player.
 *
 * The host screen on the karaoke computer plays the songs and orders the queue; it is the
 * only screen that does. A remote (`/?remote=1`, `hooks/useShowRemote`) reads the night the
 * host screen saved and leaves **commands** on the server, which the host screen collects
 * with its heartbeat and carries out as if its own buttons were pressed
 * (`hooks/useShowRemoteHost`). Each command has an id, so one handed over twice is carried
 * out once. With the same heartbeat the host screen says what its player is doing
 * (`HostStatus`): the queue says who is on, not whether their song plays or where it is.
 *
 * A command takes a second or two to come back as a changed night, so the remote shows what
 * it asked for at once: `applyCommand` is what a command does to the night, written once
 * and used by both sides. The remote applies its commands that the host screen has not
 * acknowledged on top of the night the server holds; the host screen applies each command
 * it carries out to its own picture of the queue, so that several collected together are
 * each judged against what the ones before them did. Every command is safe to apply twice
 * (the remote may see a night that already has it and apply it again for a moment), which
 * is why a singer is moved beside another singer (`move`) and not by a number of places.
 */

import {
  cleanSinger,
  playingEntry,
  showQueueReducer,
  validShowQueue,
  waitingEntries,
  type ShowQueue,
  type ShowSource,
} from './showQueue';
import type { ShowSignup, ShowSignupSettings } from './showNight';
import { isRouletteWheel, type RouletteWheel, type ShowRoulette } from './showRoulette';
import { cleanShout, type ShowShout } from './showShout';

export type RemoteCommand =
  /** `call-up-stop` takes a walk-up song down. */
  | {
      name:
        'play' | 'pause' | 'restart' | 'retry' | 'clear-finished' | 'shout-down' | 'call-up-stop';
    }
  /** Plays the walk-up song of the singer who is up, while nobody is on. */
  | { name: 'call-up'; entry: string }
  /** `end` and `skip` name the entry they were pressed for: a press that arrives after the
   *  next singer has started does not take that singer off. `spin` turns the roulette's
   *  wheel for the singer who is up. */
  | {
      name: 'end' | 'skip' | 'spin' | 'take-off' | 'again' | 'signup-add' | 'signup-turn-away';
      entry: string;
    }
  /** With `resume`, from where the song was cut off (`HostStatus.resume`). */
  | { name: 'start'; entry: string; resume?: boolean }
  /** Puts an entry that was taken off, ended or skipped back in line; with `head`, as the
   *  next to sing. */
  | { name: 'recall'; entry: string; head?: boolean }
  /** `entry` is the new entry's id, made by the remote. */
  | {
      name: 'add';
      entry: string;
      singer: string;
      /** Who else sings it, for a duet or a group. */
      partners?: string[];
      source: ShowSource;
      roulette?: ShowRoulette;
    }
  /** Puts a waiting entry just ahead of another waiting entry, or with `after` just behind. */
  | { name: 'move'; entry: string; anchor: string; after: boolean }
  /** Puts a waiting singer who is not there on hold (`on`), or ends that. */
  | { name: 'hold'; entry: string; on: boolean }
  /** Gives a waiting singer another name. */
  | { name: 'rename'; entry: string; singer: string }
  /** `volume` is the song's, `house-volume` the house music's. */
  | { name: 'volume' | 'house-volume'; volume: number }
  /** `signup`: whether guests can sign up from their phones. `turns`: whether singers take
   *  turns. `house`: whether the house music plays between singers. */
  | { name: 'signup' | 'turns' | 'house'; on: boolean }
  /** Last call: phones take no new songs once `seconds` have passed (0 is now), or with
   *  `off` take them again. A length of time, never a moment: the phone's clock is not the
   *  karaoke computer's. `at` is that moment on the clock of the phone that asked, for its
   *  own screen until the host screen has answered; nobody else reads it. */
  | { name: 'last-call'; seconds: number; off?: boolean; at?: number }
  /** What the roulette's wheel holds from now on. */
  | { name: 'wheel'; wheel: RouletteWheel }
  | { name: 'shout'; text: string; confetti?: boolean }
  /** Puts another video or library song in a singer's place. */
  | { name: 'swap'; entry: string; source: ShowSource };

/** A command as it travels: with the id the remote gave it. */
export type SentCommand = RemoteCommand & { id: string };

/** Why the song on stage is not playing (`useShowPlayer`'s `ShowTrouble`, as plain data). */
export interface HostTrouble {
  kind: 'no-stage' | 'blocked' | 'fetching' | 'failed';
  message: string;
  progress: number;
}

/** What the host screen's player is doing. */
export interface HostStatus {
  /** The entry on stage. */
  entry: string | null;
  playing: boolean;
  /** The song is being loaded or is starting. */
  loading: boolean;
  /** The stage window is counting the singer in. */
  counting: boolean;
  time: number;
  duration: number;
  volume: number;
  /** A stage window is open. */
  stage: boolean;
  trouble: HostTrouble | null;
  /** The singer whose song was cut off, and where it would be picked up. */
  resume: { entry: string; at: number } | null;
  /** The shout-out that is up. */
  shout: ShowShout | null;
  /** The house music; null when the host screen says nothing of it (the server keeps no
   *  copies of songs, or the screen is on a version from before the remote had it). */
  house: HostHouse | null;
  /** The walk-up song of the singer who is up, when the host picked one; null otherwise. */
  walkUp: HostWalkUp | null;
}

/** The house music as the host screen has it. */
export interface HostHouse {
  on: boolean;
  volume: number;
  /** What the room hears of it now ("Song by Artist"), or '' while it is silent. */
  playing: string;
}

/** The walk-up song of the singer who is called next. */
export interface HostWalkUp {
  /** The queue entry it would be played for. */
  entry: string;
  /** "Eye of the Tiger by Survivor". */
  song: string;
  /** Its copy is there to play. */
  ready: boolean;
  /** It has the room now. */
  playing: boolean;
}

export const IDLE_STATUS: HostStatus = {
  entry: null,
  playing: false,
  loading: false,
  counting: false,
  time: 0,
  duration: 0,
  volume: 1,
  stage: false,
  trouble: null,
  resume: null,
  shout: null,
  house: null,
  walkUp: null,
};

/** A name for a command: the server and the host screen each take one name once. */
export function newCommandId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

const seconds = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

function asTrouble(raw: unknown): HostTrouble | null {
  if (!raw || typeof raw !== 'object') return null;
  const { kind, message, progress } = raw as Record<string, unknown>;
  if (kind !== 'no-stage' && kind !== 'blocked' && kind !== 'fetching' && kind !== 'failed') {
    return null;
  }
  return {
    kind,
    message: typeof message === 'string' ? message : '',
    progress: Math.min(100, seconds(progress)),
  };
}

/** A player's state as the server sent it, or null for an answer that is none. */
export function asHostStatus(raw: unknown): HostStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const resume = (value.resume ?? null) as { entry?: unknown; at?: unknown } | null;
  const shout = (value.shout ?? null) as { text?: unknown; confetti?: unknown } | null;
  const said = typeof shout?.text === 'string' ? cleanShout(shout.text) : '';
  return {
    entry: typeof value.entry === 'string' && value.entry ? value.entry : null,
    playing: value.playing === true,
    loading: value.loading === true,
    counting: value.counting === true,
    time: seconds(value.time),
    duration: seconds(value.duration),
    volume: typeof value.volume === 'number' ? Math.min(1, Math.max(0, value.volume)) : 1,
    stage: value.stage === true,
    trouble: asTrouble(value.trouble),
    resume:
      resume && typeof resume.entry === 'string' && resume.entry
        ? { entry: resume.entry, at: seconds(resume.at) }
        : null,
    shout: said ? { text: said, confetti: shout?.confetti === true } : null,
    house: asHouse(value.house),
    walkUp: asWalkUp(value.walkup),
  };
}

const level = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

function asHouse(raw: unknown): HostHouse | null {
  if (!raw || typeof raw !== 'object') return null;
  const { on, volume, playing } = raw as Record<string, unknown>;
  return {
    on: on === true,
    volume: level(volume, 0),
    playing: typeof playing === 'string' ? playing : '',
  };
}

function asWalkUp(raw: unknown): HostWalkUp | null {
  if (!raw || typeof raw !== 'object') return null;
  const { entry, song, ready, playing } = raw as Record<string, unknown>;
  if (typeof entry !== 'string' || !entry || typeof song !== 'string' || !song) return null;
  return { entry, song, ready: ready === true, playing: playing === true };
}

const OF_ENTRY = new Set([
  'end',
  'skip',
  'spin',
  'take-off',
  'again',
  'signup-add',
  'signup-turn-away',
  'start',
  'recall',
  'call-up',
]);
const PLAIN = new Set([
  'play',
  'pause',
  'restart',
  'retry',
  'clear-finished',
  'shout-down',
  'call-up-stop',
]);
/** The longest last call a remote may ask for, in seconds. */
const LAST_CALL_MAX_SEC = 6 * 60 * 60;

/** One command as the server handed it over, or null for something that is none. */
function asCommand(raw: unknown): SentCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const { id, name, entry } = value;
  if (typeof id !== 'string' || !id || typeof name !== 'string') return null;
  if (PLAIN.has(name)) return { id, name } as SentCommand;
  if (name === 'volume' || name === 'house-volume') {
    return typeof value.volume === 'number' && Number.isFinite(value.volume)
      ? { id, name, volume: Math.min(1, Math.max(0, value.volume)) }
      : null;
  }
  if (name === 'signup' || name === 'turns' || name === 'house') {
    return typeof value.on === 'boolean' ? { id, name, on: value.on } : null;
  }
  if (name === 'last-call') {
    if (value.off === true) return { id, name, seconds: 0, off: true };
    return typeof value.seconds === 'number' && Number.isFinite(value.seconds)
      ? { id, name, seconds: Math.min(LAST_CALL_MAX_SEC, Math.max(0, value.seconds)) }
      : null;
  }
  if (name === 'wheel') {
    return isRouletteWheel(value.wheel) ? { id, name, wheel: value.wheel } : null;
  }
  if (name === 'shout') {
    const text = typeof value.text === 'string' ? cleanShout(value.text) : '';
    return text ? { id, name, text, confetti: value.confetti === true } : null;
  }
  if (typeof entry !== 'string' || !entry) return null;
  if (name === 'start') return { id, name, entry, ...(value.resume === true && { resume: true }) };
  if (name === 'recall') return { id, name, entry, ...(value.head === true && { head: true }) };
  if (OF_ENTRY.has(name)) return { id, name, entry } as SentCommand;
  if (name === 'hold') {
    return typeof value.on === 'boolean' ? { id, name, entry, on: value.on } : null;
  }
  if (name === 'rename') {
    const singer = typeof value.singer === 'string' ? cleanSinger(value.singer) : '';
    return singer ? { id, name, entry, singer } : null;
  }
  if (name === 'move') {
    return typeof value.anchor === 'string' && value.anchor
      ? { id, name, entry, anchor: value.anchor, after: value.after === true }
      : null;
  }
  if (name === 'swap') {
    const [changed] = validShowQueue([
      { id: entry, singer: 'x', status: 'waiting', source: value.source },
    ]);
    return changed ? { id, name, entry, source: changed.source } : null;
  }
  if (name === 'add') {
    // Read as a queue entry is: the same checks apply to its song and to what the wheel says
    const [added] = validShowQueue([
      {
        id: entry,
        singer: value.singer,
        status: 'waiting',
        source: value.source,
        ...(value.partners ? { partners: value.partners } : {}),
        ...(value.roulette ? { roulette: value.roulette } : {}),
      },
    ]);
    if (!added) return null;
    const { singer, source, roulette, partners } = added;
    return {
      id,
      name,
      entry,
      singer,
      source,
      ...(partners ? { partners } : {}),
      ...(roulette ? { roulette } : {}),
    };
  }
  return null;
}

/** The commands a heartbeat handed over. One this screen does not know (a newer remote's)
 *  is left out: it is never carried out, and waits on the server until it is too old. */
export function asCommands(raw: unknown): SentCommand[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(asCommand).filter((command): command is SentCommand => command !== null);
}

// --- Moving a singer -----------------------------------------------------------------------

/**
 * Where a waiting entry stands once it is put beside another: its place among the waiting
 * ones (what the queue's `place` action takes), or null when it stands there already or
 * either entry is not waiting.
 */
export function placeBeside(
  waitingIds: readonly string[],
  id: string,
  anchorId: string,
  after: boolean
): number | null {
  const from = waitingIds.indexOf(id);
  const anchor = waitingIds.indexOf(anchorId);
  if (from < 0 || anchor < 0 || from === anchor) return null;
  const to = from < anchor ? (after ? anchor : anchor - 1) : after ? anchor + 1 : anchor;
  return to === from ? null : to;
}

/** A move by one place (the row's arrows), as the singer it puts the entry beside. */
export function besideByStep(
  waitingIds: readonly string[],
  id: string,
  by: -1 | 1
): { anchor: string; after: boolean } | null {
  const anchor = waitingIds[waitingIds.indexOf(id) + by];
  return waitingIds.includes(id) && anchor ? { anchor, after: by > 0 } : null;
}

/** A move to a place in the line (a dragged row), as the singer it puts the entry beside. */
export function besideByPlace(
  waitingIds: readonly string[],
  id: string,
  at: number
): { anchor: string; after: boolean } | null {
  const from = waitingIds.indexOf(id);
  if (from < 0 || !Number.isFinite(at)) return null;
  const to = Math.min(Math.max(Math.round(at), 0), waitingIds.length - 1);
  return to === from ? null : { anchor: waitingIds[to], after: to > from };
}

// --- What a command does to the night ------------------------------------------------------

/** The part of a night a command can change. */
export interface RemoteView {
  queue: ShowQueue;
  /** Sign-ups waiting to be added or turned away. */
  inbox: ShowSignup[];
  turns: boolean;
  /** What the roulette's wheel holds. */
  wheel: RouletteWheel;
  signup: ShowSignupSettings;
  /** Null when no host screen has said anything of its player. */
  status: HostStatus | null;
}

const waitingIds = (queue: ShowQueue): string[] => waitingEntries(queue).map((entry) => entry.id);

/** Whether the host screen would start this entry now: it is waiting and nobody is on. */
export function canStart(queue: ShowQueue, entryId: string): boolean {
  if (playingEntry(queue)) return false;
  return queue.some((entry) => entry.id === entryId && entry.status === 'waiting');
}

/**
 * The night once the host screen has carried a command out. A command that no longer fits
 * (its singer has been started, taken off or was never there) changes nothing, as on the
 * host screen. Applying one twice gives what applying it once does.
 */
export function applyCommand(view: RemoteView, command: RemoteCommand): RemoteView {
  const { queue, status } = view;
  const onStage = playingEntry(queue);
  const withStatus = (change: Partial<HostStatus>): RemoteView =>
    status ? { ...view, status: { ...status, ...change } } : view;
  const withQueue = (next: ShowQueue): RemoteView =>
    next === queue ? view : { ...view, queue: next };
  switch (command.name) {
    case 'play':
      return onStage ? withStatus({ playing: true }) : view;
    case 'pause':
      return withStatus({ playing: false });
    case 'restart':
      return onStage ? withStatus({ time: 0 }) : view;
    case 'retry':
    case 'spin':
      return view;
    case 'call-up': {
      const walkUp = status?.walkUp;
      return !onStage && walkUp?.entry === command.entry && walkUp.ready && !walkUp.playing
        ? withStatus({ walkUp: { ...walkUp, playing: true } })
        : view;
    }
    case 'call-up-stop':
      return status?.walkUp?.playing
        ? withStatus({ walkUp: { ...status.walkUp, playing: false } })
        : view;
    case 'house':
      return status?.house && status.house.on !== command.on
        ? withStatus({
            house: { ...status.house, on: command.on, ...(command.on ? {} : { playing: '' }) },
          })
        : view;
    case 'house-volume':
      return status?.house
        ? withStatus({ house: { ...status.house, volume: level(command.volume, 0) } })
        : view;
    case 'last-call': {
      const lastCall = command.off ? null : (command.at ?? Date.now() + command.seconds * 1000);
      return view.signup.lastCall === lastCall
        ? view
        : { ...view, signup: { ...view.signup, lastCall } };
    }
    case 'clear-finished':
      return withQueue(showQueueReducer(queue, { type: 'clear-finished' }));
    case 'end':
    case 'skip': {
      if (onStage?.id !== command.entry) return view;
      const type = command.name === 'end' ? 'finish' : 'skip';
      const next = { ...view, queue: showQueueReducer(queue, { type, id: command.entry }) };
      const off = { entry: null, playing: false, loading: false, counting: false, trouble: null };
      return status ? { ...next, status: { ...status, ...off, time: 0, duration: 0 } } : next;
    }
    case 'start': {
      if (!canStart(queue, command.entry)) return view;
      const entry = queue.find((e) => e.id === command.entry);
      const next = {
        ...view,
        queue: showQueueReducer(queue, { type: 'start', id: command.entry }),
      };
      if (!status) return next;
      const from = command.resume && status.resume?.entry === command.entry ? status.resume.at : 0;
      return {
        ...next,
        status: {
          ...status,
          entry: command.entry,
          playing: false,
          loading: true,
          counting: false,
          trouble: null,
          resume: null,
          time: from,
          duration: entry?.source.duration ?? 0,
        },
      };
    }
    case 'take-off':
      return withQueue(showQueueReducer(queue, { type: 'set-aside', id: command.entry }));
    case 'recall':
      return withQueue(
        showQueueReducer(queue, { type: 'recall', id: command.entry, head: command.head === true })
      );
    case 'again':
      return withQueue(
        showQueueReducer(queue, { type: 'again', id: command.entry, turns: view.turns })
      );
    case 'add':
      return withQueue(
        showQueueReducer(queue, {
          type: 'add',
          id: command.entry,
          singer: command.singer,
          source: command.source,
          turns: view.turns,
          ...(command.partners ? { partners: command.partners } : {}),
          ...(command.roulette ? { roulette: command.roulette } : {}),
        })
      );
    case 'signup-add': {
      const signup = view.inbox.find((entry) => entry.id === command.entry);
      if (!signup) return view;
      return {
        ...view,
        inbox: view.inbox.filter((entry) => entry.id !== command.entry),
        queue: showQueueReducer(queue, {
          type: 'add',
          id: signup.id,
          singer: signup.singer,
          source: signup.source,
          turns: view.turns,
          ...(signup.partners ? { partners: signup.partners } : {}),
        }),
      };
    }
    case 'signup-turn-away':
      return view.inbox.some((entry) => entry.id === command.entry)
        ? { ...view, inbox: view.inbox.filter((entry) => entry.id !== command.entry) }
        : view;
    case 'move': {
      const at = placeBeside(waitingIds(queue), command.entry, command.anchor, command.after);
      return at === null
        ? view
        : withQueue(showQueueReducer(queue, { type: 'place', id: command.entry, at }));
    }
    case 'hold':
      return withQueue(
        showQueueReducer(queue, { type: 'hold', id: command.entry, on: command.on })
      );
    case 'rename':
      return withQueue(
        showQueueReducer(queue, { type: 'rename', id: command.entry, singer: command.singer })
      );
    case 'volume':
      return withStatus({ volume: Math.min(1, Math.max(0, command.volume)) });
    case 'signup':
      return view.signup.open === command.on
        ? view
        : { ...view, signup: { ...view.signup, open: command.on } };
    case 'turns':
      return view.turns === command.on ? view : { ...view, turns: command.on };
    case 'wheel':
      return view.wheel === command.wheel ? view : { ...view, wheel: command.wheel };
    case 'shout':
      return withStatus({ shout: { text: command.text, confetti: command.confetti === true } });
    case 'shout-down':
      return withStatus({ shout: null });
    case 'swap': {
      const entry = queue.find((e) => e.id === command.entry);
      if (!entry) return view;
      return withQueue(
        showQueueReducer(queue, {
          type: 'swap',
          id: command.entry,
          source: command.source,
          stage: entry.status === 'playing',
        })
      );
    }
    default: {
      const _never: never = command;
      return _never;
    }
  }
}
