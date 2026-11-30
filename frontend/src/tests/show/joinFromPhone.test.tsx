/**
 * Signing up from a phone (`/?join=CODE`): a guest types their name, finds their song, signs
 * up, is told to see the host, and then sees their place in the line. And the sheet of slips
 * that carries the venue's code.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp, LINE_POLL_MS } from '../../components/join/JoinApp';
import { SLIPS_PER_SHEET, SlipsSheet } from '../../components/join/SlipsSheet';
import { JOIN_DEVICE_STORAGE_KEY, JOIN_NAME_STORAGE_KEY } from '../../utils/showJoin';

const CODE = 'K7Q2M9XD';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Sent {
  url: string;
  method: string;
  code: string | null;
  credentials?: RequestCredentials;
  body: Record<string, unknown>;
}

/** The venue's server as a guest reaches it. */
function venue() {
  const state = {
    line: {
      title: 'Friday at Sluggos',
      open: true,
      held: true,
      host_on: true,
      now: { singer: 'Ana', title: 'Halo' } as { singer: string; title: string } | null,
      waiting: [{ singer: 'Bo', title: 'Jolene', yours: false }],
      pending: [] as Array<{ singer: string; title: string }>,
      limit: 3,
    },
    refuse: null as null | { status: number; detail: string },
    signUpRefusal: null as null | { status: number; detail: string },
    sent: [] as Sent[],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      state.sent.push({
        url,
        method: init?.method ?? 'GET',
        code: headers.get('X-Join-Code'),
        credentials: init?.credentials,
        body,
      });
      if (state.refuse) return json({ detail: state.refuse.detail }, state.refuse.status);
      if (url.startsWith('/api/show/line')) return json(state.line);
      if (url === '/api/show/search') {
        return json({
          results: [
            {
              id: 'a3vO3thiYV4',
              title: 'Dancing Queen (Karaoke)',
              artist: 'Zoom Karaoke',
              duration: 231,
              thumbnail: 'https://i.ytimg.com/vi/a3vO3thiYV4/hq.jpg',
            },
          ],
        });
      }
      if (url === '/api/show/songs') {
        return json({
          songs: [
            { id: 'song1', title: 'Neon Skyline', artist: 'The Midnight Static', duration: 62 },
            { id: 'song2', title: 'Harbor Lights', artist: 'Coastline Echo', duration: 62 },
          ],
        });
      }
      if (url === '/api/show/signups') {
        if (state.signUpRefusal) {
          return json({ detail: state.signUpRefusal.detail }, state.signUpRefusal.status);
        }
        const source = body.source as { title: string };
        state.line.pending.push({ singer: String(body.singer), title: source.title });
        return json({
          signup: { id: 'g1', singer: body.singer, title: source.title },
          line: state.line,
        });
      }
      return json({});
    })
  );
  return state;
}

const signUps = (state: ReturnType<typeof venue>) =>
  state.sent.filter((request) => request.url === '/api/show/signups');

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const nextLook = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(LINE_POLL_MS + 50);
  });

async function pickTheVideo(typing: ReturnType<typeof user>, name = 'Dana') {
  if (name) await typing.type(screen.getByRole('textbox', { name: 'Your name' }), name);
  await typing.type(screen.getByRole('textbox', { name: 'Song or artist' }), 'dancing queen');
  await typing.click(screen.getByRole('button', { name: 'Search' }));
  await typing.click(
    await screen.findByRole('button', { name: 'Pick the video Dancing Queen (Karaoke)' })
  );
}

describe('a guest’s page', () => {
  it('shows the night and the line, with nothing but the venue’s code', async () => {
    const state = venue();
    render(<JoinApp code={CODE} />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' })
    ).toBeVisible();
    expect(screen.getByTestId('join-now')).toHaveTextContent('Singing now: Ana · Halo');
    expect(within(screen.getByTestId('join-line')).getByText('Bo')).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Sign up · Friday at Sluggos'));
    // Every request carries the code and no cookie of a studio's
    expect(state.sent.every((request) => request.code === CODE)).toBe(true);
    expect(state.sent.every((request) => request.credentials === 'omit')).toBe(true);
    const device = localStorage.getItem(JOIN_DEVICE_STORAGE_KEY)!;
    expect(state.sent[0].url).toBe(`/api/show/line?device=${device}`);
  });

  it('signs up with a name and a karaoke video, and is told to see the host', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    await pickTheVideo(typing);

    // Picked, not yet sent: one more press
    expect(screen.getByTestId('join-picked')).toHaveTextContent('Dancing Queen (Karaoke)');
    expect(signUps(state)).toHaveLength(0);

    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    expect(await screen.findByRole('heading', { name: 'You are signed up' })).toBeInTheDocument();
    expect(screen.getByTestId('join-pending')).toHaveTextContent(
      'Now tell the host. They add you to the line, and take your ticket if this venue uses them.'
    );
    const [sent] = signUps(state);
    expect(sent.body).toMatchObject({
      singer: 'Dana',
      device: localStorage.getItem(JOIN_DEVICE_STORAGE_KEY),
      source: { kind: 'youtube', videoId: 'a3vO3thiYV4', title: 'Dancing Queen (Karaoke)' },
    });
    // The name is kept for the next song
    expect(localStorage.getItem(JOIN_NAME_STORAGE_KEY)).toBe('Dana');
  });

  it('shows the phone its place once the host has added it', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await pickTheVideo(typing);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));
    await screen.findByTestId('join-pending');

    // The host took the ticket and pressed Add
    state.line.pending = [];
    state.line.waiting = [
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Dana', title: 'Dancing Queen (Karaoke)', yours: true },
    ];
    await nextLook();

    expect(await screen.findByTestId('join-place')).toHaveTextContent('You are 2nd in the line.');
    expect(screen.queryByTestId('join-pending')).not.toBeInTheDocument();
    const mine = within(screen.getByTestId('join-line')).getByText('Dana').closest('li')!;
    expect(mine).toHaveAttribute('aria-current', 'true');
    expect(mine).toHaveTextContent('You');
  });

  it('asks for a name before a song can be picked', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    await pickTheVideo(typing, '');

    expect(screen.getByRole('alert')).toHaveTextContent('Type your name first');
    expect(screen.getByRole('textbox', { name: 'Your name' })).toHaveFocus();
    expect(screen.queryByTestId('join-picked')).not.toBeInTheDocument();
    expect(signUps(state)).toHaveLength(0);
  });

  it('offers the venue’s own songs, found as they are typed', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), 'Dana');

    await typing.click(screen.getByRole('tab', { name: 'Songs made here' }));
    await typing.type(
      await screen.findByRole('textbox', { name: 'Find in the venue’s songs' }),
      'harbor'
    );

    const list = await screen.findByTestId('join-songs');
    expect(within(list).getByText('Harbor Lights')).toBeInTheDocument();
    expect(within(list).queryByText('Neon Skyline')).not.toBeInTheDocument();

    await typing.click(screen.getByRole('button', { name: 'Pick the song Harbor Lights' }));
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    await screen.findByRole('heading', { name: 'You are signed up' });
    expect(signUps(state)[0].body).toMatchObject({
      source: { kind: 'library', projectId: 'song2', title: 'Harbor Lights' },
    });
  });

  it('says the venue’s reason when a sign-up is refused, and keeps the song picked', async () => {
    const state = venue();
    state.signUpRefusal = { status: 409, detail: 'You have 3 songs waiting already.' };
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await pickTheVideo(typing);

    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('You have 3 songs waiting already.');
    expect(screen.getByTestId('join-picked')).toBeInTheDocument();
  });

  it('stops offering songs once the phone has its share waiting', async () => {
    const state = venue();
    state.line.waiting = [
      { singer: 'Dana', title: 'One', yours: true },
      { singer: 'Dana', title: 'Two', yours: true },
    ];
    state.line.pending = [{ singer: 'Dana', title: 'Three' }];
    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-limit')).toHaveTextContent('You have 3 songs waiting');
    expect(screen.queryByRole('textbox', { name: 'Your name' })).not.toBeInTheDocument();
    expect(screen.getByTestId('join-place')).toHaveTextContent('You are next.');
  });

  it('says so when the code is not in use, and comes back when sign-up opens', async () => {
    const state = venue();
    state.refuse = { status: 403, detail: 'This sign-up code is not in use.' };
    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-ended')).toHaveTextContent(
      'Sign-up is not open with this code right now.'
    );
    expect(screen.queryByRole('textbox', { name: 'Your name' })).not.toBeInTheDocument();

    state.refuse = null;
    await nextLook();

    await waitFor(() => expect(screen.queryByTestId('join-ended')).not.toBeInTheDocument());
    expect(screen.getByRole('textbox', { name: 'Your name' })).toBeInTheDocument();
  });
});

describe('the sheet of slips', () => {
  it('has eight slips, each with the venue’s code and lines to write on', () => {
    render(<SlipsSheet code={CODE} />);

    const slips = screen.getAllByTestId('slip');
    expect(slips).toHaveLength(SLIPS_PER_SHEET);
    const address = `${window.location.origin}/?join=${CODE}`;
    for (const slip of slips) {
      expect(slip.querySelector('svg')).toHaveAttribute('data-qr-value', address);
      expect(slip).toHaveTextContent('Karaoke sign-up');
      expect(slip).toHaveTextContent('NameArtistSong');
    }
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
  });

  it('prints when asked', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<SlipsSheet code={CODE} />);

    await user().click(screen.getByRole('button', { name: 'Print' }));

    expect(print).toHaveBeenCalledTimes(1);
  });
});
