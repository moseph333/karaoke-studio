/**
 * A guest's page while their own song is on stage. The line marks the song on stage as
 * the phone's own (`now.yours`): the page then says "You are on", does not ask the singer
 * to cheer for themselves, and no longer stands a "You are signed up" heading over an
 * empty list.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp, LINE_POLL_MS } from '../../components/join/JoinApp';
import { asLine, yourTurn } from '../../utils/showJoin';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

interface Waiting {
  singer: string;
  title: string;
  yours: boolean;
  id?: string;
}

function venue() {
  const state = {
    line: {
      title: 'Friday at Sluggos',
      theme: '',
      open: true,
      held: true,
      host_on: true,
      cheers: true,
      now: null as { singer: string; title: string; yours?: boolean } | null,
      waiting: [] as Waiting[],
      pending: [] as Array<{ id: string; singer: string; title: string }>,
      limit: 3,
      first_timers: false,
      sung: 0,
    },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.startsWith('/api/show/line')) return json(state.line);
      if (url === '/api/show/songs') {
        return json({
          songs: [
            { id: 'song1', title: 'Neon Skyline', artist: 'The Midnight Static', duration: 62 },
          ],
        });
      }
      if (url === '/api/show/signups') {
        const source = body.source as { title: string };
        state.line.pending.push({ id: 'g1', singer: String(body.singer), title: source.title });
        return json({ signup: { id: 'g1' }, line: state.line });
      }
      return json({});
    })
  );
  return state;
}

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

const nextLook = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(LINE_POLL_MS + 50);
  });

async function open() {
  render(<JoinApp code="K7Q2M9XD" />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
}

const turn = () => screen.queryByTestId('join-your-turn');
const mine = { singer: 'Dana', title: 'Neon Skyline', yours: true };

describe('the line says whose song is on', () => {
  it('reads the mark on the song on stage, and nothing else as one', () => {
    expect(asLine({ now: { ...mine } }).now).toEqual(mine);
    expect(asLine({ now: { singer: 'Ana', title: 'Halo' } }).now).toEqual({
      singer: 'Ana',
      title: 'Halo',
    });
    expect(asLine({ now: { singer: 'Ana', title: 'Halo', yours: 'yes' } }).now).toEqual({
      singer: 'Ana',
      title: 'Halo',
    });
  });

  it('is a turn of its own, ahead of a second song that waits', () => {
    const another = { singer: 'Dana', title: 'Jolene', yours: true, id: 'g2' };

    expect(yourTurn(asLine({ now: mine, waiting: [another] }))).toEqual({
      kind: 'on',
      song: 'Neon Skyline',
      key: 'on:Neon Skyline',
    });
    // Somebody else's song is on: the second song is next, as before
    expect(yourTurn(asLine({ now: { singer: 'Ana', title: 'Halo' }, waiting: [another] }))).toEqual(
      { kind: 'next', song: 'Jolene', after: 'Ana', key: 'g2' }
    );
  });
});

describe('a guest whose own song is on stage', () => {
  it('is told “You are on”, in words and aloud, and the phone does not buzz', async () => {
    server.line.now = mine;

    await open();

    const banner = turn() as HTMLElement;
    expect(banner).toHaveAttribute('data-turn', 'on');
    expect(within(banner).getByText('You are on')).toBeInTheDocument();
    expect(banner).toHaveTextContent('This is your song. The stage is yours.');
    expect(banner).toHaveTextContent('Neon Skyline');
    await vi.waitFor(() =>
      expect(screen.getByTestId('join-said')).toHaveTextContent(
        'You are on. This is your song. The stage is yours.'
      )
    );
    expect(vibrate).not.toHaveBeenCalled();
    // The line marks the singer as them
    expect(screen.getByTestId('join-now')).toHaveTextContent(
      'Singing now: Dana · Neon Skyline · You'
    );
  });

  it('is not asked to cheer for themselves', async () => {
    server.line.now = mine;

    await open();

    expect(screen.queryByTestId('join-cheer')).toBeNull();
    expect(screen.queryByText(/Cheer Dana on/)).toBeNull();
  });

  it('still cheers somebody else on, as everybody does', async () => {
    server.line.now = { singer: 'Ana', title: 'Halo' };

    await open();

    expect(screen.getByTestId('join-cheer')).toHaveTextContent('Cheer Ana on');
    expect(turn()).toBeNull();
  });

  it('has no “You are signed up” heading left over an empty list', async () => {
    const typing = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await open();
    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), 'Dana');
    await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
    await typing.click(await screen.findByRole('button', { name: 'Pick the song Neon Skyline' }));
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));
    await screen.findByRole('heading', { name: 'You are signed up' });

    // The host adds them and starts their song
    server.line.pending = [];
    server.line.now = mine;
    await nextLook();

    expect(turn()).toHaveAttribute('data-turn', 'on');
    expect(screen.queryByRole('heading', { name: 'You are signed up' })).toBeNull();
    expect(screen.queryByTestId('join-yours')).toBeNull();
    // The song's section offers a song as to somebody who has none waiting
    expect(screen.getByRole('heading', { name: 'Your song' })).toBeInTheDocument();

    // The song is over: the heading does not come back
    server.line.now = null;
    server.line.sung = 1;
    await nextLook();

    expect(turn()).toBeNull();
    expect(screen.queryByRole('heading', { name: 'You are signed up' })).toBeNull();
    expect(screen.queryByTestId('join-yours')).toBeNull();
  });

  it('keeps a second song of theirs listed, and does not call it next', async () => {
    server.line.now = mine;
    server.line.waiting = [{ singer: 'Dana', title: 'Jolene', yours: true, id: 'g2' }];

    await open();

    expect(turn()).toHaveAttribute('data-turn', 'on');
    expect(screen.queryByText('You are next')).toBeNull();
    const yours = screen.getByTestId('join-yours');
    expect(within(yours).getByRole('heading', { name: 'Your songs' })).toBeInTheDocument();
    expect(within(yours).getByText('Jolene')).toBeInTheDocument();
  });
});
