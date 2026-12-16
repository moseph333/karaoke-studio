/**
 * A guest's phone while the night goes on (`/?join=CODE`): while somebody sings and the host
 * screen shows cheers, a bar at the foot of the page sends the shapes the guest taps; and
 * when the guest's own song is the next one, the head of the page says so and the phone
 * buzzes.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { JoinApp, LINE_POLL_MS } from '../../components/join/JoinApp';
import { CHEER_SEND_MS } from '../../components/join/JoinCheer';
import { CHEERS_PER_SEND } from '../../utils/showCheers';

const CODE = 'K7Q2M9XD';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface LineEntry {
  singer: string;
  title: string;
  yours?: boolean;
  id?: string;
  leaving?: boolean;
}

/** The venue's server, as far as these tests ask it. */
function venue() {
  const state = {
    line: {
      title: 'Friday at Sluggos',
      theme: '',
      open: true,
      held: true,
      host_on: true,
      now: { singer: 'Ana', title: 'Halo' } as LineEntry | null,
      waiting: [{ singer: 'Bo', title: 'Jolene', yours: false }] as LineEntry[],
      pending: [] as LineEntry[],
      limit: 3,
      sung: 0,
      cheers: true,
    },
    /** What each send of cheers carried. */
    cheers: [] as Array<{ device: unknown; cheers: Record<string, number>; code: string | null }>,
    /** How many of a send the venue takes; null takes them all. */
    takes: null as number | null,
    /** Sends are not answered: the venue's connection is down. */
    away: false,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/show/line')) return json(state.line);
      if (url === '/api/show/cheers') {
        if (state.away) throw new TypeError('Failed to fetch');
        const body = JSON.parse(String(init?.body)) as {
          device: unknown;
          cheers: Record<string, number>;
        };
        state.cheers.push({ ...body, code: new Headers(init?.headers).get('X-Join-Code') });
        const sent = Object.values(body.cheers).reduce((sum, n) => sum + n, 0);
        return json({ taken: state.takes ?? sent });
      }
      if (url.startsWith('/api/show/sung-here')) return json({ yours: [], most: [] });
      if (url.startsWith('/api/show/setlist')) return json({ songs: [] });
      return json({ detail: 'Not found' }, 404);
    })
  );
  return state;
}

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

async function openPage() {
  render(<JoinApp code={CODE} />);
  await pass(0);
}

const bar = () => screen.queryByTestId('join-cheer');
const tap = (name: string) =>
  fireEvent.click(within(bar() as HTMLElement).getByRole('button', { name: `Send: ${name}` }));

let server: ReturnType<typeof venue>;
let vibrate: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = venue();
  vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (navigator as unknown as { vibrate?: unknown }).vibrate;
});

describe('cheering the singer who is on', () => {
  it('offers four shapes at the foot of the page, named for the singer', async () => {
    await openPage();

    const cheer = bar() as HTMLElement;
    expect(cheer).toHaveAccessibleName('Cheer the singer on');
    expect(cheer).toHaveTextContent('Cheer Ana on');
    expect(
      within(cheer)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
    ).toEqual(['Send: Heart', 'Send: Star', 'Send: Fire', 'Send: Note']);
  });

  it('sends the first tap at once and the taps after it together', async () => {
    await openPage();

    tap('Heart');
    await pass(0);
    expect(server.cheers).toHaveLength(1);
    expect(server.cheers[0].cheers).toEqual({ heart: 1 });
    expect(server.cheers[0].code).toBe(CODE);
    expect(String(server.cheers[0].device).length).toBeGreaterThanOrEqual(8);

    tap('Heart');
    tap('Star');
    tap('Heart');
    await pass(0);
    // Not one request a tap: they wait for the next send
    expect(server.cheers).toHaveLength(1);

    await pass(CHEER_SEND_MS);
    expect(server.cheers).toHaveLength(2);
    expect(server.cheers[1].cheers).toEqual({ heart: 2, star: 1 });
    expect(screen.getByTestId('join-cheer-sent')).toHaveTextContent('4 on the big screen');
  });

  it('sends nothing while nothing is tapped', async () => {
    await openPage();

    await pass(CHEER_SEND_MS * 5);

    expect(server.cheers).toEqual([]);
  });

  it('counts only what the venue took', async () => {
    server.takes = 0;
    await openPage();

    tap('Fire');
    await pass(0);

    expect(server.cheers).toHaveLength(1);
    expect(screen.getByTestId('join-cheer-sent')).toHaveTextContent('Tap one');
  });

  it('holds back a finger that will not stop, and drops what a send could not carry', async () => {
    await openPage();

    for (let n = 0; n < 60; n += 1) tap('Note');
    await pass(CHEER_SEND_MS * 6);

    const sent = server.cheers.map((send) => send.cheers.note);
    expect(Math.max(...sent)).toBeLessThanOrEqual(CHEERS_PER_SEND);
    // The first tap went alone; no more waited than two sends carry
    expect(sent.reduce((sum, n) => sum + n, 0)).toBe(1 + CHEERS_PER_SEND * 2);
  });

  it('does not send a cheer again that did not get through', async () => {
    await openPage();
    server.away = true;

    tap('Heart');
    await pass(CHEER_SEND_MS * 3);
    server.away = false;
    await pass(CHEER_SEND_MS * 3);

    expect(server.cheers).toEqual([]);
    // And the page is none the worse: the next tap goes
    tap('Star');
    await pass(CHEER_SEND_MS);
    expect(server.cheers.map((send) => send.cheers)).toEqual([{ star: 1 }]);
  });

  it('is not offered while the host screen shows no cheers', async () => {
    server.line.cheers = false;
    await openPage();

    expect(bar()).toBeNull();
  });

  it('is not offered while nobody sings, and comes and goes with the song', async () => {
    server.line.now = null;
    server.line.cheers = false;
    await openPage();
    expect(bar()).toBeNull();

    server.line.now = { singer: 'Bo', title: 'Jolene' };
    server.line.cheers = true;
    await pass(LINE_POLL_MS);
    expect(bar()).toHaveTextContent('Cheer Bo on');

    server.line.now = null;
    server.line.cheers = false;
    await pass(LINE_POLL_MS);
    expect(bar()).toBeNull();
  });

  it('leaves the page room to end above the bar', async () => {
    await openPage();
    expect(screen.getByRole('main').className).toContain('pb-[calc(6.5rem');

    server.line.cheers = false;
    await pass(LINE_POLL_MS);
    expect(screen.getByRole('main').className).toContain('pb-[calc(2rem');
  });
});

describe('a guest’s turn', () => {
  const mine = { singer: 'Dana', title: 'Dancing Queen', yours: true, id: 'g1' };

  it('says they are next while somebody else sings, and buzzes once', async () => {
    server.line.waiting = [mine, { singer: 'Bo', title: 'Jolene', yours: false }];
    await openPage();

    const turn = screen.getByTestId('join-your-turn');
    expect(turn).toHaveAttribute('data-turn', 'next');
    expect(turn).toHaveTextContent('You are next');
    expect(turn).toHaveTextContent('Get ready: you sing after Ana.');
    expect(turn).toHaveTextContent('Dancing Queen');
    expect(vibrate).toHaveBeenCalledTimes(1);

    // The line is read again and says the same: no second buzz
    await pass(LINE_POLL_MS * 2);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('says they are up once the song before theirs is over, and buzzes again', async () => {
    server.line.waiting = [mine];
    await openPage();
    expect(vibrate).toHaveBeenCalledTimes(1);

    server.line.now = null;
    server.line.cheers = false;
    // A song has just ended: the singing is under way
    (server.line as { moving?: boolean }).moving = true;
    await pass(LINE_POLL_MS);

    const turn = screen.getByTestId('join-your-turn');
    expect(turn).toHaveAttribute('data-turn', 'up');
    expect(turn).toHaveTextContent('You are up');
    expect(turn).toHaveTextContent(
      'Nobody is on and your song is the next one. Head for the stage.'
    );
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(vibrate.mock.calls[1][0]).not.toEqual(vibrate.mock.calls[0][0]);
  });

  it('says they are first, not up, in a night nobody is singing through yet', async () => {
    // Doors open, house music on: the first to sign up, perhaps half an hour early
    server.line.now = null;
    server.line.cheers = false;
    server.line.waiting = [mine, { singer: 'Bo', title: 'Jolene', yours: false }];
    await openPage();

    const turn = screen.getByTestId('join-your-turn');
    expect(turn).toHaveAttribute('data-turn', 'first');
    expect(turn).toHaveTextContent('You are first');
    expect(turn).toHaveTextContent('The host calls you when the singing starts.');
    expect(turn).not.toHaveTextContent('Head for the stage');
    // One buzz, not the three that mean "go now"
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate.mock.calls[0][0]).toEqual([300]);
  });

  it('says nothing while somebody is ahead of them', async () => {
    server.line.waiting = [{ singer: 'Bo', title: 'Jolene', yours: false }, mine];
    await openPage();

    expect(screen.queryByTestId('join-your-turn')).toBeNull();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('goes away once they are on stage', async () => {
    server.line.waiting = [mine];
    await openPage();
    expect(screen.getByTestId('join-your-turn')).toBeInTheDocument();

    server.line.now = { singer: 'Dana', title: 'Dancing Queen' };
    server.line.waiting = [];
    await pass(LINE_POLL_MS);

    expect(screen.queryByTestId('join-your-turn')).toBeNull();
  });

  it('says so in words on a phone that cannot buzz', async () => {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    server.line.waiting = [mine];

    await openPage();

    expect(screen.getByTestId('join-your-turn')).toHaveTextContent('You are next');
  });
});
