/**
 * A sign-up whose answer was lost on the venue's wifi: the guest presses again, and the
 * second try is the same sign-up to the venue. Each picked song's sign-up is named once
 * (`request`), and every try at it carries that name.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp } from '../../components/join/JoinApp';

const CODE = 'K7Q2M9XD';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const LINE = {
  title: 'Friday at Sluggos',
  theme: '',
  open: true,
  held: true,
  host_on: true,
  now: null,
  waiting: [],
  pending: [] as Array<{ id: string; singer: string; title: string }>,
  limit: 1,
  first_timers: false,
};

/** A venue whose answer to the first `lost` sign-ups never reaches the phone. */
function venue(lost: number) {
  const state = {
    line: { ...LINE, pending: [...LINE.pending] },
    /** What each sign-up that reached the venue carried. */
    asked: [] as Array<Record<string, unknown>>,
    /** The sign-ups the venue holds, by the name the phone gave each. */
    held: new Map<string, string>(),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/show/line')) return json(state.line);
      if (url === '/api/show/songs') {
        return json({
          songs: [
            { id: 'song1', title: 'Neon Skyline', artist: 'The Midnight Static', duration: 62 },
            { id: 'song2', title: 'Harbor Lights', artist: 'Coastline Echo', duration: 62 },
          ],
        });
      }
      if (url === '/api/show/signups') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        state.asked.push(body);
        const asked = String(body.request ?? '');
        // As the venue's server does: a sign-up it already has is answered, not added
        if (!state.held.has(asked)) {
          const id = `g${state.held.size + 1}`;
          state.held.set(asked, id);
          const source = body.source as { title: string };
          state.line.pending.push({ id, singer: String(body.singer), title: source.title });
        }
        if (state.asked.length <= lost) throw new TypeError('Failed to fetch');
        return json({ signup: { id: state.held.get(asked) }, line: state.line });
      }
      return json({});
    })
  );
  return state;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

async function pick(typing: ReturnType<typeof user>, song: string) {
  await typing.click(await screen.findByRole('button', { name: `Pick the song ${song}` }));
}

async function open(typing: ReturnType<typeof user>) {
  render(<JoinApp code={CODE} />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
  await typing.type(screen.getByRole('textbox', { name: 'Your name' }), 'Dana');
  await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
}

describe('a sign-up whose answer was lost', () => {
  it('is one sign-up when the guest presses again', async () => {
    const state = venue(1);
    const typing = user();
    await open(typing);
    await pick(typing, 'Neon Skyline');

    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    // The phone heard nothing, and keeps the song picked to try again
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('join-picked')).toHaveTextContent('Neon Skyline');

    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    expect(await screen.findByRole('heading', { name: 'You are signed up' })).toBeInTheDocument();
    expect(state.asked).toHaveLength(2);
    const [first, again] = state.asked.map((body) => String(body.request));
    expect(first.length).toBeGreaterThanOrEqual(8);
    expect(again).toBe(first);
    // Once in the line, though it was sent twice
    expect(state.line.pending.map((entry) => entry.title)).toEqual(['Neon Skyline']);
    expect(screen.getByTestId('join-own-songs').querySelectorAll('li')).toHaveLength(1);
  });

  it('names another song’s sign-up apart', async () => {
    const state = venue(1);
    state.line.limit = 3;
    const typing = user();
    await open(typing);
    await pick(typing, 'Neon Skyline');
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));
    await screen.findByRole('alert');

    // They change their mind about the song instead of trying again
    await typing.click(screen.getByRole('button', { name: 'Pick another' }));
    await pick(typing, 'Harbor Lights');
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    await screen.findByRole('heading', { name: 'You are signed up' });
    const [first, second] = state.asked.map((body) => String(body.request));
    expect(second).not.toBe(first);
  });

  it('names the next sign-up of the same song apart too', async () => {
    const state = venue(0);
    state.line.limit = 3;
    const typing = user();
    await open(typing);
    await pick(typing, 'Neon Skyline');
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));
    await screen.findByRole('heading', { name: 'You are signed up' });

    await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
    await pick(typing, 'Neon Skyline');
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    await vi.waitFor(() => expect(state.asked).toHaveLength(2));
    const [first, second] = state.asked.map((body) => String(body.request));
    expect(second).not.toBe(first);
  });
});
