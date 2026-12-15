/**
 * A guest's place in the line, on their phone (`/?join=CODE`): roughly how long the wait
 * is, another song in the place a sign-up holds, and letting the singer behind go first.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp, LEAVING_POLL_MS } from '../../components/join/JoinApp';
import { JOIN_DEVICE_STORAGE_KEY } from '../../utils/showJoin';
import { waitWords } from '../../utils/showWait';

const CODE = 'K7Q2M9XD';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Waiting {
  singer: string;
  title: string;
  yours: boolean;
  id?: string;
  leaving?: boolean;
  changing?: string;
  later?: boolean;
  wait?: number;
}

interface Sent {
  url: string;
  method: string;
  body: Record<string, unknown>;
}

/** The venue's server as a guest reaches it: Dana's phone has "Halo" second in the line. */
function venue() {
  const state = {
    line: {
      title: 'Friday at Sluggos',
      theme: '',
      open: true,
      held: true,
      host_on: true,
      now: { singer: 'Ana', title: 'Zombie' } as { singer: string; title: string } | null,
      waiting: [
        { singer: 'Bo', title: 'Jolene', yours: false },
        { singer: 'Dana', title: 'Halo', yours: true, id: 'g7' },
        { singer: 'Cy', title: 'Africa', yours: false },
      ] as Waiting[],
      pending: [] as Array<{ id?: string; singer: string; title: string }>,
      limit: 3,
    },
    refusal: null as null | { status: number; detail: string },
    sent: [] as Sent[],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      state.sent.push({ url, method, body });
      if (url.startsWith('/api/show/line')) return json(state.line);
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
      const own = /^\/api\/show\/signups\/([^/?]+)(\/later)?$/.exec(url);
      if (own && (method === 'PUT' || method === 'POST')) {
        if (state.refusal) return json({ detail: state.refusal.detail }, state.refusal.status);
        const [, id, later] = own;
        // As the venue's server does: a song in the line says what was asked of it until
        // the host screen has done it; one the host has not got is changed there and then
        if (later) {
          state.line.waiting = state.line.waiting.map((entry) =>
            entry.id === id ? { ...entry, later: true } : entry
          );
        } else {
          const { title } = body.source as { title: string };
          state.line.pending = state.line.pending.map((entry) =>
            entry.id === id ? { ...entry, title } : entry
          );
          state.line.waiting = state.line.waiting.map((entry) =>
            entry.id === id ? { ...entry, changing: title } : entry
          );
        }
        return json({ line: state.line });
      }
      return json({});
    })
  );
  return state;
}

const asked = (state: ReturnType<typeof venue>) =>
  state.sent.filter((request) => request.method === 'PUT' || request.method === 'POST');

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const soon = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(LEAVING_POLL_MS + 50);
  });
const ownRows = async () =>
  within(await screen.findByTestId('join-own-songs'))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

async function pickAnotherSong(typing: ReturnType<typeof user>) {
  await typing.type(screen.getByRole('textbox', { name: 'Song or artist' }), 'dancing queen');
  await typing.click(screen.getByRole('button', { name: 'Search' }));
  await typing.click(
    await screen.findByRole('button', { name: 'Pick the video Dancing Queen (Karaoke)' })
  );
}

describe('how long the wait is', () => {
  it('stands beside the phone’s place while the venue gives one', async () => {
    const state = venue();
    state.line.waiting[1].wait = 14 * 60;
    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-place')).toHaveTextContent(
      'You are 2nd in the line. About 15 minutes to go.'
    );
    // And that the page can only tell them while it is on screen
    expect(screen.getByTestId('join-keep-open')).toHaveTextContent(
      'This page tells you when you are next only while it is open on your screen. Listen for your name too.'
    );
  });

  it('is left out where the venue gives none: the show is not moving', async () => {
    venue();
    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-place')).toHaveTextContent(
      /^You are 2nd in the line\.$/
    );
    expect(screen.queryByTestId('join-wait')).not.toBeInTheDocument();
  });

  it('is the wait of the song that stays, not of one being taken off', async () => {
    const state = venue();
    state.line.waiting = [
      { singer: 'Dana', title: 'Halo', yours: true, id: 'g7', leaving: true },
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Dana', title: 'Africa', yours: true, id: 'g8', wait: 31 * 60 },
    ];
    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-place')).toHaveTextContent(
      'You are 3rd in the line. About 30 minutes to go.'
    );
  });

  it('is worded no finer than a guess is good for', () => {
    expect(waitWords(0)).toBe('Not long now.');
    expect(waitWords(149)).toBe('Not long now.');
    expect(waitWords(150)).toBe('About 5 minutes to go.');
    expect(waitWords(7 * 60 + 29)).toBe('About 5 minutes to go.');
    expect(waitWords(7 * 60 + 30)).toBe('About 10 minutes to go.');
    expect(waitWords(42 * 60)).toBe('About 40 minutes to go.');
    expect(waitWords(52 * 60)).toBe('About 50 minutes to go.');
    expect(waitWords(53 * 60)).toBe('About an hour to go.');
    expect(waitWords(89 * 60)).toBe('About an hour to go.');
    expect(waitWords(90 * 60)).toBe('More than an hour to go.');
  });
});

describe('another song in the place a sign-up holds', () => {
  it('is picked with the page’s own search, and keeps the place', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);

    await typing.click(await screen.findByRole('button', { name: 'Change song: Halo' }));

    expect(screen.getByRole('heading', { name: 'Change your song' })).toHaveFocus();
    expect(screen.getByTestId('join-change-song')).toHaveTextContent(
      'Pick the song to sing instead of “Halo”. You keep your place in the line.'
    );
    // The song keeps the name it was signed up under: none is asked for
    expect(screen.queryByRole('textbox', { name: 'Your name' })).not.toBeInTheDocument();

    await pickAnotherSong(typing);
    await typing.click(screen.getByRole('button', { name: 'Change to this song' }));

    const [sent] = asked(state).filter((request) => request.method === 'PUT');
    expect(sent.url).toBe('/api/show/signups/g7');
    expect(sent.body).toMatchObject({
      device: localStorage.getItem(JOIN_DEVICE_STORAGE_KEY),
      source: { kind: 'youtube', videoId: 'a3vO3thiYV4', title: 'Dancing Queen (Karaoke)' },
    });
    expect(await screen.findByTestId('join-changed')).toHaveTextContent(
      'You changed your song to “Dancing Queen (Karaoke)”. You keep your place.'
    );
    // Still the old song in the line until the host screen has changed it
    expect(await ownRows()).toEqual([
      'Halo · 2nd in the lineChanging to “Dancing Queen (Karaoke)”.Change songGo laterTake back',
    ]);
    expect(screen.getByRole('heading', { name: 'Another song' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your name' })).toBeInTheDocument();
  });

  it('is looked for again soon, and shown once the host screen has changed it', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await typing.click(await screen.findByRole('button', { name: 'Change song: Halo' }));
    await pickAnotherSong(typing);
    await typing.click(screen.getByRole('button', { name: 'Change to this song' }));
    await screen.findByTestId('join-changing');

    state.line.waiting[1] = {
      singer: 'Dana',
      title: 'Dancing Queen (Karaoke)',
      yours: true,
      id: 'g7',
    };
    await soon();

    expect(screen.queryByTestId('join-changing')).not.toBeInTheDocument();
    expect(await ownRows()).toEqual([
      'Dancing Queen (Karaoke) · 2nd in the lineChange songGo laterTake back',
    ]);
  });

  it('is offered to a phone that has as many songs waiting as it may', async () => {
    const state = venue();
    state.line.limit = 1;
    const typing = user();
    render(<JoinApp code={CODE} />);
    expect(await screen.findByTestId('join-limit')).toBeInTheDocument();

    await typing.click(screen.getByRole('button', { name: 'Change song: Halo' }));

    expect(screen.queryByTestId('join-limit')).not.toBeInTheDocument();
    await pickAnotherSong(typing);
    await typing.click(screen.getByRole('button', { name: 'Change to this song' }));
    expect(await screen.findByTestId('join-changed')).toBeInTheDocument();
    expect(screen.getByTestId('join-limit')).toBeInTheDocument();
  });

  it('changes a sign-up the host has not added yet there and then', async () => {
    const state = venue();
    state.line.waiting = [{ singer: 'Bo', title: 'Jolene', yours: false }];
    state.line.pending = [{ id: 'g9', singer: 'Dana', title: 'Halo' }];
    const typing = user();
    render(<JoinApp code={CODE} />);

    await typing.click(await screen.findByRole('button', { name: 'Change song: Halo' }));
    await pickAnotherSong(typing);
    await typing.click(screen.getByRole('button', { name: 'Change to this song' }));

    expect(asked(state).filter((r) => r.method === 'PUT')[0].url).toBe('/api/show/signups/g9');
    expect(await ownRows()).toEqual([
      'Dancing Queen (Karaoke) · waiting for the hostChange songTake back',
    ]);
  });

  it('is dropped with “Keep my song”, and nothing is sent', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await typing.click(await screen.findByRole('button', { name: 'Change song: Halo' }));
    await pickAnotherSong(typing);

    await typing.click(screen.getByRole('button', { name: 'Keep my song' }));

    expect(screen.getByRole('heading', { name: 'Another song' })).toBeInTheDocument();
    expect(screen.queryByTestId('join-picked')).not.toBeInTheDocument();
    expect(asked(state).filter((request) => request.method === 'PUT')).toEqual([]);
  });

  it('says why the venue refused, and lets the guest pick again', async () => {
    const state = venue();
    state.refusal = {
      status: 409,
      detail: 'This venue does not take “Dancing Queen”. Pick another song.',
    };
    const typing = user();
    render(<JoinApp code={CODE} />);
    await typing.click(await screen.findByRole('button', { name: 'Change song: Halo' }));
    await pickAnotherSong(typing);

    await typing.click(screen.getByRole('button', { name: 'Change to this song' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This venue does not take “Dancing Queen”. Pick another song.'
    );
    expect(screen.getByRole('heading', { name: 'Change your song' })).toBeInTheDocument();
    expect(screen.queryByTestId('join-changed')).not.toBeInTheDocument();
  });

  it('goes back to signing up when the song is called while another is being picked', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await typing.click(await screen.findByRole('button', { name: 'Change song: Halo' }));
    await pickAnotherSong(typing);

    // Dana is on: the song is no longer in the line
    state.line.now = { singer: 'Dana', title: 'Halo' };
    state.line.waiting = [{ singer: 'Cy', title: 'Africa', yours: false }];
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(await screen.findByRole('heading', { name: 'Your song' })).toBeInTheDocument();
    expect(screen.queryByTestId('join-change-song')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change to this song' })).not.toBeInTheDocument();
  });
});

describe('letting the singer behind go first', () => {
  it('asks once more, naming them, and then moves one place back', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);

    await typing.click(await screen.findByRole('button', { name: 'Go later: Halo' }));

    expect(screen.getByTestId('join-later-ask')).toHaveTextContent(
      'Let Cy go before you? You move one place back.'
    );
    expect(asked(state)).toEqual([]);

    await typing.click(screen.getByRole('button', { name: 'Yes, go later' }));

    expect(asked(state)).toEqual([
      {
        url: '/api/show/signups/g7/later',
        method: 'POST',
        body: { device: localStorage.getItem(JOIN_DEVICE_STORAGE_KEY) },
      },
    ]);
    // Until the host screen has moved the song it says so, and is not offered again
    expect(await ownRows()).toEqual([
      'Halo · 2nd in the line, moving one place backChange songTake back',
    ]);

    state.line.waiting = [
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Cy', title: 'Africa', yours: false },
      { singer: 'Dana', title: 'Halo', yours: true, id: 'g7' },
    ];
    await soon();

    // The last in the line now: nobody is left to let go first
    expect(await ownRows()).toEqual(['Halo · 3rd in the lineChange songTake back']);
    expect(screen.getByTestId('join-place')).toHaveTextContent('You are 3rd in the line.');
  });

  it('stays where it is with “Stay”', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await typing.click(await screen.findByRole('button', { name: 'Go later: Halo' }));

    await typing.click(screen.getByRole('button', { name: 'Stay' }));

    expect(screen.queryByTestId('join-later-ask')).not.toBeInTheDocument();
    expect(asked(state)).toEqual([]);
    expect(await ownRows()).toEqual(['Halo · 2nd in the lineChange songGo laterTake back']);
  });

  it('says why when the venue refuses', async () => {
    const state = venue();
    state.refusal = { status: 409, detail: 'Nobody is waiting behind you.' };
    const typing = user();
    render(<JoinApp code={CODE} />);
    await typing.click(await screen.findByRole('button', { name: 'Go later: Halo' }));

    await typing.click(screen.getByRole('button', { name: 'Yes, go later' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Nobody is waiting behind you.');
    expect(screen.queryByTestId('join-later-ask')).not.toBeInTheDocument();
  });

  it('is not offered for a song with nobody behind it, or one the host has not added', async () => {
    const state = venue();
    state.line.waiting = [
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Dana', title: 'Halo', yours: true, id: 'g7' },
    ];
    state.line.pending = [{ id: 'g9', singer: 'Dana', title: 'Zombie' }];
    render(<JoinApp code={CODE} />);

    expect(await ownRows()).toEqual([
      'Zombie · waiting for the hostChange songTake back',
      'Halo · 2nd in the lineChange songTake back',
    ]);
  });
});
