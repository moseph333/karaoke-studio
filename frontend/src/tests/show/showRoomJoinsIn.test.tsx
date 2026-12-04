/**
 * The room's part in a show, from the host screen: cheers guests tap on their phones are
 * collected while a song is on, float up the stage window and are counted for the singer;
 * after a song the applause meter listens to the room with this computer's microphone, shows
 * the score on the stage window and offers an encore when it is off the scale; and the
 * night's credits name the most cheered and the loudest.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, within } from '@testing-library/react';
import { ShowApp } from '../../components/show/ShowApp';
import { MIC_TEST_MS } from '../../components/show/ShowCrowd';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { ToastProvider } from '../../hooks/useToast';
import { CHEERS_POLL_MS } from '../../hooks/useShowCheers';
import { setAuthToken, setShowToken } from '../../api';
import {
  ENCORE_SCORE,
  LISTEN_MS,
  SHOW_APPLAUSE_STORAGE_KEY,
  VERDICT_MS,
  loadShowApplause,
  verdictOf,
} from '../../utils/showApplause';
import { SHOW_CHEERS_STORAGE_KEY } from '../../utils/showCheers';
import { SHOW_CROWD_STORAGE_KEY, loadShowCrowd } from '../../utils/showCrowd';
import { SHOW_HOST_ID_STORAGE_KEY, SHOW_SYNC_STORAGE_KEY } from '../../utils/showNight';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue, type ShowSource } from '../../utils/showQueue';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { installFakeMicrophone, type FakeMicrophone } from '../helpers/fakeMicrophone';
import { installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { startSongsAtOnce } from '../helpers/showCountIn';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const video = (title: string): ShowSource => ({
  kind: 'youtube',
  videoId: 'a3vO3thiYV4',
  title,
  artist: 'Zoom Karaoke',
  duration: 223,
});

const entry = (
  id: string,
  singer: string,
  title: string,
  status: ShowQueue[number]['status'] = 'waiting'
) => ({ id, singer, status, source: video(title) });

let server: FakeShowServer;
let mic: FakeMicrophone;
/** What the room's phones have sent since the host screen last asked. */
let tapped: Record<string, number>;
/** What each collection said of itself. */
let collections: Array<Record<string, unknown>>;

beforeEach(() => {
  installFakeLocks();
  installFakeYouTube();
  startSongsAtOnce();
  mic = installFakeMicrophone();
  tapped = {};
  collections = [];
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = installFakeShowServer((url, init) => {
    if (url === '/api/auth/status') {
      return json({ auth_required: false, authenticated: true, show: false });
    }
    if (url === '/api/show/cheers/collect') {
      collections.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      const cheers = tapped;
      tapped = {};
      return json({ cheers });
    }
    if (url.startsWith('/api/show/videos/')) {
      return json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true });
    }
    if (url.startsWith('/api/show/history')) return json({ nights: [], singers: [] });
    return undefined;
  });
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  mic.restore();
  removeFakeLocks();
  removeFakeYouTube();
  setAuthToken(null);
  setShowToken(null);
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** A host screen with a stage window beside it, on a night the server holds too. */
async function openShow(queue: ShowQueue, signUpOpen = true) {
  localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(queue));
  localStorage.setItem(SHOW_HOST_ID_STORAGE_KEY, 'karaoke-pc');
  localStorage.setItem(SHOW_SYNC_STORAGE_KEY, JSON.stringify({ rev: 3, dirty: false }));
  server.host = 'karaoke-pc';
  server.night = {
    ...server.night,
    rev: 3,
    queue,
    saved_at: 1000,
    signup: { open: signUpOpen, auto: false, on_stage: true, code: signUpOpen ? 'K7Q2M9XD' : '' },
  };
  const stageView = render(<StageWindow />, {
    container: document.body.appendChild(document.createElement('div')),
  });
  const hostView = render(
    <ToastProvider>
      <ShowApp />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  const host = within(hostView.container);
  await host.findByRole('heading', { name: 'Add a singer' });
  await host.findByText('The stage window is open');
  return { host, stage: within(stageView.container), close: hostView.unmount };
}

type Host = Awaited<ReturnType<typeof openShow>>['host'];

const start = async (host: Host) => {
  fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
  await pass(0);
};
const end = async (host: Host) => {
  fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
  await pass(0);
};
const room = (host: Host) =>
  within(host.getByRole('heading', { name: 'The room' }).closest('section') as HTMLElement);
const meterOn = (sensitivity = 0) =>
  localStorage.setItem(SHOW_APPLAUSE_STORAGE_KEY, JSON.stringify({ on: true, sensitivity }));

describe('cheers from the room’s phones', () => {
  it('are collected while a song is on, float up the stage window and are counted', async () => {
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo')]);
    await pass(CHEERS_POLL_MS * 2);
    // Nobody is singing: nothing is asked for
    expect(collections).toEqual([]);

    await start(host);
    await pass(CHEERS_POLL_MS);
    expect(collections.length).toBeGreaterThan(0);
    expect(collections[0]).toEqual({ host: 'karaoke-pc', room: 'main' });
    expect(stage.queryAllByTestId('stage-cheer')).toHaveLength(0);

    tapped = { heart: 2, star: 1 };
    await pass(CHEERS_POLL_MS);

    expect(
      stage
        .getAllByTestId('stage-cheer')
        .map((piece) => piece.getAttribute('data-cheer-kind'))
        .sort()
    ).toEqual(['heart', 'heart', 'star']);
    expect(room(host).getByTestId('show-cheers-count')).toHaveTextContent('3 cheers for Ana');

    tapped = { fire: 4 };
    await pass(CHEERS_POLL_MS);
    expect(room(host).getByTestId('show-cheers-count')).toHaveTextContent('7 cheers for Ana');
    expect(loadShowCrowd()).toEqual([
      { id: 'a', singer: 'Ana', song: 'Halo', cheers: 7, applause: null },
    ]);
  });

  it('stop being collected when the song is over', async () => {
    const { host } = await openShow([entry('a', 'Ana', 'Halo')]);
    await start(host);
    await pass(CHEERS_POLL_MS);

    await end(host);
    const asked = collections.length;
    await pass(CHEERS_POLL_MS * 3);

    expect(collections).toHaveLength(asked);
    expect(room(host).queryByTestId('show-cheers-count')).toBeNull();
  });

  it('are not asked for once the host turns them off, and that is kept', async () => {
    const { host, close } = await openShow([entry('a', 'Ana', 'Halo')]);
    await start(host);
    await pass(CHEERS_POLL_MS);

    fireEvent.click(room(host).getByRole('switch', { name: 'Cheers from phones' }));
    const asked = collections.length;
    await pass(CHEERS_POLL_MS * 3);

    expect(collections).toHaveLength(asked);
    expect(localStorage.getItem(SHOW_CHEERS_STORAGE_KEY)).toBe('off');
    close();
  });

  it('wait for sign-up by phone to be open, and the host is told why', async () => {
    const { host } = await openShow([entry('a', 'Ana', 'Halo')], false);

    await start(host);
    await pass(CHEERS_POLL_MS * 3);

    expect(collections).toEqual([]);
    expect(room(host).getByText(/open sign-up by phone for them to reach it/)).toBeInTheDocument();
  });

  it('count one cheer as one', async () => {
    const { host } = await openShow([entry('a', 'Ana', 'Halo')]);
    await start(host);

    tapped = { note: 1 };
    await pass(CHEERS_POLL_MS);

    expect(room(host).getByTestId('show-cheers-count')).toHaveTextContent('1 cheer for Ana');
  });
});

describe('the applause meter', () => {
  const listenOut = () => pass(LISTEN_MS + 100);

  it('is off until the host turns it on, which asks for the microphone and shows what it hears', async () => {
    const { host } = await openShow([entry('a', 'Ana', 'Halo')]);
    const meter = room(host).getByRole('switch', { name: 'Applause meter' });
    expect(meter).toHaveAttribute('aria-checked', 'false');
    expect(mic.getUserMedia).not.toHaveBeenCalled();

    mic.sing(440);
    fireEvent.click(meter);
    await pass(200);

    expect(mic.getUserMedia).toHaveBeenCalledTimes(1);
    // The room as it is: no echo cancelling or levelling between it and the meter
    expect(mic.getUserMedia.mock.calls[0][0]).toMatchObject({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    expect(meter).toHaveAttribute('aria-checked', 'true');
    expect(loadShowApplause().on).toBe(true);
    const heard = room(host).getByRole('meter', { name: 'What the microphone hears' });
    expect(Number(heard.getAttribute('aria-valuenow'))).toBeGreaterThan(80);

    // And lets the microphone go when the test is over
    await pass(MIC_TEST_MS);
    expect(room(host).queryByRole('meter')).toBeNull();
    expect(mic.tracks[0].stop).toHaveBeenCalled();
  });

  it('stays off, and says why, when the browser refuses the microphone', async () => {
    mic.restore();
    mic = installFakeMicrophone({ refuse: 'NotAllowedError' });
    const { host } = await openShow([entry('a', 'Ana', 'Halo')]);

    fireEvent.click(room(host).getByRole('switch', { name: 'Applause meter' }));
    await pass(100);

    expect(room(host).getByRole('switch', { name: 'Applause meter' })).toHaveAttribute(
      'aria-checked',
      'false'
    );
    expect(room(host).getByRole('alert')).toHaveTextContent(
      'The browser did not allow the microphone.'
    );
    expect(loadShowApplause().on).toBe(false);
  });

  it('hears less with the sensitivity down', async () => {
    meterOn();
    const { host } = await openShow([entry('a', 'Ana', 'Halo')]);
    mic.sing(440);
    fireEvent.click(room(host).getByRole('button', { name: 'Test the microphone' }));
    await pass(200);
    const loud = Number(room(host).getByRole('meter').getAttribute('aria-valuenow'));

    fireEvent.change(room(host).getByRole('slider', { name: 'Microphone sensitivity' }), {
      target: { value: '-12' },
    });
    // The bar falls slowly: long enough for it to come down
    await pass(2000);

    const quieter = Number(room(host).getByRole('meter').getAttribute('aria-valuenow'));
    expect(quieter).toBeLessThan(loud - 20);
    expect(loadShowApplause().sensitivity).toBe(-12);
    expect(room(host).getByText('−12 dB')).toBeInTheDocument();
  });

  it('listens to the room after a song, moves the stage window’s meter and shows the score', async () => {
    meterOn(-12);
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo'), entry('b', 'Bo', 'Jolene')]);
    await start(host);
    expect(mic.getUserMedia).not.toHaveBeenCalled();

    mic.sing(440);
    await end(host);

    const card = within(stage.getByTestId('stage-applause'));
    expect(card.getByRole('heading', { name: 'Ana' })).toBeInTheDocument();
    expect(card.getByText(/Make some noise for/)).toBeInTheDocument();
    expect(room(host).getByTestId('show-applause-status')).toHaveTextContent(
      'Listening to the room for Ana'
    );
    await pass(500);
    expect(mic.getUserMedia).toHaveBeenCalledTimes(1);
    expect(Number(stage.getByTestId('stage-meter').getAttribute('data-lit'))).toBeGreaterThan(10);

    await listenOut();

    const score = Number(card.getByTestId('stage-applause-score').textContent);
    expect(score).toBeGreaterThan(60);
    expect(score).toBeLessThan(80);
    expect(card.getByTestId('stage-applause-verdict')).toHaveTextContent(verdictOf(score));
    expect(room(host).getByTestId('show-applause-status')).toHaveTextContent(
      `Ana: ${score}. ${verdictOf(score)}`
    );
    // The microphone is let go as soon as the listening is over
    expect(mic.tracks[0].stop).toHaveBeenCalled();
    expect(loadShowCrowd()).toEqual([
      { id: 'a', singer: 'Ana', song: 'Halo', cheers: 0, applause: score },
    ]);
    // Not off the scale: nobody is offered an encore
    expect(host.queryByRole('button', { name: 'Encore' })).toBeNull();

    // Then the card that calls the next singer is back
    await pass(VERDICT_MS + 100);
    expect(stage.queryByTestId('stage-applause')).toBeNull();
    expect(within(stage.getByTestId('stage-up-next')).getByRole('heading')).toHaveTextContent('Bo');
    expect(room(host).queryByTestId('show-applause-status')).toBeNull();
  });

  it('offers an encore when the room is off the scale, and calls the singer straight back', async () => {
    meterOn();
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo'), entry('b', 'Bo', 'Jolene')]);
    await start(host);
    mic.sing(440);
    await end(host);
    await listenOut();

    const score = Number(stage.getByTestId('stage-applause-score').textContent);
    expect(score).toBeGreaterThanOrEqual(ENCORE_SCORE);
    expect(stage.getByTestId('stage-applause-verdict')).toHaveTextContent('Encore!');
    expect(host.getByText(`Ana got ${score}: the room wants an encore`)).toBeInTheDocument();

    fireEvent.click(host.getByRole('button', { name: 'Encore' }));
    await pass(VERDICT_MS + 100);

    // Ana is called again, ahead of Bo
    expect(within(stage.getByTestId('stage-up-next')).getByRole('heading')).toHaveTextContent(
      'Ana'
    );
    const waiting = within(host.getByTestId('show-queue'))
      .getAllByRole('listitem')
      .map((row) => row.textContent ?? '');
    expect(waiting[0]).toContain('Ana');
    expect(waiting[1]).toContain('Bo');
  });

  it('says when a round is the loudest of the night, and what there was to beat', async () => {
    meterOn();
    localStorage.setItem(
      SHOW_CROWD_STORAGE_KEY,
      JSON.stringify([{ id: 'z', singer: 'Zed', song: 'Africa', cheers: 0, applause: 55 }])
    );
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo')]);
    await start(host);
    mic.sing(440);
    await end(host);

    expect(stage.getByTestId('stage-applause')).toHaveTextContent('To beat: 55');
    await listenOut();

    expect(stage.getByTestId('stage-applause')).toHaveTextContent('Loudest of the night');
    expect(room(host).getByTestId('show-applause-status')).toHaveTextContent(
      'the loudest of the night'
    );
  });

  it('gives way at once to the next song', async () => {
    meterOn();
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo'), entry('b', 'Bo', 'Jolene')]);
    await start(host);
    mic.sing(440);
    await end(host);
    await pass(1000);
    expect(stage.getByTestId('stage-applause')).toBeInTheDocument();

    await start(host);

    expect(stage.queryByTestId('stage-applause')).toBeNull();
    expect(mic.tracks[0].stop).toHaveBeenCalled();
    await listenOut();
    // No score for a round that was cut short
    expect(loadShowCrowd()).toEqual([]);
  });

  it('stops listening when the host says so', async () => {
    meterOn();
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo')]);
    await start(host);
    mic.sing(440);
    await end(host);
    await pass(1000);

    fireEvent.click(room(host).getByRole('button', { name: 'Stop listening' }));
    await pass(0);

    expect(stage.queryByTestId('stage-applause')).toBeNull();
    expect(mic.tracks[0].stop).toHaveBeenCalled();
    await listenOut();
    expect(loadShowCrowd()).toEqual([]);
  });

  it('does not ask the room about a song that was skipped', async () => {
    meterOn();
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo'), entry('b', 'Bo', 'Jolene')]);
    await start(host);

    fireEvent.click(host.getByRole('button', { name: 'Skip' }));
    await pass(500);

    expect(stage.queryByTestId('stage-applause')).toBeNull();
    expect(mic.getUserMedia).not.toHaveBeenCalled();
  });

  it('stays quiet while it is off', async () => {
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo')]);
    await start(host);

    await end(host);
    await pass(500);

    expect(stage.queryByTestId('stage-applause')).toBeNull();
    expect(mic.getUserMedia).not.toHaveBeenCalled();
  });

  it('tells the host when the microphone is gone on the night', async () => {
    meterOn();
    mic.restore();
    mic = installFakeMicrophone({ refuse: 'NotFoundError' });
    const { host, stage } = await openShow([entry('a', 'Ana', 'Halo')]);
    await start(host);

    await end(host);
    await pass(200);

    expect(stage.queryByTestId('stage-applause')).toBeNull();
    expect(room(host).getByRole('alert')).toHaveTextContent(
      'This computer has no microphone the browser can use.'
    );
  });
});

describe('the credits', () => {
  it('name the most cheered and the loudest applause of the night', async () => {
    localStorage.setItem(
      SHOW_CROWD_STORAGE_KEY,
      JSON.stringify([
        { id: 'a', singer: 'Ana', song: 'Halo', cheers: 31, applause: 64 },
        { id: 'b', singer: 'Bo', song: 'Jolene', cheers: 8, applause: 88 },
      ])
    );
    const { host, stage } = await openShow([
      entry('a', 'Ana', 'Halo', 'done'),
      entry('b', 'Bo', 'Jolene', 'done'),
    ]);

    fireEvent.click(host.getByRole('button', { name: 'Roll the credits' }));
    await pass(100);

    const roll = stage.getByTestId('stage-credits-roll');
    expect(roll).toHaveTextContent('Most cheered: 31 cheers');
    expect(roll).toHaveTextContent('Loudest applause: 88');
  });

  it('forget the crowd’s count when a new night starts', async () => {
    localStorage.setItem(
      SHOW_CROWD_STORAGE_KEY,
      JSON.stringify([{ id: 'a', singer: 'Ana', song: 'Halo', cheers: 31, applause: 64 }])
    );
    const { host } = await openShow([entry('a', 'Ana', 'Halo', 'done')]);

    // The queue is an earlier night's, so nothing is asked before it is cleared
    fireEvent.click(host.getByRole('button', { name: 'Start a new night' }));
    await pass(100);

    expect(localStorage.getItem(SHOW_CROWD_STORAGE_KEY)).toBeNull();
  });
});
