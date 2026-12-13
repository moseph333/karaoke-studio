/**
 * Loving a song from a guest's page: the song somebody else is singing is loved with one
 * press (`JoinLove`), the songs the phone loved are listed once they are sung and can be
 * taken out (`JoinLoved`), and a singer is told how many people loved their song while it
 * is on, never who.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp, LINE_POLL_MS } from '../../components/join/JoinApp';
import { LOVED_READ_DELAY_MS } from '../../components/join/JoinLoved';
import { asLine, peopleWords } from '../../utils/showJoin';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const FRIDAY = 1_764_360_000;

interface Now {
  singer: string;
  title: string;
  yours?: boolean;
  loved?: boolean;
  loves?: number;
}

interface Loved {
  id: string;
  singer: string;
  title: string;
  artist: string;
  kind: string;
  at: number;
  night: string;
}

function venue() {
  const state = {
    line: {
      title: 'Friday at Sluggos',
      theme: '',
      open: true,
      held: true,
      host_on: true,
      cheers: false,
      now: { singer: 'Ana', title: 'Halo' } as Now | null,
      waiting: [],
      pending: [],
      limit: 3,
      first_timers: false,
      sung: 0,
    },
    loved: [] as Loved[],
    refuse: null as string | null,
    sent: [] as Array<Record<string, unknown>>,
    removed: [] as string[],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.startsWith('/api/show/line')) return json(state.line);
      if (url === '/api/show/loves' && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        state.sent.push(body);
        if (state.refuse) return json({ detail: state.refuse }, 409);
        if (state.line.now) state.line.now = { ...state.line.now, loved: body.loved === true };
        return json(state.line);
      }
      if (url.startsWith('/api/show/loves/') && method === 'DELETE') {
        const id = url.split('/').pop()?.split('?')[0] ?? '';
        state.removed.push(id);
        state.loved = state.loved.filter((song) => song.id !== id);
        return json({ songs: state.loved });
      }
      if (url.startsWith('/api/show/loves')) return json({ songs: state.loved });
      return json({});
    })
  );
  return state;
}

let server: ReturnType<typeof venue>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = venue();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function open() {
  render(<JoinApp code="K7Q2M9XD" />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
}

const heart = () => screen.getByRole('button', { name: 'Love this song' });

describe('the line says what this phone loves', () => {
  it('reads the love of the song on stage, and how many love the singer’s own', () => {
    expect(asLine({ now: { singer: 'Ana', title: 'Halo', loved: true } }).now).toEqual({
      singer: 'Ana',
      title: 'Halo',
      loved: true,
    });
    expect(asLine({ now: { singer: 'Dana', title: 'Halo', yours: true, loves: 3 } }).now).toEqual({
      singer: 'Dana',
      title: 'Halo',
      yours: true,
      loves: 3,
    });
    // Nothing that is not one
    expect(asLine({ now: { singer: 'Ana', title: 'Halo', loved: 'yes', loves: -2 } }).now).toEqual({
      singer: 'Ana',
      title: 'Halo',
    });
  });

  it('says how many people in words', () => {
    expect(peopleWords(1)).toBe('1 person');
    expect(peopleWords(4)).toBe('4 people');
  });
});

describe('loving the song on stage', () => {
  it('loves it with one press, and takes the love back with another', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await open();

    expect(heart()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/never who/)).toBeInTheDocument();
    await user.click(heart());

    await waitFor(() => expect(heart()).toHaveAttribute('aria-pressed', 'true'));
    expect(server.sent).toEqual([{ device: expect.any(String), loved: true }]);
    expect(screen.getByText(/in your loved songs once it is sung/)).toBeInTheDocument();

    await user.click(heart());

    await waitFor(() => expect(heart()).toHaveAttribute('aria-pressed', 'false'));
    expect(server.sent[1]).toEqual({ device: expect.any(String), loved: false });
  });

  it('says in words why a love did not go through', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    server.refuse = 'Nobody is singing right now.';
    await open();

    await user.click(heart());

    expect(await screen.findByRole('alert')).toHaveTextContent('Nobody is singing right now.');
    expect(heart()).toHaveAttribute('aria-pressed', 'false');
  });

  it('is not offered while nobody sings', async () => {
    server.line.now = null;
    await open();

    expect(screen.queryByRole('button', { name: 'Love this song' })).not.toBeInTheDocument();
  });

  it('is not offered to the singer, who is told how many people love their song', async () => {
    server.line.now = { singer: 'Dana', title: 'Halo', yours: true };
    await open();

    expect(screen.queryByRole('button', { name: 'Love this song' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('join-loves')).not.toBeInTheDocument();

    server.line.now = { singer: 'Dana', title: 'Halo', yours: true, loves: 2 };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LINE_POLL_MS + 50);
    });

    expect(await screen.findByTestId('join-loves')).toHaveTextContent(
      '2 people loved your song so far.'
    );
  });
});

describe('the songs this phone loved', () => {
  const sung: Loved = {
    id: '0123456789abcdef',
    singer: 'Ana & Cy',
    title: 'ABBA - Dancing Queen (Karaoke Version)',
    artist: 'Sing King',
    kind: 'youtube',
    at: FRIDAY,
    night: 'Friday at Sluggos',
  };

  it('are not shown until there is one', async () => {
    await open();

    expect(screen.queryByTestId('join-loved')).not.toBeInTheDocument();
  });

  it('lists each by its song, who sang it and where, and takes one out', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    server.loved = [sung];
    await open();

    const list = await screen.findByTestId('join-loved');
    expect(within(list).getByRole('heading', { name: 'Songs you loved' })).toBeInTheDocument();
    expect(list).toHaveTextContent('ABBA - Dancing Queen');
    expect(list).toHaveTextContent('Sung by Ana & Cy');
    expect(list).toHaveTextContent('at Friday at Sluggos');
    expect(list).not.toHaveTextContent('Karaoke Version');

    await user.click(within(list).getByRole('button', { name: 'Remove ABBA - Dancing Queen' }));

    await waitFor(() => expect(screen.queryByTestId('join-loved')).not.toBeInTheDocument());
    expect(server.removed).toEqual([sung.id]);
  });

  it('are read again once the song on stage has been sung', async () => {
    await open();
    expect(screen.queryByTestId('join-loved')).not.toBeInTheDocument();

    server.loved = [sung];
    server.line.now = null;
    server.line.sung = 1;
    // The page looks at the line again, and reads the list a moment after it moved on
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LINE_POLL_MS + 50);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LOVED_READ_DELAY_MS + 50);
    });

    expect(await screen.findByTestId('join-loved')).toHaveTextContent('Dancing Queen');
  });
});
