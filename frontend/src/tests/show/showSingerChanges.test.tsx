/**
 * What a singer asks of their own song from their phone, on the host screen: another song
 * in the place they hold, or the singer behind them first. The host screen does it to its
 * own queue, says so with a way to undo it, saves, and only then tells the server it has.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowApp } from '../../components/show/ShowApp';
import { ToastProvider } from '../../hooks/useToast';
import { HOST_BEAT_MS, SAVE_DELAY_MS } from '../../hooks/useShowSync';
import { setAuthToken, setShowToken } from '../../api';
import { asChanges } from '../../utils/showNight';
import {
  SHOW_QUEUE_STORAGE_KEY,
  sameSong,
  showQueueReducer,
  type ShowQueue,
  type ShowSource,
} from '../../utils/showQueue';
import { loadShowResume, saveShowResume } from '../../utils/showResume';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { VIDEO, installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';

const JOLENE: ShowSource = {
  kind: 'youtube',
  videoId: 'jjjjjjjjjj1',
  title: 'Jolene',
  artist: 'Sing King',
  duration: 160,
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const entry = (id: string, singer: string, status: ShowQueue[number]['status'] = 'waiting') => ({
  id,
  singer,
  status,
  source: VIDEO,
});

let server: FakeShowServer;

beforeEach(() => {
  installFakeLocks();
  installFakeYouTube();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = installFakeShowServer((url) => {
    if (url === '/api/auth/status') {
      return json({ auth_required: false, authenticated: true, show: false });
    }
    if (url.startsWith('/api/show/videos/')) {
      return json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true });
    }
    return undefined;
  });
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  removeFakeLocks();
  removeFakeYouTube();
  setAuthToken(null);
  setShowToken(null);
});

const hostScreen = () => screen.findByRole('heading', { name: 'Add a singer' });
const waitingRows = () =>
  within(screen.getByRole('region', { name: /^Queue/ }))
    .queryAllByRole('listitem')
    .map((row) => row.textContent ?? '');
const NAMES = ['Ana', 'Bo', 'Cy', 'Dana'];
const waitingSingers = () =>
  waitingRows().map((row) => NAMES.find((name) => row.includes(name)) ?? row);
const last = <T,>(list: T[]): T => list[list.length - 1];
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

async function open(queue: ShowQueue = []) {
  if (queue.length > 0) localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(queue));
  render(
    <ToastProvider>
      <ShowApp />
    </ToastProvider>
  );
  await hostScreen();
  await pass(SAVE_DELAY_MS + 50);
}

const savedQueue = () => last(server.saves).queue as ShowQueue;

describe('a singer who picked another song from their phone', () => {
  it('sings it in the place they hold, and the server is told once that is saved', async () => {
    await open([entry('x', 'Bo'), entry('g1', 'Dana'), entry('y', 'Cy')]);

    const change = server.guestChangesSong('g1', JOLENE);
    await pass(HOST_BEAT_MS + 50);

    expect(waitingSingers()).toEqual(['Bo', 'Dana', 'Cy']);
    expect(waitingRows()[1]).toContain('Jolene');
    expect(await screen.findByText('Dana changed their song to “Jolene”')).toBeInTheDocument();
    // Saved with the new song first: until then the guest's phone shows it as changing
    await pass(SAVE_DELAY_MS + 50);
    expect(savedQueue().map((e) => e.source.title)).toEqual([
      'Dancing Queen',
      'Jolene',
      'Dancing Queen',
    ]);
    expect(server.heard).toEqual([]);

    await pass(HOST_BEAT_MS);

    expect(server.heard).toEqual([[change]]);
    expect(server.night.changes).toEqual([]);
  });

  it('can be undone by the host, who keeps the song the singer had', async () => {
    await open([entry('g1', 'Dana')]);
    const change = server.guestChangesSong('g1', JOLENE);
    await pass(HOST_BEAT_MS + 50);
    expect(waitingRows()[0]).toContain('Jolene');

    await user().click(await screen.findByRole('button', { name: 'Undo' }));

    expect(waitingRows()[0]).toContain('Dancing Queen');
    // The server naming it again, before it has been told, does not change the song again
    await pass(HOST_BEAT_MS * 2 + SAVE_DELAY_MS);
    expect(waitingRows()[0]).toContain('Dancing Queen');
    expect(server.heard).toEqual([[change]]);
  });

  it('leaves a singer who is on stage, has sung or was never here alone', async () => {
    await open([entry('g1', 'Dana', 'done'), entry('g2', 'Ana', 'skipped'), entry('x', 'Bo')]);

    const changes = [
      server.guestChangesSong('g1', JOLENE),
      server.guestChangesSong('g2', JOLENE),
      server.guestChangesSong('never-here', JOLENE),
    ];
    await pass(HOST_BEAT_MS + 50);

    expect(screen.queryByText(/changed their song/)).not.toBeInTheDocument();
    expect(screen.queryByText('Jolene')).not.toBeInTheDocument();
    // Heard all the same, so the server stops naming them
    await pass(HOST_BEAT_MS);
    expect(server.heard).toEqual([changes]);
  });

  it('says nothing of a song the queue already holds', async () => {
    await open([entry('g1', 'Dana')]);

    server.guestChangesSong('g1', VIDEO);
    await pass(HOST_BEAT_MS + 50);

    expect(screen.queryByText(/changed their song/)).not.toBeInTheDocument();
  });

  it('forgets the place a cut-off song was at: it is no place in the new song', async () => {
    saveShowResume({ entryId: 'g1', time: 83, duration: 200 });
    await open([entry('g1', 'Dana')]);
    expect(screen.getByRole('button', { name: 'Resume at 1:23' })).toBeInTheDocument();

    server.guestChangesSong('g1', JOLENE);
    await pass(HOST_BEAT_MS + 50);

    expect(screen.queryByRole('button', { name: /Resume at/ })).not.toBeInTheDocument();
    expect(loadShowResume()).toBeNull();
  });
});

describe('a sign-up whose singer picked another song before the host added it', () => {
  async function withSignUp() {
    // A venue that adds each singer itself: the sign-up waits in the list
    server.night.signup.auto = false;
    await open();
    await user().click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));
    await pass(SAVE_DELAY_MS + 50);
    const dana = server.guestSignsUp('Dana', VIDEO);
    await pass(HOST_BEAT_MS + 50);
    expect(
      within(await screen.findByTestId('show-signups')).getByText('Dancing Queen')
    ).toBeVisible();
    return dana;
  }

  it('is listed with the new song, and joins the queue with it', async () => {
    const dana = await withSignUp();

    server.guestChangesSong(dana.id, JOLENE);
    await pass(HOST_BEAT_MS + 50);

    const list = within(screen.getByTestId('show-signups'));
    expect(list.getByText('Jolene')).toBeVisible();
    expect(list.queryByText('Dancing Queen')).not.toBeInTheDocument();
    // Nothing in the queue has changed, so nothing is said
    expect(screen.queryByText(/changed their song/)).not.toBeInTheDocument();

    await user().click(screen.getByRole('button', { name: 'Add Dana to the queue: Jolene' }));

    expect(waitingRows()[0]).toContain('Jolene');
  });

  it('gets the new song when the host added it in the moment before hearing of it', async () => {
    const dana = await withSignUp();

    // Changed on the phone, and added here before the next heartbeat says so
    server.guestChangesSong(dana.id, JOLENE);
    await user().click(
      screen.getByRole('button', { name: 'Add Dana to the queue: Dancing Queen' })
    );
    expect(waitingRows()[0]).toContain('Dancing Queen');
    await pass(HOST_BEAT_MS + 50);

    expect(waitingRows()[0]).toContain('Jolene');
    expect(await screen.findByText('Dana changed their song to “Jolene”')).toBeInTheDocument();
  });
});

describe('a singer who lets the one behind them go first', () => {
  it('moves one place back, and the server is told once that is saved', async () => {
    await open([entry('g1', 'Dana'), entry('x', 'Bo'), entry('y', 'Cy')]);

    const change = server.guestGoesLater('g1');
    await pass(HOST_BEAT_MS + 50);

    expect(waitingSingers()).toEqual(['Bo', 'Dana', 'Cy']);
    expect(await screen.findByText('Dana let Bo go first')).toBeInTheDocument();
    await pass(SAVE_DELAY_MS + 50);
    expect(savedQueue().map((e) => e.singer)).toEqual(['Bo', 'Dana', 'Cy']);
    expect(server.heard).toEqual([]);

    await pass(HOST_BEAT_MS);

    expect(server.heard).toEqual([[change]]);
    // Named once: the singer does not keep moving back while the server still lists it
    expect(waitingSingers()).toEqual(['Bo', 'Dana', 'Cy']);
  });

  it('can be undone by the host, who keeps the singer where they were', async () => {
    await open([entry('g1', 'Dana'), entry('x', 'Bo')]);
    server.guestGoesLater('g1');
    await pass(HOST_BEAT_MS + 50);
    expect(waitingSingers()).toEqual(['Bo', 'Dana']);

    await user().click(await screen.findByRole('button', { name: 'Undo' }));

    expect(waitingSingers()).toEqual(['Dana', 'Bo']);
  });

  it('stays put when nobody is behind them', async () => {
    await open([entry('x', 'Bo'), entry('g1', 'Dana'), entry('z', 'Ana', 'done')]);

    const change = server.guestGoesLater('g1');
    await pass(HOST_BEAT_MS + 50);

    expect(waitingSingers()).toEqual(['Bo', 'Dana']);
    expect(screen.queryByText(/go first/)).not.toBeInTheDocument();
    await pass(HOST_BEAT_MS);
    expect(server.heard).toEqual([[change]]);
  });

  it('reads each change against the line the one before it left', async () => {
    await open([entry('g1', 'Dana'), entry('g2', 'Bo'), entry('y', 'Cy')]);

    // Dana steps behind Bo, and Bo then behind Dana: who is behind whom has changed
    server.guestGoesLater('g1');
    server.guestGoesLater('g2');
    await pass(HOST_BEAT_MS + 50);

    expect(waitingSingers()).toEqual(['Dana', 'Bo', 'Cy']);
    expect(await screen.findByText('Dana let Bo go first')).toBeInTheDocument();
    expect(screen.getByText('Bo let Dana go first')).toBeInTheDocument();
  });
});

describe('the rules by themselves', () => {
  const queue: ShowQueue = [
    entry('a', 'Ana', 'playing'),
    entry('b', 'Bo'),
    entry('c', 'Cy', 'done'),
  ];

  it('gives a waiting entry another song and leaves its place and its singer', () => {
    const next = showQueueReducer(queue, { type: 'swap', id: 'b', source: JOLENE });

    expect(next.map((e) => [e.id, e.singer, e.status, e.source.title])).toEqual([
      ['a', 'Ana', 'playing', 'Dancing Queen'],
      ['b', 'Bo', 'waiting', 'Jolene'],
      ['c', 'Cy', 'done', 'Dancing Queen'],
    ]);
  });

  it('changes nothing for a song that is on, was sung, or that the wheel drew', () => {
    const drawn: ShowQueue = [
      {
        ...entry('r', 'Dana'),
        roulette: {
          shown: false,
          key: 'halo',
          song: { title: 'Halo', artist: 'Beyoncé' },
          reel: [],
        },
      },
    ];

    for (const id of ['a', 'c', 'nobody']) {
      expect(showQueueReducer(queue, { type: 'swap', id, source: JOLENE })).toEqual(queue);
    }
    expect(showQueueReducer(drawn, { type: 'swap', id: 'r', source: JOLENE })).toEqual(drawn);
  });

  it('tells the same song from another by what it is, not what it is called', () => {
    expect(sameSong(VIDEO, { ...VIDEO, title: 'Another title' })).toBe(true);
    expect(sameSong(VIDEO, JOLENE)).toBe(false);
    const made: ShowSource = { kind: 'library', projectId: 'p1', title: 'Halo', artist: 'B' };
    expect(sameSong(made, { ...made, title: 'Halo (live)' })).toBe(true);
    expect(sameSong(made, { ...made, projectId: 'p2' })).toBe(false);
    expect(sameSong(made, VIDEO)).toBe(false);
  });

  it('reads the changes a server sends, and drops what is not one', () => {
    expect(
      asChanges([
        { id: 'c1', entry: 'g1', kind: 'later' },
        { id: 'c2', entry: 'g1', kind: 'song', source: JOLENE },
        { id: 'c3', entry: 'g1', kind: 'song' },
        { id: 'c4', entry: 'g1', kind: 'shuffle' },
        { id: 'c5', kind: 'later' },
        null,
      ])
    ).toEqual([
      { id: 'c1', entry: 'g1', kind: 'later' },
      { id: 'c2', entry: 'g1', kind: 'song', source: JOLENE },
    ]);
    expect(asChanges(undefined)).toEqual([]);
  });
});
