/**
 * A singer is counted in: started from the top with a stage window open, their song waits
 * while that window counts 3, 2, 1. A video's player is made when the count ends, a library
 * song loads meanwhile and starts with it. The host turns the count off with a switch, and
 * it never holds back a song the room would not see counted or that cannot follow at once.
 * The card that calls the singer says what the room's history knows of them.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { ToastProvider } from '../../hooks/useToast';
import type { ProjectState } from '../../types';
import {
  SHOW_QUEUE_STORAGE_KEY,
  SHOW_SAVED_AT_STORAGE_KEY,
  type ShowEntry,
  type ShowSource,
} from '../../utils/showQueue';
import { SHOW_RESUME_STORAGE_KEY } from '../../utils/showResume';
import { SHOW_WALK_ON_STORAGE_KEY, WALK_ON_MS } from '../../utils/showWalkOn';
import { FakeYouTubePlayer, installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';

const ZOOM = 'a3vO3thiYV4';
const SINGKING = 'WHayJZ3eMcE';
const DAY = 24 * 3600;

const video = (videoId: string): ShowSource => ({
  kind: 'youtube',
  videoId,
  title: 'ABBA - Dancing Queen (Karaoke Version)',
  artist: 'Zoom Karaoke',
  duration: 223,
});
const librarySong: ShowSource = {
  kind: 'library',
  projectId: 'demo',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
};

const song = {
  id: 'demo',
  status: 'ready',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
  master_audio_url: '/static/output/demo_mix.wav',
  lines: [],
} as unknown as ProjectState;

interface Server {
  /** Videos YouTube will not play in its embedded player. */
  blocked: string[];
  history: { nights: unknown[]; singers: unknown[] };
  calls: { method: string; url: string }[];
}
let server: Server;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  installFakeYouTube();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = { blocked: [], history: { nights: [], singers: [] }, calls: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      server.calls.push({ method: (init?.method ?? 'GET').toUpperCase(), url });
      const asked = url.match(/^\/api\/show\/videos\/([^/]+)(\/fetch)?$/);
      if (asked) {
        const blocked = server.blocked.includes(asked[1]);
        return json({
          embeddable: !blocked,
          status: blocked && asked[2] ? 'fetching' : 'none',
          progress: 0,
          url: null,
          error: null,
          downloads: true,
        });
      }
      if (url === '/api/project/demo') return json(song);
      if (url.startsWith('/api/show/history?')) return json(server.history);
      return json({ detail: 'Not found' }, 404);
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  removeFakeYouTube();
});

const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function queue(...entries: Array<[singer: string, source: ShowSource]>) {
  const waiting: ShowEntry[] = entries.map(([singer, source], index) => ({
    id: `entry-${index}`,
    singer,
    source,
    status: 'waiting',
  }));
  localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(waiting));
  localStorage.setItem(SHOW_SAVED_AT_STORAGE_KEY, String(Date.now()));
}

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return within(view.container);
}

/** The host screen beside a stage window, which has answered: the host knows it is open. */
async function openBoth() {
  const stageView = render(<StageWindow />, {
    container: document.body.appendChild(document.createElement('div')),
  });
  const host = openHost();
  await waitFor(() => expect(host.getByText('The stage window is open')).toBeInTheDocument());
  return { host, stage: within(stageView.container) };
}

const stagePlayers = () =>
  FakeYouTubePlayer.instances.filter((player) => player.options.playerVars?.mute !== 1);
const start = (host: ReturnType<typeof openHost>) =>
  fireEvent.click(host.getByRole('button', { name: 'Start the song' }));

describe('a karaoke video', () => {
  it('waits while the stage window counts the singer in, then plays', async () => {
    queue(['Alex', video(ZOOM)]);
    const { host, stage } = await openBoth();

    start(host);

    // The room sees the singer's name and the count; the host screen says what is going on
    const card = within(stage.getByTestId('stage-walk-on'));
    expect(card.getByRole('heading', { name: 'Alex' })).toBeInTheDocument();
    expect(card.getByTestId('stage-count')).toHaveTextContent('3');
    expect(host.getByTestId('show-counting-in')).toHaveTextContent(
      'The stage window is counting Alex in.'
    );
    expect(host.getByRole('heading', { name: 'Now singing' })).toBeInTheDocument();
    expect(stagePlayers()).toHaveLength(0);

    await later(WALK_ON_MS - 200);
    expect(stagePlayers()).toHaveLength(0);
    expect(card.getByTestId('stage-count')).toHaveTextContent('1');

    await later(300);
    expect(stage.queryByTestId('stage-walk-on')).toBeNull();
    expect(host.queryByTestId('show-counting-in')).toBeNull();
    expect(stagePlayers()).toHaveLength(1);
    expect(stagePlayers()[0].options.videoId).toBe(ZOOM);
  });

  it('is not started early by Play or From the top during the count', async () => {
    queue(['Alex', video(ZOOM)]);
    const { host } = await openBoth();
    start(host);

    // "Starting": the button waits with the count
    expect(host.getByRole('button', { name: /Starting/ })).toBeDisabled();
    expect(host.getByRole('button', { name: 'From the top' })).toBeDisabled();
    // Space, the host's key for play and pause, waits with them
    fireEvent.keyDown(window, { key: ' ' });
    await later(500);

    expect(stagePlayers()).toHaveLength(0);
  });

  it('never starts when the singer is taken off during the count', async () => {
    queue(['Alex', video(ZOOM)], ['Bo', video(ZOOM)]);
    const { host, stage } = await openBoth();
    start(host);

    fireEvent.click(host.getByRole('button', { name: 'Skip' }));

    expect(stage.queryByTestId('stage-walk-on')).toBeNull();
    expect(within(stage.getByTestId('stage-up-next')).getByRole('heading')).toHaveTextContent('Bo');
    await later(WALK_ON_MS + 500);
    expect(stagePlayers()).toHaveLength(0);
    expect(host.getByRole('heading', { name: 'Up next' })).toBeInTheDocument();
  });

  it('is not counted in when its copy has still to be fetched', async () => {
    server.blocked = [SINGKING];
    queue(['Alex', video(SINGKING)]);
    const { host, stage } = await openBoth();
    // The host screen has asked about the video, and knows it needs a copy
    await waitFor(() =>
      expect(server.calls.some((call) => call.url === `/api/show/videos/${SINGKING}`)).toBe(true)
    );
    await later(0);

    start(host);

    expect(stage.queryByTestId('stage-walk-on')).toBeNull();
    expect(host.queryByTestId('show-counting-in')).toBeNull();
    // The card that called the singer stays up while the copy is fetched
    expect(stage.getByTestId('stage-up-next')).toBeInTheDocument();
  });

  it('is not counted in when it is picked up where it was cut off', async () => {
    queue(['Alex', video(ZOOM)]);
    localStorage.setItem(
      SHOW_RESUME_STORAGE_KEY,
      JSON.stringify({ entryId: 'entry-0', time: 60, duration: 223 })
    );
    const { host, stage } = await openBoth();

    fireEvent.click(host.getByRole('button', { name: 'Resume at 1:00' }));
    await later(0);

    expect(stage.queryByTestId('stage-walk-on')).toBeNull();
    expect(stagePlayers()).toHaveLength(1);
  });
});

describe('a library song', () => {
  it('loads during the count and starts as it ends', async () => {
    queue(['Cy', librarySong]);
    const { host, stage } = await openBoth();

    start(host);
    const audio = (await host.findByTestId('show-audio')) as HTMLAudioElement;
    // Ready before the count is over: it waits
    fireEvent.canPlay(audio);

    expect(audio.play).not.toHaveBeenCalled();
    expect(stage.getByTestId('stage-walk-on')).toBeInTheDocument();
    // The count is what the room sees, not the song's stage behind it
    expect(stage.queryByTestId('lyric-display-stage')).toBeNull();

    await later(WALK_ON_MS + 100);
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(stage.queryByTestId('stage-walk-on')).toBeNull();
    expect(stage.getByTestId('lyric-display-stage')).toBeInTheDocument();
  });

  it('starts when it is ready, if that is after the count', async () => {
    queue(['Cy', librarySong]);
    const { host } = await openBoth();
    start(host);
    const audio = (await host.findByTestId('show-audio')) as HTMLAudioElement;

    await later(WALK_ON_MS + 100);
    expect(audio.play).not.toHaveBeenCalled();

    fireEvent.canPlay(audio);
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it('starts at once with no stage window to count on', async () => {
    queue(['Cy', librarySong]);
    const host = openHost();

    start(host);
    const audio = (await host.findByTestId('show-audio')) as HTMLAudioElement;
    fireEvent.canPlay(audio);

    expect(host.queryByTestId('show-counting-in')).toBeNull();
    expect(audio.play).toHaveBeenCalledTimes(1);
  });
});

describe('the host’s switch', () => {
  it('turns the count off, in this browser, and songs start at once', async () => {
    queue(['Alex', video(ZOOM)]);
    const { host, stage } = await openBoth();
    const counts = host.getByRole('switch', { name: 'Count singers in' });
    expect(counts).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(counts);
    expect(counts).toHaveAttribute('aria-checked', 'false');
    expect(localStorage.getItem(SHOW_WALK_ON_STORAGE_KEY)).toBe('off');

    start(host);
    await later(0);
    expect(stage.queryByTestId('stage-walk-on')).toBeNull();
    expect(stagePlayers()).toHaveLength(1);
  });

  it('stays off for the next time the host screen is opened', async () => {
    localStorage.setItem(SHOW_WALK_ON_STORAGE_KEY, 'off');
    queue(['Alex', video(ZOOM)]);
    const { host } = await openBoth();

    expect(host.getByRole('switch', { name: 'Count singers in' })).toHaveAttribute(
      'aria-checked',
      'false'
    );
  });
});

describe('what the history knows of the singer', () => {
  const night = (daysAgo: number) => {
    const ended = Math.floor(Date.now() / 1000) - daysAgo * DAY;
    return {
      id: `n${daysAgo}`,
      title: 'Karaoke night',
      started_at: ended - 3600,
      ended_at: ended,
      songs: 12,
      singers: 6,
    };
  };

  it('is on the card that calls them, on the count, and told to the host', async () => {
    server.history = {
      nights: [night(7), night(14), night(21)],
      singers: [
        {
          name: 'Bo',
          songs: 9,
          last_at: Math.floor(Date.now() / 1000) - 7 * DAY,
        },
      ],
    };
    queue(['Alex', video(ZOOM)], ['bo', video(ZOOM)]);
    const { host, stage } = await openBoth();

    // Nobody the history has written down: new, now that it has three nights to know by
    await waitFor(() =>
      expect(stage.getByTestId('stage-singer-note')).toHaveTextContent('First time here')
    );
    expect(host.getByTestId('show-next-note')).toHaveTextContent(
      'The stage window says: First time here'
    );

    start(host);
    expect(
      within(stage.getByTestId('stage-walk-on')).getByTestId('stage-singer-note')
    ).toHaveTextContent('First time here');

    // Bo, whatever the capitals, has sung nine songs here: this is the tenth
    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
    expect(stage.getByTestId('stage-singer-note')).toHaveTextContent('10th song here');
  });

  it('says nothing while the history is too young to know a regular from a newcomer', async () => {
    server.history = { nights: [night(7)], singers: [] };
    queue(['Alex', video(ZOOM)]);
    const { host, stage } = await openBoth();
    await waitFor(() =>
      expect(server.calls.some((call) => call.url.startsWith('/api/show/history?'))).toBe(true)
    );
    await later(0);

    expect(stage.getByTestId('stage-up-next')).toBeInTheDocument();
    expect(stage.queryByTestId('stage-singer-note')).toBeNull();
    expect(host.queryByTestId('show-next-note')).toBeNull();
  });
});
