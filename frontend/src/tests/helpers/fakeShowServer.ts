/**
 * A server that keeps a show's night the way the real one does (`services/show_night`): the
 * saved queue with its revision, which host screen is the host, and the inbox of sign-ups.
 * Tests drive it through `fetch`, and reach into it to play the part of another device or
 * of a guest's phone.
 *
 * It also passes a remote's commands on, as `services/show_remote` does: a test of the host
 * screen plays the phone (`remoteAsks`), a test of the remote plays the host screen
 * (`hostScreenSays`, `hostScreenRuns`).
 */

import { vi } from 'vitest';
import { DEFAULT_SIGNUP, asSignupSettings, type ShowChange } from '../../utils/showNight';
import type { ShowQueue, ShowSource } from '../../utils/showQueue';
import { cleanWheel, type RouletteWheel } from '../../utils/showRoulette';
import {
  IDLE_STATUS,
  applyCommand,
  type HostStatus,
  type RemoteCommand,
  type RemoteView,
  type SentCommand,
} from '../../utils/showRemote';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export interface FakeSignup {
  id: string;
  singer: string;
  /** Who sings it with them, for a duet or a group. */
  partners?: string[];
  source: ShowSource;
  device: string;
  /** The guest said it is their first time singing here. */
  first?: true;
}

export interface FakeShowServer {
  night: {
    rev: number;
    title: string;
    /** The night's theme; '' for none. */
    theme: string;
    turns: boolean;
    /** What the roulette's wheel holds. */
    wheel: RouletteWheel;
    queue: ShowQueue;
    saved_at: number;
    signup: {
      open: boolean;
      auto: boolean;
      on_stage: boolean;
      code: string;
      first_timers?: boolean;
    };
    inbox: FakeSignup[];
    /** Sign-ups their singers took back, until the host screen says it has heard. */
    cancels: string[];
    /** What singers asked to change about their own songs, until the host screen says it
     *  has heard. */
    changes: ShowChange[];
  };
  /** The host screen that has the show, as the server knows it. */
  host: string | null;
  /** Whether that screen said a song was on stage when it was last heard from, and how many
   *  seconds ago that was: what a screen that is not the host is told. */
  hostPlaying: boolean;
  hostQuiet: number;
  /** While true no request is answered: the venue's connection is down. */
  away: boolean;
  /** Every save the server took, in order. */
  saves: Array<Record<string, unknown>>;
  /** What each heartbeat said. */
  beats: Array<{ host: string; room: unknown; playing: boolean; take: boolean }>;
  /** The ids each acknowledgement named. */
  taken: string[][];
  /** The sign-ups each acknowledgement said the host turned away. */
  turnedAway: string[][];
  /** The taken-back sign-ups each acknowledgement said it had heard of. */
  heard: string[][];
  /** What the host's phone and the host screen say to each other. */
  remote: {
    /** A remote has read the night lately. */
    watching: boolean;
    /** Commands no host screen has acknowledged. */
    waiting: SentCommand[];
    /** Every command a remote sent, in order. */
    sent: SentCommand[];
    /** What the host screen last said of its player, as it sent it. */
    status: Record<string, unknown> | null;
    /** How old that is, in seconds. */
    age: number;
    /** The command ids each heartbeat acknowledged. */
    ran: string[][];
    /** The next command is refused with this, once. */
    refuse: string | null;
  };
  /** The host's phone asks for something: the next heartbeat hands it over. */
  remoteAsks: (command: RemoteCommand, id?: string) => SentCommand;
  /** A host screen on another device is there, with this to say of its player. */
  hostScreenSays: (status?: Partial<HostStatus>) => void;
  /** That host screen carries out what waits, saves the night and says so. */
  hostScreenRuns: () => void;
  /** A guest's phone leaves a sign-up. */
  guestSignsUp: (singer: string, source: ShowSource, id?: string) => FakeSignup;
  /** A guest takes a sign-up back: it leaves the inbox, and the host is told. */
  guestTakesBack: (id: string) => void;
  /** A guest picks another song for a sign-up: one in the inbox gets it there and then,
   *  and the host is told either way. Answers the change's id. */
  guestChangesSong: (id: string, source: ShowSource) => string;
  /** A guest lets the singer behind them go first: the host is told. Answers the change's
   *  id. */
  guestGoesLater: (id: string) => string;
  /** Another device saves the night: it is the host from then on. */
  savedElsewhere: (queue: ShowQueue, title?: string) => void;
}

export const VIDEO: ShowSource = {
  kind: 'youtube',
  videoId: 'a3vO3thiYV4',
  title: 'Dancing Queen',
  artist: 'Zoom Karaoke',
  duration: 200,
};

/** A host screen's status as the server tells a phone: with its age, and the walk-up song,
 *  which the host screen writes `walkUp`, as `walkup`. */
function toldStatus(status: Record<string, unknown>, age: number): Record<string, unknown> {
  const { walkUp, ...rest } = status;
  return { ...rest, walkup: walkUp ?? null, age };
}

/** Installs the server as `fetch`. `other` answers every address the night does not use. */
export function installFakeShowServer(
  other: (url: string, init?: RequestInit) => Response | undefined = () => undefined
): FakeShowServer {
  let made = 0;
  const server: FakeShowServer = {
    night: {
      rev: 0,
      title: 'Karaoke night',
      theme: '',
      turns: true,
      wheel: 'videos',
      queue: [],
      saved_at: 0,
      signup: { open: false, auto: false, on_stage: true, code: '' },
      inbox: [],
      cancels: [],
      changes: [],
    },
    host: null,
    hostPlaying: false,
    hostQuiet: 0,
    away: false,
    saves: [],
    beats: [],
    taken: [],
    turnedAway: [],
    heard: [],
    remote: {
      watching: false,
      waiting: [],
      sent: [],
      status: null,
      age: 0.2,
      ran: [],
      refuse: null,
    },
    remoteAsks(command, id) {
      made += 1;
      const sent = { ...command, id: id ?? `cmd-${made}` } as SentCommand;
      server.remote.watching = true;
      server.remote.waiting.push(sent);
      server.remote.sent.push(sent);
      return sent;
    },
    hostScreenSays(status = {}) {
      server.host = server.host ?? 'karaoke-computer';
      server.remote.status = { ...IDLE_STATUS, ...status };
    },
    hostScreenRuns() {
      const said = server.remote.status as HostStatus | null;
      let view: RemoteView = {
        queue: server.night.queue,
        inbox: server.night.inbox,
        turns: server.night.turns,
        wheel: server.night.wheel,
        signup: asSignupSettings(server.night.signup) ?? DEFAULT_SIGNUP,
        status: said,
      };
      for (const command of server.remote.waiting) view = applyCommand(view, command);
      server.remote.waiting = [];
      server.remote.status = view.status && { ...view.status };
      server.night = {
        ...server.night,
        queue: view.queue,
        inbox: view.inbox as FakeSignup[],
        turns: view.turns,
        wheel: view.wheel,
        signup: view.signup,
        rev: server.night.rev + 1,
        saved_at: now(),
      };
    },
    guestTakesBack(id) {
      server.night.inbox = server.night.inbox.filter((signup) => signup.id !== id);
      server.night.cancels = [...server.night.cancels.filter((c) => c !== id), id];
    },
    guestChangesSong(id, source) {
      made += 1;
      const change = { id: `c${made}`, entry: id, kind: 'song' as const, source };
      server.night.inbox = server.night.inbox.map((signup) =>
        signup.id === id ? { ...signup, source } : signup
      );
      server.night.changes = [
        ...server.night.changes.filter((c) => !(c.entry === id && c.kind === 'song')),
        change,
      ];
      return change.id;
    },
    guestGoesLater(id) {
      made += 1;
      const change = { id: `c${made}`, entry: id, kind: 'later' as const };
      server.night.changes = [...server.night.changes, change];
      return change.id;
    },
    guestSignsUp(singer, source, id) {
      made += 1;
      const signup: FakeSignup = {
        id: id ?? `g${made}`,
        singer,
        source,
        device: `phone-${made}`,
      };
      server.night.inbox.push(signup);
      return signup;
    },
    savedElsewhere(queue, title = server.night.title) {
      server.host = 'another-device';
      server.night = { ...server.night, queue, title, rev: server.night.rev + 1, saved_at: now() };
    },
  };
  const now = () => Math.floor(Date.now() / 1000);
  const view = (host: string) => ({
    ...server.night,
    night: 'n1',
    host_on: server.host !== null,
    host_here: server.host === null || server.host === host,
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (server.away) throw new TypeError('Failed to fetch');
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.startsWith('/api/show/night')) {
        if (init?.method === 'PUT') {
          const host = String(body.host);
          if (server.host !== null && server.host !== host) {
            return json({ detail: 'elsewhere', reason: 'host', night: view(host) }, 409);
          }
          if (body.rev !== server.night.rev) {
            return json({ detail: 'stale', reason: 'revision', night: view(host) }, 409);
          }
          server.saves.push(body);
          server.host = host;
          const signup = { ...server.night.signup, ...(body.signup as object) };
          if (body.new_code || (signup.open && !signup.code)) {
            signup.code = `CODE${server.saves.length}`;
          }
          server.night = {
            ...server.night,
            rev: server.night.rev + 1,
            title: String(body.title),
            // Left out by a host screen from before the themes: the night keeps its own
            theme: typeof body.theme === 'string' ? body.theme : server.night.theme,
            turns: body.turns !== false,
            // Left out by a host screen from before the setting: the night keeps its own
            wheel: body.wheel === undefined ? server.night.wheel : cleanWheel(body.wheel),
            queue: body.queue as ShowQueue,
            saved_at: now(),
            signup,
            inbox: body.new_night ? [] : server.night.inbox,
            cancels: body.new_night ? [] : server.night.cancels,
            changes: body.new_night ? [] : server.night.changes,
          };
          return json(view(host));
        }
        return json(view(new URL(url, 'http://x').searchParams.get('host') ?? ''));
      }
      if (url === '/api/show/host') {
        const host = String(body.host);
        server.beats.push({
          host,
          room: body.room,
          playing: body.playing === true,
          take: body.take === true,
        });
        if (body.take === true || server.host === null) server.host = host;
        const here = server.host === host;
        if (here) {
          if (body.status) server.remote.status = body.status as Record<string, unknown>;
          const ran = (body.ran as string[] | undefined) ?? [];
          if (ran.length > 0) {
            server.remote.ran.push(ran);
            server.remote.waiting = server.remote.waiting.filter((c) => !ran.includes(c.id));
          }
        }
        return json({
          host_here: here,
          // What a screen that is not the host is told of the one that is
          ...(here ? {} : { host_playing: server.hostPlaying, host_quiet: server.hostQuiet }),
          rev: server.night.rev,
          signup: server.night.signup,
          inbox: server.night.inbox,
          cancels: server.night.cancels,
          changes: server.night.changes,
          remote: here && server.remote.watching,
          commands: here ? server.remote.waiting : [],
        });
      }
      if (url.startsWith('/api/show/remote/commands')) {
        if (server.remote.refuse) {
          const detail = server.remote.refuse;
          server.remote.refuse = null;
          return json({ detail }, 409);
        }
        if (server.host === null) return json({ detail: 'No host screen is running.' }, 409);
        const { room: _room, ...command } = body;
        const sent = command as unknown as SentCommand;
        if (!server.remote.sent.some((c) => c.id === sent.id)) {
          server.remote.waiting.push(sent);
          server.remote.sent.push(sent);
        }
        return json({ id: sent.id, waiting: server.remote.waiting.map((c) => c.id) });
      }
      if (url.startsWith('/api/show/remote')) {
        server.remote.watching = true;
        const { cancels: _cancels, changes: _changes, ...night } = server.night;
        return json({
          ...night,
          night: 'n1',
          host_on: server.host !== null,
          status: server.remote.status ? toldStatus(server.remote.status, server.remote.age) : null,
          waiting: server.remote.waiting.map((c) => c.id),
        });
      }
      if (url === '/api/show/signups/taken') {
        const ids = (body.ids as string[] | undefined) ?? [];
        const heard = (body.heard as string[] | undefined) ?? [];
        const away = (body.away as string[] | undefined) ?? [];
        if (ids.length > 0) server.taken.push(ids);
        if (heard.length > 0) server.heard.push(heard);
        if (away.length > 0) server.turnedAway.push(away);
        server.night.inbox = server.night.inbox.filter((signup) => !ids.includes(signup.id));
        server.night.cancels = server.night.cancels.filter((id) => !heard.includes(id));
        server.night.changes = server.night.changes.filter((c) => !heard.includes(c.id));
        return json({ inbox: server.night.inbox });
      }
      return other(url, init) ?? json({});
    })
  );
  return server;
}
