/**
 * Signing up from a phone (`/?join=CODE`): a guest types their name, finds their song, signs
 * up, is told to see the host, and then sees their place in the line. They take a song of
 * their own back, and ask for one no search finds. And the sheet of slips that carries the
 * venue's code.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp, LEAVING_POLL_MS, LINE_POLL_MS } from '../../components/join/JoinApp';
import { SLIPS_PER_SHEET, SlipsSheet } from '../../components/join/SlipsSheet';
import {
  JOIN_DEVICE_STORAGE_KEY,
  JOIN_NAME_STORAGE_KEY,
  KEPT_LINE_SEC,
  asLine,
  keepLine,
  keptLine,
  lineReadAt,
} from '../../utils/showJoin';
import { FakeYouTubePlayer, installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';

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
      theme: '',
      open: true,
      held: true,
      host_on: true,
      now: { singer: 'Ana', title: 'Halo' } as { singer: string; title: string } | null,
      waiting: [{ singer: 'Bo', title: 'Jolene', yours: false }] as Array<{
        singer: string;
        title: string;
        yours: boolean;
        id?: string;
        leaving?: boolean;
      }>,
      pending: [] as Array<{ id?: string; singer: string; title: string }>,
      limit: 3,
      first_timers: false,
    },
    refuse: null as null | { status: number; detail: string },
    signUpRefusal: null as null | { status: number; detail: string },
    takeBackRefusal: null as null | { status: number; detail: string },
    askRefusal: null as null | { status: number; detail: string },
    /** How many times each song has been asked for, by its words in small letters. */
    asked: new Map<string, number>(),
    /** No video is found for any words. */
    noVideos: false,
    /** What a search asked for `more` finds beside the first video. */
    moreVideos: [
      {
        id: '0ZYQLq6F7K4',
        title: 'Dancing Queen - ABBA (Lower Key) Piano Karaoke',
        artist: 'Sing2Piano',
        duration: 151,
        thumbnail: null,
        views: 2763887,
        karaoke: true,
        notes: ['Lower key', 'Piano'],
        stage: 'copy',
      },
      {
        id: 'xFrGuyw1V8s',
        title: 'ABBA - Dancing Queen (Official Music Video)',
        artist: 'ABBA',
        duration: 233,
        thumbnail: null,
        views: null,
        karaoke: false,
        notes: [],
        stage: 'never',
      },
    ],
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
        if (state.noVideos) return json({ results: [] });
        return json({
          results: [
            {
              id: 'a3vO3thiYV4',
              title: 'Dancing Queen (Karaoke)',
              artist: 'Zoom Karaoke',
              duration: 231,
              thumbnail: 'https://i.ytimg.com/vi/a3vO3thiYV4/hq.jpg',
              views: 217084,
              karaoke: true,
              notes: [],
            },
            ...(body.more === true ? state.moreVideos : []),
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
        const id = `g${state.line.pending.length + 1}`;
        state.line.pending.push({ id, singer: String(body.singer), title: source.title });
        return json({
          signup: { id, singer: body.singer, title: source.title },
          line: state.line,
        });
      }
      if (url.startsWith('/api/show/signups/') && init?.method === 'DELETE') {
        if (state.takeBackRefusal) {
          return json({ detail: state.takeBackRefusal.detail }, state.takeBackRefusal.status);
        }
        // As the venue's server does: one the host has not got is gone, one in the line is
        // leaving until the host screen takes it off
        const id = url.slice('/api/show/signups/'.length).split('?')[0];
        state.line.pending = state.line.pending.filter((entry) => entry.id !== id);
        state.line.waiting = state.line.waiting.map((entry) =>
          entry.id === id ? { ...entry, leaving: true } : entry
        );
        return json({ line: state.line });
      }
      if (url === '/api/show/guest-requests') {
        if (state.askRefusal) {
          return json({ detail: state.askRefusal.detail }, state.askRefusal.status);
        }
        const song = String(body.song);
        const count = (state.asked.get(song.toLowerCase()) ?? 0) + 1;
        state.asked.set(song.toLowerCase(), count);
        return json({ song, count });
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

  it('wears the night’s theme, and takes it off when the host does', async () => {
    const state = venue();
    state.line.theme = 'valentines';
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    const root = document.documentElement;
    await waitFor(() => expect(root).toHaveAttribute('data-show-theme', 'valentines'));
    expect(root.style.getPropertyValue('--theme-accent')).toBe('#ff7aa8');
    // A strip of the theme's bulbs, which says nothing to a screen reader and does not move
    expect(screen.getByTestId('theme-bulbs')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByTestId('card-dressing')).toBeNull();

    state.line.theme = '';
    await nextLook();

    await waitFor(() => expect(root).not.toHaveAttribute('data-show-theme'));
    expect(root.style.getPropertyValue('--theme-accent')).toBe('');
    expect(screen.queryByTestId('theme-bulbs')).toBeNull();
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
      'Now tell the host. They add you to the line.'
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

  it('keeps a song picked before the name was typed, and asks for the name with it', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    await pickTheVideo(typing, '');

    // The pick stands, and the name is asked for beside it, with the keyboard already there
    const picked = screen.getByTestId('join-picked');
    expect(picked).toHaveTextContent('Dancing Queen (Karaoke)');
    const name = within(picked).getByRole('textbox', { name: 'Your name' });
    expect(name).toHaveFocus();
    expect(screen.getAllByRole('textbox', { name: 'Your name' })).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Pressed without one: it says what is missing, on the field, and sends nothing
    await typing.click(within(picked).getByRole('button', { name: 'Sign up' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Type your name, so the host can call you.'
    );
    expect(name).toHaveAccessibleDescription('Type your name, so the host can call you.');
    expect(name).toBeInvalid();
    expect(name).toHaveFocus();
    expect(signUps(state)).toHaveLength(0);

    // Typed, and sent with Enter from the field
    await typing.type(name, 'Dana');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(picked).getByRole('button', { name: 'Sign up as Dana' })).toBeInTheDocument();
    await typing.keyboard('{Enter}');

    expect(await screen.findByRole('heading', { name: 'You are signed up' })).toBeInTheDocument();
    expect(signUps(state)).toHaveLength(1);
    expect(signUps(state)[0].body).toMatchObject({
      singer: 'Dana',
      source: { videoId: 'a3vO3thiYV4' },
    });
    // Back above the song for the next one
    expect(screen.getByRole('textbox', { name: 'Your name' })).toHaveValue('Dana');
  });

  it('puts the name field back above the song when another is picked instead', async () => {
    venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await pickTheVideo(typing, '');
    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), 'Da');

    await typing.click(screen.getByRole('button', { name: 'Pick another' }));

    expect(screen.queryByTestId('join-picked')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your name' })).toHaveValue('Da');
    // With a name there, the next pick asks for nothing more
    await typing.click(
      await screen.findByRole('button', { name: 'Pick the video Dancing Queen (Karaoke)' })
    );
    expect(
      within(screen.getByTestId('join-picked')).queryByRole('textbox', { name: 'Your name' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign up as Da' })).toBeInTheDocument();
  });

  it('offers the venue’s own songs, found as they are typed', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), 'Dana');

    await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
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

  it('keeps a waiting guest’s songs and place on the page when the host closes sign-up', async () => {
    const state = venue();
    state.line.waiting = [
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Dana', title: 'Dancing Queen', yours: true, id: 's1' },
    ];
    render(<JoinApp code={CODE} />);
    expect(await screen.findByTestId('join-place')).toHaveTextContent('You are 2nd in the line.');
    expect(screen.getByRole('button', { name: 'Take back: Dancing Queen' })).toBeInTheDocument();

    // The host closes sign-up: the code now opens nothing
    state.refuse = { status: 403, detail: 'This sign-up code is not in use.' };
    await nextLook();

    expect(await screen.findByTestId('join-ended')).toHaveTextContent(
      'The host has closed sign-up, and this page stopped following the line when they did. Songs in the line stay in it: listen for your name.'
    );
    // What the page last read, as that: nothing it says is still being followed
    expect(screen.getByTestId('join-own-songs')).toHaveTextContent('Dancing Queen');
    expect(screen.getByTestId('join-place')).toHaveTextContent(
      'You were 2nd in the line when sign-up closed.'
    );
    expect(
      screen.getByRole('heading', { name: 'The line when sign-up closed' })
    ).toBeInTheDocument();
    // Nothing to press that the venue would refuse, and no new song to sign up
    expect(screen.queryByRole('button', { name: /^(Take back|Change song|Go later)/ })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Your name' })).not.toBeInTheDocument();
  });

  it('follows the line again when sign-up is opened once more', async () => {
    const state = venue();
    state.line.waiting = [{ singer: 'Dana', title: 'Dancing Queen', yours: true, id: 's1' }];
    render(<JoinApp code={CODE} />);
    await screen.findByTestId('join-place');
    state.refuse = { status: 403, detail: 'This sign-up code is not in use.' };
    await nextLook();
    await screen.findByTestId('join-ended');

    state.refuse = null;
    await nextLook();

    await waitFor(() => expect(screen.queryByTestId('join-ended')).not.toBeInTheDocument());
    expect(screen.getByTestId('join-place')).toHaveTextContent('You are next.');
    expect(screen.getByRole('button', { name: 'Take back: Dancing Queen' })).toBeInTheDocument();
  });

  it('shows a waiting guest the line their phone kept when the page is opened after sign-up closed', async () => {
    const state = venue();
    state.line.waiting = [
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Dana', title: 'Dancing Queen', yours: true, id: 's1' },
    ];
    const read = Date.now();
    const first = render(<JoinApp code={CODE} />);
    expect(await screen.findByTestId('join-place')).toHaveTextContent('You are 2nd in the line.');
    first.unmount();

    // The host closes sign-up, and the guest opens the page again: the venue answers nothing
    state.refuse = { status: 403, detail: 'This sign-up code is not in use.' };
    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-ended')).toHaveTextContent(
      `The host has closed sign-up, so this page cannot follow the line. This is the line as this phone last read it, at ${lineReadAt(read)}. Songs in the line stay in it: listen for your name.`
    );
    expect(screen.getByTestId('join-own-songs')).toHaveTextContent('Dancing Queen');
    expect(screen.getByTestId('join-place')).toHaveTextContent(
      'You were 2nd in the line when this phone last read the line.'
    );
    expect(
      screen.getByRole('heading', { name: 'The line as this phone last read it' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('join-line')).toHaveTextContent('Bo');
    // Nothing to press that the venue would refuse
    expect(screen.queryByRole('button', { name: /^(Take back|Change song|Go later)/ })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Your name' })).not.toBeInTheDocument();

    // Sign-up opens again: the page follows the line as it is now
    state.refuse = null;
    state.line.waiting = [{ singer: 'Dana', title: 'Dancing Queen', yours: true, id: 's1' }];
    await nextLook();

    await waitFor(() => expect(screen.queryByTestId('join-ended')).not.toBeInTheDocument());
    expect(screen.getByTestId('join-place')).toHaveTextContent('You are next.');
  });

  it('keeps no line for a phone whose song has been sung', async () => {
    const state = venue();
    state.line.waiting = [{ singer: 'Dana', title: 'Dancing Queen', yours: true, id: 's1' }];
    const first = render(<JoinApp code={CODE} />);
    await screen.findByTestId('join-place');
    expect(keptLine(CODE)?.line.waiting).toHaveLength(1);

    // Their song is sung: the line the page reads next has nothing of theirs
    state.line.waiting = [];
    await nextLook();
    await waitFor(() => expect(keptLine(CODE)).toBeNull());
    first.unmount();

    state.refuse = { status: 403, detail: 'This sign-up code is not in use.' };
    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-ended')).toHaveTextContent(
      'Sign-up is not open with this code right now.'
    );
    expect(screen.queryByTestId('join-own-songs')).not.toBeInTheDocument();
  });

  it('says only that sign-up is not open to a guest with no song in the line', async () => {
    const state = venue();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('textbox', { name: 'Your name' });

    state.refuse = { status: 403, detail: 'This sign-up code is not in use.' };
    await nextLook();

    expect(await screen.findByTestId('join-ended')).toHaveTextContent(
      'Sign-up is not open with this code right now.'
    );
    expect(screen.queryByRole('heading', { name: /The line/ })).not.toBeInTheDocument();
  });
});

describe('the line a phone keeps', () => {
  const line = (waiting: unknown[], pending: unknown[] = []) =>
    asLine({ title: 'Friday', open: true, host_on: true, cheers: true, waiting, pending });
  const OWN = { singer: 'Dana', title: 'Dancing Queen', yours: true, id: 's1' };
  const NOW = 1_700_000_000_000;

  it('is read back as it was, with nothing in it said to be going on', () => {
    keepLine(CODE, line([{ singer: 'Bo', title: 'Jolene' }, OWN]), NOW);

    const kept = keptLine(CODE, NOW + 60_000);
    expect(kept?.at).toBe(NOW);
    expect(kept?.line.title).toBe('Friday');
    expect(kept?.line.waiting.map((entry) => entry.singer)).toEqual(['Bo', 'Dana']);
    expect(kept?.line.waiting[1]).toMatchObject({ yours: true, id: 's1' });
    // The show is not followed: it is not said to be on, to be open or to take cheers
    expect(kept?.line).toMatchObject({ open: false, hostOn: false, cheers: false });
  });

  it('is kept for a song the host has not added yet', () => {
    keepLine(CODE, line([], [{ id: 'g1', singer: 'Dana', title: 'Dancing Queen' }]), NOW);

    expect(keptLine(CODE, NOW)?.line.pending).toHaveLength(1);
  });

  it('is another venue’s to no other code, and gone after a night', () => {
    keepLine(CODE, line([OWN]), NOW);

    expect(keptLine('OTHERCODE1', NOW)).toBeNull();
    expect(keptLine(CODE, NOW + KEPT_LINE_SEC * 1000 - 1)).not.toBeNull();
    expect(keptLine(CODE, NOW + KEPT_LINE_SEC * 1000)).toBeNull();
    // A phone whose clock was set back does not show a line "from the future"
    expect(keptLine(CODE, NOW - 1)).toBeNull();
  });

  it('is forgotten once the phone has no song in the line it reads', () => {
    keepLine(CODE, line([OWN]), NOW);
    keepLine(CODE, line([{ singer: 'Bo', title: 'Jolene' }]), NOW + 5000);

    expect(keptLine(CODE, NOW + 5000)).toBeNull();
  });

  it('is nothing when what is stored is not a line', () => {
    localStorage.setItem('karaoke_join_line', '{"code":"' + CODE + '","at":"soon","line":7}');
    expect(keptLine(CODE, NOW)).toBeNull();
    localStorage.setItem('karaoke_join_line', 'not json');
    expect(keptLine(CODE, NOW)).toBeNull();
  });
});

describe('taking a song back', () => {
  const takeBacks = (state: ReturnType<typeof venue>) =>
    state.sent.filter((request) => request.method === 'DELETE');

  it('asks once more, then takes back a song the host has not added', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await pickTheVideo(typing);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));
    const mine = within(await screen.findByTestId('join-own-songs'));
    expect(mine.getByRole('listitem')).toHaveTextContent(
      'Dancing Queen (Karaoke) · waiting for the host'
    );

    await typing.click(mine.getByRole('button', { name: 'Take back: Dancing Queen (Karaoke)' }));

    // Nothing is sent by the first press
    expect(screen.getByTestId('join-take-back-ask')).toHaveTextContent(
      'Take it back? The host will not see it any more.'
    );
    expect(takeBacks(state)).toHaveLength(0);

    await typing.click(screen.getByRole('button', { name: 'Yes, take it back' }));

    expect(await screen.findByTestId('join-took-back')).toHaveTextContent(
      'You took “Dancing Queen (Karaoke)” back.'
    );
    const device = localStorage.getItem(JOIN_DEVICE_STORAGE_KEY)!;
    expect(takeBacks(state).map((request) => request.url)).toEqual([
      `/api/show/signups/g1?device=${device}`,
    ]);
    expect(takeBacks(state)[0].code).toBe(CODE);
    // With no song left, the page is back to picking one
    expect(screen.queryByTestId('join-yours')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your song' })).toBeInTheDocument();
  });

  it('keeps the song when the guest thinks better of it', async () => {
    const state = venue();
    state.line.pending = [{ id: 'g1', singer: 'Dana', title: 'Halo' }];
    const typing = user();
    render(<JoinApp code={CODE} />);

    await typing.click(await screen.findByRole('button', { name: 'Take back: Halo' }));
    await typing.click(screen.getByRole('button', { name: 'Keep it' }));

    expect(screen.queryByTestId('join-take-back-ask')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take back: Halo' })).toBeInTheDocument();
    expect(takeBacks(state)).toHaveLength(0);
  });

  it('shows a song in the line as leaving until the host screen has taken it off', async () => {
    const state = venue();
    state.line.waiting = [
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Dana', title: 'Halo', yours: true, id: 'g7', leaving: false },
    ];
    const typing = user();
    render(<JoinApp code={CODE} />);
    const mine = within(await screen.findByTestId('join-own-songs'));
    expect(mine.getByRole('listitem')).toHaveTextContent('Halo · 2nd in the line');
    expect(screen.getByTestId('join-place')).toHaveTextContent('You are 2nd in the line.');

    await typing.click(mine.getByRole('button', { name: 'Take back: Halo' }));
    expect(screen.getByTestId('join-take-back-ask')).toHaveTextContent(
      'Take it back? You lose your place in the line.'
    );
    await typing.click(screen.getByRole('button', { name: 'Yes, take it back' }));

    await waitFor(() =>
      expect(mine.getByRole('listitem')).toHaveTextContent('Halo · being taken off the line')
    );
    // It is not offered again, it no longer has a place, and another song can be picked
    expect(mine.queryByRole('button', { name: /Take back/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('join-place')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your song' })).toBeInTheDocument();

    // The host screen has taken it off: the phone looks again sooner than it otherwise does
    state.line.waiting = [{ singer: 'Bo', title: 'Jolene', yours: false }];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LEAVING_POLL_MS + 50);
    });
    await waitFor(() => expect(screen.queryByTestId('join-yours')).not.toBeInTheDocument());
  });

  it('gives each of the phone’s songs its own place and its own way back', async () => {
    const state = venue();
    state.line.waiting = [
      { singer: 'Dana', title: 'Halo', yours: true, id: 'g7' },
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Dana', title: 'Africa', yours: true, id: 'g8' },
    ];
    state.line.pending = [{ id: 'g9', singer: 'Dana', title: 'Zombie' }];
    render(<JoinApp code={CODE} />);

    const rows = within(await screen.findByTestId('join-own-songs')).getAllByRole('listitem');

    expect(rows.map((row) => row.textContent)).toEqual([
      'Zombie · waiting for the hostChange songTake back',
      'Halo · next to singChange songGo laterTake back',
      // The last in the line has nobody to let go first
      'Africa · 3rd in the lineChange songTake back',
    ]);
    expect(screen.getByTestId('join-place')).toHaveTextContent('You are next.');
    // Nobody else's song can be taken back
    expect(screen.getAllByRole('button', { name: /^Take back: / })).toHaveLength(3);
  });

  it('says the venue’s reason when a song cannot be taken back, and reads the line again', async () => {
    const state = venue();
    state.line.waiting = [{ singer: 'Dana', title: 'Halo', yours: true, id: 'g7' }];
    state.takeBackRefusal = { status: 409, detail: 'That song is on now. Tell the host.' };
    const typing = user();
    render(<JoinApp code={CODE} />);

    await typing.click(await screen.findByRole('button', { name: 'Take back: Halo' }));
    const looksBefore = state.sent.filter((r) => r.url.startsWith('/api/show/line')).length;
    await typing.click(screen.getByRole('button', { name: 'Yes, take it back' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That song is on now. Tell the host.'
    );
    expect(screen.queryByTestId('join-took-back')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(state.sent.filter((r) => r.url.startsWith('/api/show/line')).length).toBeGreaterThan(
        looksBefore
      )
    );
  });
});

describe('a night whose host screen is not running', () => {
  const away = (state: ReturnType<typeof venue>, is: boolean) => {
    (state.line as { host_away?: boolean }).host_away = is;
  };

  it('says so before a song is signed up for, once two looks in a row say it', async () => {
    const state = venue();
    away(state, true);
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    // One look may fall right after the venue's server restarted
    expect(screen.queryByTestId('join-host-away')).toBeNull();

    await nextLook();

    expect(await screen.findByTestId('join-host-away')).toHaveTextContent(
      'The host’s screen is not running right now. A song you sign up for is kept'
    );
    expect(screen.getByTestId('join-said')).toHaveTextContent('The host’s screen is not running');
  });

  it('takes the notice down when the host is back', async () => {
    const state = venue();
    away(state, true);
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await nextLook();
    await screen.findByTestId('join-host-away');

    away(state, false);
    await nextLook();

    await waitFor(() => expect(screen.queryByTestId('join-host-away')).toBeNull());
  });
});

describe('a code that opens nothing', () => {
  it('says the page opens by itself, and takes the code again without the address bar', async () => {
    const state = venue();
    state.refuse = { status: 401, detail: 'Sign-up is not open.' };
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, pathname: '/', assign });
    render(<JoinApp code="K7Q2M9XE" />);

    const said = await screen.findByTestId('join-ended');
    expect(said).toHaveTextContent('this page opens by itself');
    // Not "scan the code again": a guest who typed it has nothing to scan
    expect(said).not.toHaveTextContent('scan the code on the screen again');

    // The code they typed, to be put right
    const field = screen.getByLabelText('The code on the screen');
    expect(field).toHaveValue('K7Q2M9XE');
    const typing = user();
    await typing.clear(field);
    await typing.type(field, 'k7q2-m9xd');
    await typing.click(screen.getByRole('button', { name: 'Use this code' }));

    expect(assign).toHaveBeenCalledWith('/?join=K7Q2M9XD');
  });

  it('says what a code looks like when what was typed is not one', async () => {
    const state = venue();
    state.refuse = { status: 401, detail: 'Sign-up is not open.' };
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, pathname: '/', assign });
    render(<JoinApp code="K7Q2M9XE" />);
    const field = await screen.findByLabelText('The code on the screen');
    const typing = user();
    await typing.clear(field);
    await typing.type(field, '??');

    await typing.click(screen.getByRole('button', { name: 'Use this code' }));

    expect(screen.getByText('A code is letters and digits, eight of them.')).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('a song the host did not keep', () => {
  /** A guest whose sign-up the host then deals with, as the next look at the line says. */
  async function signedUpThen(gone: { title: string; why: string }) {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await pickTheVideo(typing);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));
    await screen.findByTestId('join-pending');
    state.line.pending = [];
    (state.line as { gone?: unknown }).gone = [gone];
    await nextLook();
    return screen.findByTestId('join-gone');
  }

  it('says the host did not add it, and what to do', async () => {
    const said = await signedUpThen({ title: 'Dancing Queen (Karaoke)', why: 'away' });

    expect(said).toHaveTextContent(
      'The host did not add “Dancing Queen (Karaoke)”. Ask them, or pick another song.'
    );
    // And aloud, through the page's one live region
    expect(screen.getByTestId('join-said')).toHaveTextContent('The host did not add');
  });

  it('says the host took it off the line', async () => {
    const said = await signedUpThen({ title: 'Dancing Queen (Karaoke)', why: 'off' });

    expect(said).toHaveTextContent('The host took “Dancing Queen (Karaoke)” off the line.');
  });

  it('says a new night began', async () => {
    const said = await signedUpThen({ title: 'Dancing Queen (Karaoke)', why: 'new-night' });

    expect(said).toHaveTextContent(
      'The host started a new night, so “Dancing Queen (Karaoke)” is no longer in the line.'
    );
  });

  it('says a song in the line cannot be played, while there is time to change it', async () => {
    const state = venue();
    state.line.waiting = [
      { singer: 'Bo', title: 'Jolene', yours: false },
      { singer: 'Dana', title: 'Halo (Karaoke)', yours: true, id: 'g1' },
    ];
    render(<JoinApp code={CODE} />);
    await screen.findByTestId('join-yours');
    expect(screen.queryByTestId('join-song-trouble')).toBeNull();

    (state.line.waiting[1] as { trouble?: boolean }).trouble = true;
    await nextLook();

    expect(await screen.findByTestId('join-song-trouble')).toHaveTextContent(
      'This video cannot be played here. Press Change song and pick another upload.'
    );
    expect(screen.getByRole('button', { name: /Change song/ })).toBeInTheDocument();
  });

  it('reads nothing into an answer it does not know', () => {
    expect(
      asLine({ gone: [{ title: 'Halo', why: 'abducted' }, { why: 'off' }, null] }).gone
    ).toEqual([]);
    expect(asLine({}).gone).toEqual([]);
  });

  it('takes "You are signed up" down with it: nothing is signed up any more', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await pickTheVideo(typing);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));
    expect(await screen.findByRole('heading', { name: 'You are signed up' })).toBeInTheDocument();

    // The host turned the sign-up away
    state.line.pending = [];
    await nextLook();

    // The heading stood over an empty list, as if the sign-up still stood
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'You are signed up' })).toBeNull()
    );
    expect(screen.queryByTestId('join-yours')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Your song' })).toBeInTheDocument();
  });
});

describe('asking for a song that is not there', () => {
  const asks = (state: ReturnType<typeof venue>) =>
    state.sent.filter((request) => request.url === '/api/show/guest-requests');
  const searchFor = async (typing: ReturnType<typeof user>, words: string) => {
    const box = screen.getByRole('textbox', { name: 'Song or artist' });
    await typing.clear(box);
    await typing.type(box, words);
    await typing.click(screen.getByRole('button', { name: 'Search' }));
  };

  it('is offered once a search has answered, and asks for the words searched', async () => {
    const state = venue();
    state.noVideos = true;
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    // Nothing to ask for before a search
    expect(screen.queryByTestId('join-ask')).not.toBeInTheDocument();
    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), 'Dana');

    await searchFor(typing, 'obscure b-side');

    expect(await screen.findByTestId('join-ask')).toHaveTextContent(
      'Not here? Ask for “obscure b-side”, and the venue may have it another night.'
    );
    await typing.click(screen.getByRole('button', { name: 'Ask for it' }));

    // It says plainly that this is not a place in tonight's line
    expect(await screen.findByTestId('join-asked')).toHaveTextContent(
      'The venue has been asked for “obscure b-side”. It will not be here tonight: pick another song for now.'
    );
    expect(screen.queryByRole('button', { name: 'Ask for it' })).not.toBeInTheDocument();
    const [sent] = asks(state);
    expect(sent.code).toBe(CODE);
    expect(sent.body).toEqual({
      song: 'obscure b-side',
      singer: 'Dana',
      device: localStorage.getItem(JOIN_DEVICE_STORAGE_KEY),
    });
    // Nobody was signed up by it
    expect(signUps(state)).toHaveLength(0);
  });

  it('is offered under videos too, when none of them is the song, and needs no name', async () => {
    const state = venue();
    state.asked.set('dancing queen', 2);
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    await searchFor(typing, 'dancing queen');
    await screen.findByTestId('join-videos');
    await typing.click(screen.getByRole('button', { name: 'Ask for it' }));

    expect(await screen.findByTestId('join-asked')).toHaveTextContent(
      'The venue has been asked for “dancing queen” 3 times now.'
    );
    expect(asks(state)[0].body).toMatchObject({ song: 'dancing queen', singer: '' });
    // The videos are still there to pick from
    expect(
      screen.getByRole('button', { name: 'Pick the video Dancing Queen (Karaoke)' })
    ).toBeInTheDocument();
  });

  it('offers the next song searched for afresh', async () => {
    const state = venue();
    state.noVideos = true;
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await searchFor(typing, 'first song');
    await typing.click(await screen.findByRole('button', { name: 'Ask for it' }));
    await screen.findByTestId('join-asked');

    await searchFor(typing, 'second song');

    expect(await screen.findByTestId('join-ask')).toHaveTextContent('Ask for “second song”');
    expect(screen.queryByTestId('join-asked')).not.toBeInTheDocument();
    expect(asks(state)).toHaveLength(1);
  });

  it('says the venue’s reason when the request is refused, and can be tried again', async () => {
    const state = venue();
    state.noVideos = true;
    state.askRefusal = { status: 429, detail: 'Too many tries from here. Wait a minute.' };
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await searchFor(typing, 'obscure b-side');

    await typing.click(await screen.findByRole('button', { name: 'Ask for it' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many tries from here. Wait a minute.'
    );
    expect(screen.getByRole('button', { name: 'Ask for it' })).toBeEnabled();
    expect(screen.queryByTestId('join-asked')).not.toBeInTheDocument();
  });
});

describe('telling the versions of a song apart, on a phone', () => {
  beforeEach(() => installFakeYouTube());
  afterEach(() => removeFakeYouTube());

  const searchFor = async (typing: ReturnType<typeof user>, words: string) => {
    await typing.type(screen.getByRole('textbox', { name: 'Song or artist' }), words);
    await typing.click(screen.getByRole('button', { name: 'Search' }));
  };

  it('lists what the host screen is told of each video', async () => {
    venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    await searchFor(typing, 'dancing queen');

    const [row] = within(await screen.findByTestId('join-videos')).getAllByRole('listitem');
    expect(row).toHaveTextContent('Dancing Queen (Karaoke)');
    expect(row).toHaveTextContent('Zoom Karaoke · 3:51 · 217.1K views');
  });

  it('gets more videos of the song, with what tells them apart', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await searchFor(typing, 'dancing queen');
    await screen.findByTestId('join-videos');

    await typing.click(screen.getByRole('button', { name: 'More videos' }));

    await waitFor(() =>
      expect(within(screen.getByTestId('join-videos')).getAllByRole('listitem')).toHaveLength(3)
    );
    const searches = state.sent.filter((sent) => sent.url === '/api/show/search');
    expect(searches.map((sent) => sent.body.more)).toEqual([false, true]);
    expect(searches[1].body).toMatchObject({ query: 'dancing queen' });
    expect(searches[1].code).toBe(CODE);
    const [, lower, record] = within(screen.getByTestId('join-videos')).getAllByRole('listitem');
    expect(lower).toHaveTextContent('Lower key · Piano');
    // That the venue plays it from a copy is the host's business; that it cannot play is not
    expect(lower).not.toHaveTextContent('Needs a copy first');
    expect(record).toHaveTextContent('Not called karaoke');
    expect(record).toHaveTextContent('Cannot play here');
    expect(screen.queryByRole('button', { name: 'More videos' })).toBeNull();
  });

  it('plays a video on the phone, with its sound, before it is picked', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await searchFor(typing, 'dancing queen');
    await screen.findByTestId('join-videos');
    const asked = state.sent.length;

    await typing.click(
      screen.getByRole('button', { name: 'Preview the video Dancing Queen (Karaoke)' })
    );

    await waitFor(() => expect(FakeYouTubePlayer.instances).toHaveLength(1));
    const [player] = FakeYouTubePlayer.instances;
    expect(player.options.videoId).toBe('a3vO3thiYV4');
    expect(player.options.playerVars?.mute).toBeUndefined();
    // Watching signs nobody up and asks the venue's server for nothing more
    expect(signUps(state)).toHaveLength(0);
    expect(state.sent.filter((sent) => !sent.url.startsWith('/api/show/line'))).toHaveLength(
      state.sent.slice(0, asked).filter((sent) => !sent.url.startsWith('/api/show/line')).length
    );
  });

  it('stops the video when one is picked', async () => {
    venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await typing.type(screen.getByLabelText('Your name'), 'Dana');
    await searchFor(typing, 'dancing queen');
    await screen.findByTestId('join-videos');
    await typing.click(
      screen.getByRole('button', { name: 'Preview the video Dancing Queen (Karaoke)' })
    );
    await waitFor(() => expect(FakeYouTubePlayer.instances).toHaveLength(1));

    await typing.click(
      screen.getByRole('button', { name: 'Pick the video Dancing Queen (Karaoke)' })
    );

    expect(await screen.findByTestId('join-picked')).toBeInTheDocument();
    expect(FakeYouTubePlayer.instances[0].destroyed).toBe(true);
  });
});

describe('on a first-timers night', () => {
  const box = () => screen.queryByRole('checkbox', { name: /It is my first time singing here/ });

  it('asks nothing on any other night, and says nothing of it when signing up', async () => {
    const state = venue();
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    expect(box()).toBeNull();
    await pickTheVideo(typing);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    await screen.findByRole('heading', { name: 'You are signed up' });
    expect('first' in signUps(state)[0].body).toBe(false);
  });

  it('asks whether it is the guest’s first time, and tells the host when it is', async () => {
    const state = venue();
    state.line.first_timers = true;
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    // Not ticked until they say so
    expect(box()).not.toBeChecked();
    await typing.click(box() as HTMLElement);
    await pickTheVideo(typing);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    await screen.findByRole('heading', { name: 'You are signed up' });
    expect(signUps(state)[0].body).toMatchObject({ singer: 'Dana', first: true });
    // Their next song is not their first
    expect(box()).not.toBeChecked();
  });

  it('says nothing for a regular, who leaves the box alone', async () => {
    const state = venue();
    state.line.first_timers = true;
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });

    await pickTheVideo(typing);
    await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));

    await screen.findByRole('heading', { name: 'You are signed up' });
    expect('first' in signUps(state)[0].body).toBe(false);
  });

  it('stops asking when the host turns the night off', async () => {
    const state = venue();
    state.line.first_timers = true;
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    expect(box()).toBeInTheDocument();

    state.line.first_timers = false;
    await nextLook();

    expect(box()).toBeNull();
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
