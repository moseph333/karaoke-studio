/**
 * A server that keeps a show's night the way the real one does (`services/show_night`): the
 * saved queue with its revision, which host screen is the host, and the inbox of sign-ups.
 * Tests drive it through `fetch`, and reach into it to play the part of another device or
 * of a guest's phone.
 */

import { vi } from 'vitest';
import type { ShowQueue, ShowSource } from '../../utils/showQueue';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export interface FakeSignup {
  id: string;
  singer: string;
  source: ShowSource;
  device: string;
}

export interface FakeShowServer {
  night: {
    rev: number;
    title: string;
    /** The night's holiday theme; '' for none. */
    theme: string;
    turns: boolean;
    queue: ShowQueue;
    saved_at: number;
    signup: { open: boolean; auto: boolean; on_stage: boolean; code: string };
    inbox: FakeSignup[];
    /** Sign-ups their singers took back, until the host screen says it has heard. */
    cancels: string[];
  };
  /** The host screen that has the show, as the server knows it. */
  host: string | null;
  /** While true no request is answered: the venue's connection is down. */
  away: boolean;
  /** Every save the server took, in order. */
  saves: Array<Record<string, unknown>>;
  /** What each heartbeat said. */
  beats: Array<{ host: string; room: unknown; playing: boolean; take: boolean }>;
  /** The ids each acknowledgement named. */
  taken: string[][];
  /** The taken-back sign-ups each acknowledgement said it had heard of. */
  heard: string[][];
  /** A guest's phone leaves a sign-up. */
  guestSignsUp: (singer: string, source: ShowSource, id?: string) => FakeSignup;
  /** A guest takes a sign-up back: it leaves the inbox, and the host is told. */
  guestTakesBack: (id: string) => void;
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
      queue: [],
      saved_at: 0,
      signup: { open: false, auto: false, on_stage: true, code: '' },
      inbox: [],
      cancels: [],
    },
    host: null,
    away: false,
    saves: [],
    beats: [],
    taken: [],
    heard: [],
    guestTakesBack(id) {
      server.night.inbox = server.night.inbox.filter((signup) => signup.id !== id);
      server.night.cancels = [...server.night.cancels.filter((c) => c !== id), id];
    },
    guestSignsUp(singer, source, id) {
      made += 1;
      const signup = { id: id ?? `g${made}`, singer, source, device: `phone-${made}` };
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
            queue: body.queue as ShowQueue,
            saved_at: now(),
            signup,
            inbox: body.new_night ? [] : server.night.inbox,
            cancels: body.new_night ? [] : server.night.cancels,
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
        return json({
          host_here: server.host === host,
          rev: server.night.rev,
          signup: server.night.signup,
          inbox: server.night.inbox,
          cancels: server.night.cancels,
        });
      }
      if (url === '/api/show/signups/taken') {
        const ids = (body.ids as string[] | undefined) ?? [];
        const heard = (body.heard as string[] | undefined) ?? [];
        if (ids.length > 0) server.taken.push(ids);
        if (heard.length > 0) server.heard.push(heard);
        server.night.inbox = server.night.inbox.filter((signup) => !ids.includes(signup.id));
        server.night.cancels = server.night.cancels.filter((id) => !heard.includes(id));
        return json({ inbox: server.night.inbox });
      }
      return other(url, init) ?? json({});
    })
  );
  return server;
}
