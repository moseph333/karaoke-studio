/**
 * On a guest's phone (`/?join=CODE`), before anything is searched for: the songs this phone
 * signed up for and sang here before, and the ones the room sings most, each picked with one
 * press and signed up for like a search result.
 */

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp } from '../../components/join/JoinApp';
import { sungNote } from '../../utils/showHistory';
import { JOIN_DEVICE_STORAGE_KEY, JOIN_NAME_STORAGE_KEY } from '../../utils/showJoin';

const CODE = 'K7Q2M9XD';
const FRIDAY = 1_764_360_000;

const QUEEN = {
  kind: 'youtube',
  videoId: 'WHayJZ3eMcE',
  title: 'ABBA - Dancing Queen (Karaoke Version)',
  artist: 'Sing King',
  duration: 231,
  thumbnail: 'https://i.ytimg.com/vi/WHayJZ3eMcE/mqdefault.jpg',
};
const JOLENE = {
  kind: 'youtube',
  videoId: 'dQw4w9WgXcQ',
  title: 'Dolly Parton - Jolene (Karaoke Version)',
  artist: 'Sing King',
};
const NEON = {
  kind: 'library',
  projectId: 'song1',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
};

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
function venue(sung: unknown = { yours: [], most: [] }) {
  const state = {
    line: {
      title: 'Friday at Sluggos',
      open: true,
      held: true,
      host_on: true,
      now: null,
      waiting: [] as Array<Record<string, unknown>>,
      pending: [] as Array<{ id: string; singer: string; title: string }>,
      limit: 3,
    },
    /** What `GET /api/show/sung-here` answers; a Response is answered as it is. */
    sung,
    sent: [] as Sent[],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      state.sent.push({
        url,
        method: init?.method ?? 'GET',
        code: new Headers(init?.headers).get('X-Join-Code'),
        credentials: init?.credentials,
        body,
      });
      if (url.startsWith('/api/show/line')) return json(state.line);
      if (url.startsWith('/api/show/sung-here')) {
        return state.sung instanceof Response ? state.sung : json(state.sung);
      }
      if (url === '/api/show/search') {
        return json({
          results: [
            {
              id: 'a3vO3thiYV4',
              title: 'Dancing Queen (Karaoke)',
              artist: 'Zoom Karaoke',
              duration: 231,
              thumbnail: null,
              views: 217084,
              karaoke: true,
              notes: [],
            },
          ],
        });
      }
      if (url === '/api/show/signups') {
        const source = body.source as { title: string };
        const id = `g${state.line.pending.length + 1}`;
        state.line.pending.push({ id, singer: String(body.singer), title: source.title });
        return json({ signup: { id, singer: body.singer, title: source.title }, line: state.line });
      }
      return json({});
    })
  );
  return state;
}

const signUps = (state: ReturnType<typeof venue>) =>
  state.sent.filter((request) => request.url === '/api/show/signups');

async function open() {
  render(<JoinApp code={CODE} />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
}

const rows = (testId: string) =>
  within(screen.getByTestId(testId))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a guest’s page offers what was sung here before', () => {
  it('lists the phone’s own songs and the room’s most sung, before any search', async () => {
    const state = venue({
      yours: [
        { source: QUEEN, times: 2, last_at: FRIDAY },
        { source: NEON, times: 1, last_at: FRIDAY - 7 * 24 * 3600 },
      ],
      most: [{ source: JOLENE, times: 9 }],
    });

    await open();

    await screen.findByTestId('join-sung-yours');
    expect(within(screen.getByTestId('join-sung-yours')).getByRole('heading')).toHaveTextContent(
      'You sang these here'
    );
    expect(rows('join-sung-yours')).toEqual([
      `ABBA - Dancing Queen (Karaoke Version)${sungNote({ times: 2, lastAt: FRIDAY })}Pick`,
      `Neon SkylineThe Midnight Static · ${sungNote({ times: 1, lastAt: FRIDAY - 7 * 24 * 3600 })}Pick`,
    ]);
    expect(within(screen.getByTestId('join-sung-most')).getByRole('heading')).toHaveTextContent(
      'Sung most here'
    );
    expect(rows('join-sung-most')).toEqual([
      'Dolly Parton - Jolene (Karaoke Version)Sung 9 times herePick',
    ]);
    // Asked like everything else a guest asks: the venue's code, this phone, no cookie
    const [asked] = state.sent.filter((request) => request.url.startsWith('/api/show/sung-here'));
    expect(asked.url).toBe(
      `/api/show/sung-here?device=${localStorage.getItem(JOIN_DEVICE_STORAGE_KEY)}`
    );
    expect(asked.code).toBe(CODE);
    expect(asked.credentials).toBe('omit');
  });

  it('signs the phone up for its own song again, with one press and a name', async () => {
    localStorage.setItem(JOIN_NAME_STORAGE_KEY, 'Dana');
    const state = venue({ yours: [{ source: QUEEN, times: 1, last_at: FRIDAY }], most: [] });
    const typing = userEvent.setup();
    await open();

    await typing.click(
      await screen.findByRole('button', {
        name: 'Pick your song ABBA - Dancing Queen (Karaoke Version)',
      })
    );

    expect(screen.getByTestId('join-picked')).toHaveTextContent(QUEEN.title);
    expect(signUps(state)).toHaveLength(0);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    expect(await screen.findByRole('heading', { name: 'You are signed up' })).toBeInTheDocument();
    expect(signUps(state)[0].body).toMatchObject({
      singer: 'Dana',
      source: { kind: 'youtube', videoId: QUEEN.videoId, title: QUEEN.title, artist: 'Sing King' },
    });
    // The lists are there again for another song
    expect(screen.getByTestId('join-sung-yours')).toBeInTheDocument();
  });

  it('asks for a name before one of the most sung can be picked', async () => {
    const state = venue({ yours: [], most: [{ source: NEON, times: 4 }] });
    const typing = userEvent.setup();
    await open();
    const pick = await screen.findByRole('button', { name: 'Pick the favourite Neon Skyline' });

    await typing.click(pick);

    expect(screen.getByRole('alert')).toHaveTextContent('Type your name first');
    expect(screen.getByRole('textbox', { name: 'Your name' })).toHaveFocus();

    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), 'Sam');
    await typing.click(pick);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Sam' }));

    await waitFor(() => expect(signUps(state)).toHaveLength(1));
    expect(signUps(state)[0].body).toMatchObject({
      singer: 'Sam',
      source: { kind: 'library', projectId: 'song1', title: 'Neon Skyline' },
    });
  });

  it('makes way for what a search finds', async () => {
    venue({ yours: [{ source: QUEEN, times: 1, last_at: FRIDAY }], most: [] });
    const typing = userEvent.setup();
    await open();
    await screen.findByTestId('join-sung-yours');

    await typing.type(screen.getByRole('textbox', { name: 'Song or artist' }), 'dancing queen');
    await typing.click(screen.getByRole('button', { name: 'Search' }));

    await screen.findByRole('button', { name: 'Pick the video Dancing Queen (Karaoke)' });
    expect(screen.queryByTestId('join-sung-yours')).toBeNull();
  });

  it('shows four of a long list, and the rest when asked', async () => {
    const yours = Array.from({ length: 6 }, (_, n) => ({
      source: { ...JOLENE, videoId: `video00000${n}`, title: `Song ${n + 1}` },
      times: 1,
      last_at: FRIDAY - n * 3600,
    }));
    venue({ yours, most: [] });
    const typing = userEvent.setup();
    await open();
    await screen.findByTestId('join-sung-yours');
    expect(rows('join-sung-yours')).toHaveLength(4);

    await typing.click(screen.getByRole('button', { name: 'Show all 6 of your songs' }));

    expect(rows('join-sung-yours')).toHaveLength(6);
    expect(screen.getByRole('button', { name: 'Show fewer of your songs' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('shows neither list on a phone that has not sung in a room that has no favourites', async () => {
    const state = venue();

    await open();

    await waitFor(() =>
      expect(state.sent.some((request) => request.url.startsWith('/api/show/sung-here'))).toBe(true)
    );
    expect(screen.queryByTestId('join-sung-yours')).toBeNull();
    expect(screen.queryByTestId('join-sung-most')).toBeNull();
    expect(screen.getByText('Search for the song and pick a karaoke video of it.')).toBeVisible();
  });

  it('does without them where the venue’s server cannot say', async () => {
    venue(json({ detail: 'Not found' }, 404));
    const typing = userEvent.setup();

    await open();

    // The page is as it was: a song is searched for
    await typing.type(screen.getByRole('textbox', { name: 'Song or artist' }), 'dancing queen');
    await typing.click(screen.getByRole('button', { name: 'Search' }));
    expect(
      await screen.findByRole('button', { name: 'Pick the video Dancing Queen (Karaoke)' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reads only what is a song from the answer', async () => {
    venue({
      yours: [{ source: { kind: 'youtube', title: 'No video' }, times: 1 }, null, 'nonsense'],
      most: [{ source: JOLENE }, { times: 3 }],
    });

    await open();

    await screen.findByTestId('join-sung-most');
    expect(screen.queryByTestId('join-sung-yours')).toBeNull();
    expect(rows('join-sung-most')).toEqual([
      'Dolly Parton - Jolene (Karaoke Version)Sung here beforePick',
    ]);
  });
});
