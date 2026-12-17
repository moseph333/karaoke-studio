/**
 * The host screen's side of a remote: it collects what the host's phone asked for with its
 * heartbeat, carries each command out once with its own handlers, says so only when the
 * queue it changed is saved, and tells the phone what its player is doing.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowApp } from '../../components/show/ShowApp';
import { ToastProvider } from '../../hooks/useToast';
import { HOST_BEAT_MS, REMOTE_BEAT_MS, SAVE_DELAY_MS } from '../../hooks/useShowSync';
import { setAuthToken, setShowToken } from '../../api';
import type { ProjectState } from '../../types';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue, type ShowSource } from '../../utils/showQueue';
import { SHOW_HOST_ID_STORAGE_KEY, SHOW_SYNC_STORAGE_KEY } from '../../utils/showNight';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';
import { startSongsAtOnce } from '../helpers/showCountIn';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const SONG: ShowSource = {
  kind: 'library',
  projectId: 'demo',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
};

const project = {
  id: 'demo',
  status: 'ready',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
  master_audio_url: '/static/output/demo_mix.wav',
  lines: [],
} as unknown as ProjectState;

const entry = (id: string, singer: string, status: ShowQueue[number]['status'] = 'waiting') => ({
  id,
  singer,
  status,
  source: SONG,
});

let server: FakeShowServer;

beforeEach(() => {
  installFakeLocks();
  installFakeYouTube();
  startSongsAtOnce();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = installFakeShowServer((url) => {
    if (url === '/api/auth/status') {
      return json({ auth_required: false, authenticated: true, show: false });
    }
    if (url.startsWith('/api/projects')) return json({ demo: { ...project, lines: undefined } });
    if (url === '/api/project/demo') return json(project);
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

/** A host screen that opens on a queue this browser and the server both hold. */
async function openHostScreen(queue: ShowQueue = []) {
  if (queue.length > 0) {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(queue));
    localStorage.setItem(SHOW_HOST_ID_STORAGE_KEY, 'karaoke-pc');
    localStorage.setItem(SHOW_SYNC_STORAGE_KEY, JSON.stringify({ rev: 3, dirty: false }));
    server.host = 'karaoke-pc';
    server.night = { ...server.night, rev: 3, queue, saved_at: 1000 };
  }
  render(
    <ToastProvider>
      <ShowApp />
    </ToastProvider>
  );
  await screen.findByRole('heading', { name: 'Add a singer' });
}

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
/** Long enough for a command to be collected (by a heartbeat that does not know yet that a
 *  remote is there), carried out, saved and acknowledged. */
const settle = async () => {
  await pass(HOST_BEAT_MS);
  await pass(SAVE_DELAY_MS + REMOTE_BEAT_MS);
  await pass(REMOTE_BEAT_MS * 2);
};
const waitingSingers = () =>
  within(screen.getByTestId('show-queue'))
    .queryAllByRole('listitem')
    .map((row) => ['Ana', 'Bo', 'Cy', 'Dee', 'Gus'].find((n) => row.textContent?.includes(n)));
const nowSinging = () => screen.getByRole('region', { name: /^(Now singing|Up next)$/ });
const lastStatus = () => server.remote.status as Record<string, unknown> | null;

describe('a host screen with a phone steering it', () => {
  it('says it is there every few seconds, and every second once a remote is watching', async () => {
    await openHostScreen();
    await pass(HOST_BEAT_MS);
    const calm = server.beats.length;
    await pass(HOST_BEAT_MS * 2);
    expect(server.beats.length - calm).toBe(2);
    expect(screen.getByTestId('show-remote-connected')).toBeEmptyDOMElement();

    server.remote.watching = true;
    await pass(HOST_BEAT_MS);
    const watched = server.beats.length;
    await pass(HOST_BEAT_MS);

    expect(server.beats.length - watched).toBeGreaterThanOrEqual(4);
    expect(screen.getByTestId('show-remote-connected')).toHaveTextContent(
      'A phone is running the show with this screen.'
    );
  });

  it('tells the phone what its player is doing', async () => {
    await openHostScreen([entry('a', 'Ana')]);
    await pass(HOST_BEAT_MS);

    expect(lastStatus()).toMatchObject({ entry: null, playing: false, stage: false, volume: 1 });
  });

  it('adds the singer the phone added, and says so once the queue is saved', async () => {
    await openHostScreen([entry('a', 'Ana')]);
    const asked = server.remoteAsks({ name: 'add', entry: 'phone-1', singer: 'Dee', source: SONG });
    await settle();

    expect(waitingSingers()).toEqual(['Ana', 'Dee']);
    expect(server.night.queue.map((e) => e.id)).toEqual(['a', 'phone-1']);
    expect(server.remote.ran).toEqual([[asked.id]]);
    expect(server.remote.waiting).toEqual([]);
  });

  it('does not say a command is done while the server has not taken the queue', async () => {
    await openHostScreen([entry('a', 'Ana')]);
    const put = vi.mocked(fetch).getMockImplementation()!;
    let held = true;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (held && init?.method === 'PUT') return new Response('{}', { status: 503 });
      return put(input, init);
    });
    server.remoteAsks({ name: 'add', entry: 'phone-1', singer: 'Dee', source: SONG });
    await settle();

    // Carried out here, once, though the command is handed over with every heartbeat
    expect(waitingSingers()).toEqual(['Ana', 'Dee']);
    expect(server.remote.ran).toEqual([]);

    held = false;
    await pass(HOST_BEAT_MS * 2);
    expect(server.remote.ran).toHaveLength(1);
    expect(waitingSingers()).toEqual(['Ana', 'Dee']);
  });

  it('starts, pauses and ends a song from the phone', async () => {
    await openHostScreen([entry('a', 'Ana'), entry('b', 'Bo')]);
    server.remoteAsks({ name: 'start', entry: 'a' });
    await settle();

    expect(nowSinging()).toHaveAccessibleName('Now singing');
    expect(within(nowSinging()).getByText('Ana')).toBeVisible();
    await waitFor(() => expect(lastStatus()).toMatchObject({ entry: 'a' }));
    expect(server.night.queue[0].status).toBe('playing');

    server.remoteAsks({ name: 'volume', volume: 0.4 });
    await settle();
    expect(lastStatus()).toMatchObject({ volume: 0.4 });

    // The song's end and the next singer's start, collected with one heartbeat
    server.remoteAsks({ name: 'end', entry: 'a' });
    server.remoteAsks({ name: 'start', entry: 'b' });
    await settle();

    expect(within(nowSinging()).getByText('Bo')).toBeVisible();
    expect(server.night.queue.map((e) => e.status)).toEqual(['done', 'playing']);
  });

  it('tells the phone when the browser will not start the sound without a click here', async () => {
    await openHostScreen([entry('a', 'Ana')]);
    const refused = Object.assign(new Error('play() needs a user gesture'), {
      name: 'NotAllowedError',
    });
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValueOnce(refused);
    server.remoteAsks({ name: 'start', entry: 'a' });
    await settle();
    fireEvent.canPlay(screen.getByTestId('show-audio'));
    await settle();

    expect(play).toHaveBeenCalled();
    expect(lastStatus()).toMatchObject({
      entry: 'a',
      playing: false,
      trouble: { kind: 'blocked' },
    });

    // Somebody clicks Play at the karaoke computer: the song is on, and the phone hears so
    fireEvent.play(screen.getByTestId('show-audio'));
    await settle();
    expect(lastStatus()).toMatchObject({ entry: 'a', trouble: null });
    play.mockRestore();
  });

  it('leaves the singer on stage alone when a late press was for the one before', async () => {
    await openHostScreen([entry('a', 'Ana', 'done'), entry('b', 'Bo')]);
    server.remoteAsks({ name: 'start', entry: 'b' });
    await settle();
    server.remoteAsks({ name: 'end', entry: 'a' });
    server.remoteAsks({ name: 'skip', entry: 'a' });
    await settle();

    expect(nowSinging()).toHaveAccessibleName('Now singing');
    expect(within(nowSinging()).getByText('Bo')).toBeVisible();
    // Told all the same, so the phone stops waiting
    expect(server.remote.waiting).toEqual([]);
  });

  it('moves, takes off and calls back as the phone asked', async () => {
    await openHostScreen([entry('a', 'Ana'), entry('b', 'Bo'), entry('c', 'Cy')]);
    server.remoteAsks({ name: 'move', entry: 'c', anchor: 'a', after: false });
    server.remoteAsks({ name: 'take-off', entry: 'b' });
    await settle();
    expect(waitingSingers()).toEqual(['Cy', 'Ana']);

    server.remoteAsks({ name: 'recall', entry: 'b', head: true });
    await settle();
    expect(waitingSingers()).toEqual(['Bo', 'Cy', 'Ana']);
  });

  it('takes a guest’s sign-up into the queue for the phone, or turns it away', async () => {
    // A venue that adds each singer itself: said before the screen opens, which reads it
    server.night.signup = { open: true, auto: false, on_stage: true, code: 'ABCD2345' };
    await openHostScreen([entry('a', 'Ana')]);
    server.guestSignsUp('Gus', SONG, 'g1');
    server.guestSignsUp('Dee', SONG, 'g2');
    await pass(HOST_BEAT_MS);
    server.remoteAsks({ name: 'signup-add', entry: 'g1' });
    server.remoteAsks({ name: 'signup-turn-away', entry: 'g2' });
    await settle();
    await pass(HOST_BEAT_MS);

    expect(waitingSingers()).toEqual(['Ana', 'Gus']);
    expect(server.night.inbox).toEqual([]);
  });

  it('switches turns and sign-up, and puts the shout-out up', async () => {
    await openHostScreen([entry('a', 'Ana')]);
    server.remoteAsks({ name: 'turns', on: false });
    server.remoteAsks({ name: 'signup', on: true });
    server.remoteAsks({ name: 'shout', text: 'Happy birthday Sam!', confetti: true });
    await settle();

    expect(screen.getByRole('switch', { name: /Take turns/ })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /Take sign-ups by phone/ })).toBeChecked();
    expect(server.night).toMatchObject({ turns: false, signup: { open: true } });
    await waitFor(() =>
      expect(lastStatus()).toMatchObject({
        shout: { text: 'Happy birthday Sam!', confetti: true },
      })
    );

    server.remoteAsks({ name: 'shout-down' });
    await settle();
    expect(lastStatus()).toMatchObject({ shout: null });
  });

  it('tells the phone of the house music, and switches and sets it as the phone asks', async () => {
    await openHostScreen([entry('a', 'Ana')]);
    server.remote.watching = true;
    await settle();
    expect(lastStatus()).toMatchObject({ house: { on: true, playing: '' }, walkUp: null });

    server.remoteAsks({ name: 'house', on: false });
    server.remoteAsks({ name: 'house-volume', volume: 0.2 });
    await settle();

    expect(screen.getByRole('switch', { name: 'Play house music' })).not.toBeChecked();
    expect(screen.getByRole('slider', { name: 'House music volume' })).toHaveValue('0.2');
    await waitFor(() => expect(lastStatus()).toMatchObject({ house: { on: false, volume: 0.2 } }));
  });

  it('calls last call for as long as the phone asked, by this computer’s clock', async () => {
    await openHostScreen([entry('a', 'Ana')]);
    server.remoteAsks({ name: 'signup', on: true });
    await settle();

    server.remoteAsks({ name: 'last-call', seconds: 300 });
    await settle();

    expect(screen.getByTestId('show-last-call-left')).toHaveTextContent(
      /Phones can sign up for 4:5\d/
    );
    const left = (server.saves[server.saves.length - 1].signup as { last_call: number }).last_call;
    expect(left).toBeGreaterThan(280);
    expect(left).toBeLessThanOrEqual(300);

    server.remoteAsks({ name: 'last-call', seconds: 0, off: true });
    await settle();
    expect(screen.queryByTestId('show-last-call-left')).toBeNull();
    expect((server.saves[server.saves.length - 1].signup as { last_call: number }).last_call).toBe(
      -1
    );
  });

  it('holds in the roulette’s wheel what the phone says it holds', async () => {
    await openHostScreen([entry('a', 'Ana')]);
    server.remoteAsks({ name: 'wheel', wheel: 'library' });
    await settle();

    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByRole('tab', { name: 'Roulette' }));
    expect(screen.getByRole('radio', { name: 'Library' })).toBeChecked();
    expect(server.night).toMatchObject({ wheel: 'library' });
  });

  it('shows the code that opens the remote on the host’s phone', async () => {
    await openHostScreen();
    const panel = screen.getByTestId('show-remote-panel');
    expect(within(panel).queryByTestId('show-remote-qr')).toBeNull();

    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(within(panel).getByRole('button', { name: 'Show the code for your phone' }));

    expect(within(panel).getByTestId('show-remote-qr')).toBeVisible();
    expect(within(panel).getByTestId('show-remote-url')).toHaveTextContent('remote=1');
    expect(
      within(panel).getByRole('button', { name: 'Hide the code for your phone' })
    ).toBeVisible();
  });
});

describe('a second device while the karaoke computer runs the show', () => {
  it('offers to steer that screen instead of taking the show over', async () => {
    server.host = 'karaoke-pc';
    server.night = { ...server.night, rev: 2, queue: [entry('a', 'Ana')] };
    render(
      <ToastProvider>
        <ShowApp />
      </ToastProvider>
    );

    const link = await screen.findByRole('link', { name: 'Use this screen as a remote' });
    expect(link).toHaveAttribute('href', expect.stringContaining('remote=1'));
    // Nothing was taken from the host by looking
    expect(server.host).toBe('karaoke-pc');
  });
});

describe('a host screen asked to rename a singer', () => {
  it('gives a waiting singer the name the phone sent', async () => {
    await openHostScreen([entry('a', 'Ana'), entry('b', 'Bo')]);
    server.remoteAsks({ name: 'rename', entry: 'b', singer: 'Bo B' });
    await settle();

    const rows = within(screen.getByTestId('show-queue')).queryAllByRole('listitem');
    expect(rows.some((row) => row.textContent?.includes('Bo B'))).toBe(true);
    expect(server.remote.waiting).toEqual([]);
  });

  it('changes nothing for the singer now on stage, and says it has heard', async () => {
    await openHostScreen([entry('a', 'Ana'), entry('b', 'Bo')]);
    server.remoteAsks({ name: 'start', entry: 'a' });
    await settle();
    server.remoteAsks({ name: 'rename', entry: 'a', singer: 'Ana B' });
    await settle();

    expect(within(nowSinging()).getByText('Ana')).toBeVisible();
    expect(within(nowSinging()).queryByText(/Ana B/)).toBeNull();
    expect(server.night.queue[0].singer).toBe('Ana');
    expect(server.remote.waiting).toEqual([]);
  });
});
