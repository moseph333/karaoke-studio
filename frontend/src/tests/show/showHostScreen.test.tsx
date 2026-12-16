/**
 * A show's host screen, alone and beside a stage window: adding singers, the queue, calling
 * the next singer, playing a karaoke video on the stage window and a library song in the
 * host's, what happens to a video YouTube will not play in its embedded player, and the
 * silent copy of the stage's video that the host watches.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { ToastProvider } from '../../hooks/useToast';
import type { ShowVideoInfo } from '../../hooks/useShowVideos';
import type { ProjectState, SearchResult } from '../../types';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue } from '../../utils/showQueue';
import { YT_STATE } from '../../utils/youtube';
import { FakeYouTubePlayer, installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { startSongsAtOnce } from '../helpers/showCountIn';

const ZOOM = 'a3vO3thiYV4';
const SINGKING = 'WHayJZ3eMcE';

const results: SearchResult[] = [
  {
    id: ZOOM,
    title: 'ABBA - Dancing Queen (Karaoke Version)',
    artist: 'Zoom Karaoke',
    duration: 223,
    url: `https://www.youtube.com/watch?v=${ZOOM}`,
  },
  {
    id: SINGKING,
    title: 'Dancing Queen in the style of ABBA',
    artist: 'Sing King',
    duration: 255,
    url: `https://www.youtube.com/watch?v=${SINGKING}`,
  },
];

const song = {
  id: 'demo',
  status: 'ready',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
  master_audio_url: '/static/output/demo_mix.wav',
  lines: [
    {
      id: 1,
      text: 'city lights are humming',
      start_time: 2,
      end_time: 6,
      words: [
        { word: 'city', start_time: 2, end_time: 3 },
        { word: 'lights', start_time: 3, end_time: 4 },
        { word: 'are', start_time: 4, end_time: 5 },
        { word: 'humming', start_time: 5, end_time: 6 },
      ],
    },
  ],
} as unknown as ProjectState;

const videoInfo = (over: Partial<ShowVideoInfo> = {}): ShowVideoInfo => ({
  embeddable: true,
  status: 'none',
  progress: 0,
  url: null,
  error: null,
  downloads: true,
  ...over,
});

interface Server {
  videos: Record<string, ShowVideoInfo>;
  /** What a video's entry becomes once its copy is asked for. */
  onFetch: Partial<ShowVideoInfo>;
  /** The status the server refuses a copy with, while it does. */
  refuseFetch?: number;
  calls: { method: string; url: string; body: string }[];
}

let server: Server;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  startSongsAtOnce();
  installFakeYouTube();
  server = {
    videos: { [ZOOM]: videoInfo(), [SINGKING]: videoInfo({ embeddable: false }) },
    onFetch: { status: 'fetching', progress: 10 },
    calls: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      server.calls.push({ method, url, body: typeof init?.body === 'string' ? init.body : '' });
      if (url === '/api/show/videos/search') return json({ results });
      const video = url.match(/^\/api\/show\/videos\/([^/]+)(\/fetch)?$/);
      if (video) {
        const id = video[1];
        if (video[2] && server.refuseFetch) {
          return json({ detail: 'The server said no, in its own words.' }, server.refuseFetch);
        }
        if (video[2]) server.videos[id] = { ...videoInfo(server.videos[id]), ...server.onFetch };
        return json(server.videos[id] ?? videoInfo());
      }
      if (url.startsWith('/api/projects')) return json({ demo: { ...song, lines: undefined } });
      if (url === '/api/project/demo') return json(song);
      return json({ detail: 'Not found' }, 404);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  removeFakeYouTube();
});

const called = (method: string, url: string) =>
  server.calls.some((call) => call.method === method && call.url === url);

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return within(view.container);
}

/** The host screen beside a stage window, each in its own container. */
function openBoth() {
  const stageView = render(<StageWindow />, {
    container: document.body.appendChild(document.createElement('div')),
  });
  return { host: openHost(), stage: within(stageView.container), stageRoot: stageView.container };
}

type Screen = ReturnType<typeof openHost>;

async function addVideo(host: Screen, singer: string, title: string) {
  fireEvent.change(host.getByLabelText('Singer'), { target: { value: singer } });
  if (!host.queryByTestId('show-video-results')) {
    fireEvent.change(host.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'dancing queen' },
    });
    fireEvent.click(host.getByRole('button', { name: 'Search' }));
  }
  fireEvent.click(await host.findByRole('button', { name: `Add the video ${title}` }));
}

async function addLibrarySong(host: Screen, singer: string) {
  fireEvent.change(host.getByLabelText('Singer'), { target: { value: singer } });
  fireEvent.click(host.getByRole('tab', { name: 'Library' }));
  fireEvent.click(await host.findByRole('button', { name: 'Add the song Neon Skyline' }));
}

const savedQueue = (): ShowQueue =>
  JSON.parse(localStorage.getItem(SHOW_QUEUE_STORAGE_KEY) ?? '[]') as ShowQueue;
const queuedSingers = (host: Screen) =>
  host.queryAllByTestId('show-queue-row').map((row) => row.textContent ?? '');

describe('the host screen before anyone is queued', () => {
  it('says nobody is on and invites a first singer', () => {
    const host = openHost();

    expect(host.getByRole('heading', { name: 'Nobody is on' })).toBeInTheDocument();
    expect(host.getByText('Nobody is waiting. Add a singer and their song.')).toBeInTheDocument();
    expect(host.getByRole('heading', { name: 'Add a singer' })).toBeInTheDocument();
    expect(host.queryByRole('button', { name: 'Start the song' })).toBeNull();
  });

  it('keeps the name of the night, falling back when it is emptied', () => {
    const host = openHost();
    const name = host.getByLabelText('Name of the night');

    fireEvent.change(name, { target: { value: 'Thursday at the bar' } });
    expect(document.title).toBe('Thursday at the bar · Karaoke Studio');

    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.blur(name);
    expect(name).toHaveValue('Karaoke night');
  });
});

describe('what a night needs first, said before it goes wrong', () => {
  it('says to open the stage window first, and that the TV is this computer’s screen', () => {
    const host = openHost();

    expect(
      host.getByText(/First open the stage window and move it to the TV, which has to be this/)
    ).toBeInTheDocument();
    expect(host.getByRole('button', { name: 'Open the stage window' })).toBeInTheDocument();
  });

  it('says only to add a singer once a stage window is open', () => {
    const { host } = openBoth();

    expect(
      host.getByText('Add a singer and their song, then start them from here.')
    ).toBeInTheDocument();
    expect(host.queryByRole('button', { name: 'Open the stage window' })).toBeNull();
  });

  it('says the room would see nothing when a singer is called with no stage window', async () => {
    const host = openHost();

    await addLibrarySong(host, 'Alex');

    const hint = host.getByTestId('show-no-stage-hint');
    expect(hint).toHaveTextContent('the room would see nothing on the TV');
    expect(within(hint).getByRole('button', { name: 'Open it first' })).toBeInTheDocument();
  });

  it('keeps saying so while a library song plays to this screen alone', async () => {
    const host = openHost();
    await addLibrarySong(host, 'Alex');

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));

    const hint = await host.findByText(/the room sees the lyrics on this screen only/);
    expect(hint).toBeInTheDocument();
    expect(host.getByRole('button', { name: 'Open it now' })).toBeInTheDocument();
  });

  it('says none of it beside a stage window', async () => {
    const { host } = openBoth();
    await addLibrarySong(host, 'Alex');

    expect(host.queryByTestId('show-no-stage-hint')).toBeNull();
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await host.findByTestId('show-song-stage');
    expect(host.queryByTestId('show-no-stage-hint')).toBeNull();
  });
});

describe('a night YouTube refuses the server', () => {
  /** Answers the video search in the test's own way. */
  function searchAnswers(answer: () => Response) {
    const rest = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input) === '/api/show/videos/search' ? answer() : rest(input, init)
    );
  }
  const search = (host: Screen) => {
    fireEvent.change(host.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'dancing queen' },
    });
    fireEvent.click(host.getByRole('button', { name: 'Search' }));
  };

  it('says it is YouTube and what still works, not to try again', async () => {
    const said =
      'YouTube is not answering this server right now, so videos cannot be searched. Songs from the Library still play, and so does a pasted YouTube link.';
    searchAnswers(() => json({ detail: said }, 502));
    const host = openHost();

    search(host);

    expect(await host.findByRole('alert')).toHaveTextContent(said);
    expect(host.queryByText(/The search did not answer/)).toBeNull();
  });

  it('still says the search did not answer when the server says no more than that', async () => {
    searchAnswers(() => json({}, 502));
    const host = openHost();

    search(host);

    expect(await host.findByRole('alert')).toHaveTextContent('The search did not answer.');
  });

  it('says once, where the song is picked, that copies are failing', async () => {
    searchAnswers(() => json({ results, copies_failing: true }));
    const host = openHost();
    expect(host.queryByTestId('show-copies-failing')).toBeNull();

    search(host);

    expect(await host.findByTestId('show-copies-failing')).toHaveTextContent(
      'YouTube is not letting this server copy videos right now.'
    );
  });

  it('tells the singer’s host it is not the video’s fault', async () => {
    const failed = {
      embeddable: false,
      status: 'failed',
      error: 'That video could not be downloaded. Pick another upload of the song.',
      copies_failing: true,
    } as const;
    server.videos[SINGKING] = videoInfo(failed);
    server.onFetch = failed;
    const host = openHost();
    await addVideo(host, 'Alex', results[1].title);

    fireEvent.click(await host.findByRole('button', { name: 'Start the song' }));

    const now = within(host.getByRole('region', { name: 'Now singing' }));
    expect(await now.findByRole('alert')).toHaveTextContent(
      'YouTube is not letting this server copy videos right now, so this one cannot be played.'
    );
    // Another upload from the same channels would fail the same way
    expect(now.queryByText(/Pick another upload of the song/)).toBeNull();
  });
});

describe('leaving the host screen', () => {
  /** What the browser does when the page is about to go: true when it would ask first. */
  const browserAsks = () => {
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    return leaving.defaultPrevented;
  };

  it('is a plain link between songs, and the browser does not ask', async () => {
    const host = openHost();
    await addLibrarySong(host, 'Alex');

    expect(host.getByRole('link', { name: 'Back to the songs' })).toBeInTheDocument();
    expect(browserAsks()).toBe(false);
  });

  it('asks first while somebody is singing: the song stops with the page', async () => {
    const host = openHost();
    await addLibrarySong(host, 'Alex');
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));

    // A reload, the Back key or a swipe: the browser's own question
    expect(browserAsks()).toBe(true);
    // And the link that is the first thing on the screen asks in place
    expect(host.queryByRole('link', { name: 'Back to the songs' })).toBeNull();
    fireEvent.click(host.getByRole('button', { name: 'Back to the songs' }));
    expect(host.getByRole('alertdialog')).toHaveTextContent(
      'Alex is singing. Leave the show? The song stops.'
    );

    fireEvent.click(host.getByRole('button', { name: 'Stay' }));
    expect(host.queryByRole('alertdialog')).toBeNull();
    expect(host.getByRole('region', { name: 'Now singing' })).toBeInTheDocument();
  });

  it('stops asking once the song is over', async () => {
    const host = openHost();
    await addLibrarySong(host, 'Alex');
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    expect(browserAsks()).toBe(true);

    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));

    expect(browserAsks()).toBe(false);
    expect(host.getByRole('link', { name: 'Back to the songs' })).toBeInTheDocument();
  });
});

describe('adding a singer', () => {
  it('searches YouTube for a karaoke video of the song and queues the one picked', async () => {
    const host = openHost();

    await addVideo(host, 'Alex', results[0].title);

    // The server adds "karaoke" to the words and says what tells the videos apart
    const search = server.calls.find((call) => call.url === '/api/show/videos/search');
    expect(JSON.parse(search?.body ?? '{}')).toEqual({ query: 'dancing queen', more: false });
    expect(queuedSingers(host)).toHaveLength(1);
    expect(queuedSingers(host)[0]).toContain('Alex');
    expect(queuedSingers(host)[0]).toContain('Video');
    expect(savedQueue()).toMatchObject([
      { singer: 'Alex', status: 'waiting', source: { kind: 'youtube', videoId: ZOOM } },
    ]);
    // Ready for the next singer
    expect(host.getByLabelText('Singer')).toHaveValue('');
  });

  it('clears the search box and its results once the song is queued', async () => {
    const host = openHost();

    await addVideo(host, 'Alex', results[0].title);

    expect(host.getByLabelText('Song, artist or a YouTube link')).toHaveValue('');
    expect(host.queryByTestId('show-video-results')).toBeNull();
    expect(host.getByText(/Search for the song and pick a karaoke video/)).toBeInTheDocument();
    expect(host.getByLabelText('Singer')).toHaveFocus();
  });

  it('keeps the search when the song was not queued for want of a name', async () => {
    const host = openHost();
    fireEvent.change(host.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'dancing queen' },
    });
    fireEvent.click(host.getByRole('button', { name: 'Search' }));

    fireEvent.click(await host.findByRole('button', { name: `Add the video ${results[0].title}` }));

    expect(host.getByLabelText('Song, artist or a YouTube link')).toHaveValue('dancing queen');
    expect(host.getByTestId('show-video-results')).toBeInTheDocument();
  });

  it('clears the library filter once a library song is queued', async () => {
    const host = openHost();
    fireEvent.change(host.getByLabelText('Singer'), { target: { value: 'Cy' } });
    fireEvent.click(host.getByRole('tab', { name: 'Library' }));
    await host.findByRole('button', { name: 'Add the song Neon Skyline' });
    fireEvent.change(host.getByLabelText('Find in the library'), { target: { value: 'neon' } });

    fireEvent.click(host.getByRole('button', { name: 'Add the song Neon Skyline' }));

    expect(host.getByLabelText('Find in the library')).toHaveValue('');
    expect(host.getByRole('button', { name: 'Add the song Neon Skyline' })).toBeInTheDocument();
  });

  it('asks for the singer’s name before it queues a song', async () => {
    const host = openHost();
    fireEvent.change(host.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'dancing queen' },
    });
    fireEvent.click(host.getByRole('button', { name: 'Search' }));

    fireEvent.click(await host.findByRole('button', { name: `Add the video ${results[0].title}` }));

    expect(host.getByText('Type the singer’s name first.')).toBeInTheDocument();
    expect(queuedSingers(host)).toHaveLength(0);
    expect(host.getByLabelText('Singer')).toHaveFocus();
  });

  it('takes a pasted YouTube link as the video itself', async () => {
    server.videos.dQw4w9WgXcQ = videoInfo({ title: 'Halo (Karaoke)', channel: 'KaraFun' });
    const host = openHost();
    fireEvent.change(host.getByLabelText('Singer'), { target: { value: 'Bo' } });
    fireEvent.change(host.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'https://youtu.be/dQw4w9WgXcQ' },
    });
    fireEvent.click(host.getByRole('button', { name: 'Search' }));

    fireEvent.click(await host.findByRole('button', { name: 'Add the video Halo (Karaoke)' }));

    expect(called('POST', '/api/show/videos/search')).toBe(false);
    expect(savedQueue()[0].source).toMatchObject({ kind: 'youtube', videoId: 'dQw4w9WgXcQ' });
  });

  it('queues a song from the library', async () => {
    const host = openHost();

    await addLibrarySong(host, 'Cy');

    expect(queuedSingers(host)[0]).toContain('Neon Skyline · The Midnight Static');
    expect(savedQueue()[0].source).toMatchObject({ kind: 'library', projectId: 'demo' });
  });

  it('fetches a copy at once of a video YouTube will not embed', async () => {
    const host = openHost();

    await addVideo(host, 'Alex', results[1].title);

    await waitFor(() => expect(called('POST', `/api/show/videos/${SINGKING}/fetch`)).toBe(true));
    expect(await host.findByText('Fetching a copy, 10%')).toBeInTheDocument();
  });

  it('says a copy the server would not start has failed, in a host’s words', async () => {
    server.refuseFetch = 507;
    const host = openHost();

    await addVideo(host, 'Alex', results[1].title);

    // The row no longer says a copy is on its way when none is
    expect(await host.findByText('Cannot be played. Pick another video')).toBeInTheDocument();
    expect(host.queryByText('Fetching a copy')).toBeNull();

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    const said = await host.findByRole('alert');
    expect(said).toHaveTextContent('This server is out of room');
    // The studio's own full-disk words tell the reader to delete songs: not a host's to do
    expect(said).not.toHaveTextContent('in its own words');
    expect(host.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('says so when the request for a copy never reached the server', async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith('/fetch')) throw new TypeError('Failed to fetch');
      return answer(input, init);
    });
    const host = openHost();

    await addVideo(host, 'Alex', results[1].title);

    expect(await host.findByText('Cannot be played. Pick another video')).toBeInTheDocument();
  });

  it('asks for the copy again when the server has forgotten the one it was fetching', async () => {
    const host = openHost();
    await addVideo(host, 'Alex', results[1].title);
    expect(await host.findByText('Fetching a copy, 10%')).toBeInTheDocument();
    const asked = () =>
      server.calls.filter((call) => call.url === `/api/show/videos/${SINGKING}/fetch`).length;
    expect(asked()).toBe(1);

    // The server restarted: its jobs are in memory, so it knows of no copy
    server.videos[SINGKING] = videoInfo({ embeddable: false });

    await waitFor(() => expect(asked()).toBe(2), { timeout: 4000 });
    expect(await host.findByText('Fetching a copy, 10%')).toBeInTheDocument();
  });

  it('asks the server for the copy again when Try again is pressed', async () => {
    const failed = { status: 'failed', error: 'The download failed.' } as const;
    server.videos[SINGKING] = videoInfo({ embeddable: false, ...failed });
    server.onFetch = failed;
    const { host } = openBoth();
    await addVideo(host, 'Alex', results[1].title);
    const asked = () =>
      server.calls.filter((call) => call.url === `/api/show/videos/${SINGKING}/fetch`).length;

    // Starting the singer is a new try too: the failure may be ten minutes old
    fireEvent.click(await host.findByRole('button', { name: 'Start the song' }));
    await waitFor(() => expect(asked()).toBe(1));
    expect(await host.findByRole('alert')).toHaveTextContent('The download failed.');

    fireEvent.click(host.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(asked()).toBe(2));

    // This time the server takes it
    server.onFetch = { status: 'fetching', progress: 10, error: null };
    fireEvent.click(host.getByRole('button', { name: 'Try again' }));
    expect(await host.findByText(/the server is fetching a copy/)).toBeInTheDocument();
    expect(host.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('fetches nothing for a video YouTube will embed', async () => {
    const host = openHost();

    await addVideo(host, 'Alex', results[0].title);

    await waitFor(() => expect(called('GET', `/api/show/videos/${ZOOM}`)).toBe(true));
    expect(called('POST', `/api/show/videos/${ZOOM}/fetch`)).toBe(false);
  });
});

describe('the queue', () => {
  async function three() {
    const host = openHost();
    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Bo', results[0].title);
    await addVideo(host, 'Cy', results[0].title);
    return host;
  }
  /** The singers waiting, top to bottom, as the queue lists them. */
  const order = (host: Screen) => queuedSingers(host).map((row) => row.match(/Alex|Bo|Cy/)?.[0]);

  it('calls the first singer and lists the rest in order', async () => {
    const host = await three();

    expect(host.getByRole('heading', { name: 'Up next' })).toBeInTheDocument();
    expect(order(host)).toEqual(['Alex', 'Bo', 'Cy']);
    // Marked, not disabled: the focus can rest there (showQueueFocus.test.tsx)
    expect(host.getByRole('button', { name: 'Move Alex up' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(host.getByRole('button', { name: 'Move Cy down' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('moves a singer and takes one off', async () => {
    const host = await three();

    fireEvent.click(host.getByRole('button', { name: 'Move Cy up' }));
    expect(order(host)).toEqual(['Alex', 'Cy', 'Bo']);

    fireEvent.click(host.getByRole('button', { name: 'Take Alex off the queue' }));
    expect(order(host)).toEqual(['Cy', 'Bo']);
  });

  it('comes back after a reload, with the singer who was on at the head of the line', async () => {
    const host = await three();
    fireEvent.click(host.getByRole('button', { name: 'Start Bo' }));
    expect(host.getByRole('heading', { name: 'Now singing' })).toBeInTheDocument();

    document.body.innerHTML = '';
    const reloaded = openHost();

    expect(reloaded.getByRole('heading', { name: 'Up next' })).toBeInTheDocument();
    expect(order(reloaded)).toEqual(['Bo', 'Alex', 'Cy']);
  });
});

describe('singers taking turns', () => {
  const order = (host: Screen) => queuedSingers(host).map((row) => row.match(/Alex|Bo|Cy/)?.[0]);
  const turns = (host: Screen) => host.getByRole('switch', { name: 'Take turns' });

  it('puts a singer’s second song behind those who have not been on, and says where', async () => {
    const host = openHost();
    expect(turns(host)).toBeChecked();

    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Bo', results[0].title);
    await addVideo(host, 'Alex', results[0].title);
    expect(order(host)).toEqual(['Alex', 'Bo', 'Alex']);

    await addVideo(host, 'Cy', results[0].title);
    expect(order(host)).toEqual(['Alex', 'Bo', 'Cy', 'Alex']);
    expect(await host.findByText('Cy is in the queue, after Bo')).toBeInTheDocument();
    expect(savedQueue().map((entry) => entry.singer)).toEqual(['Alex', 'Bo', 'Cy', 'Alex']);
  });

  it('has its switch under the waiting singers, where the night’s other one goes too', async () => {
    const host = openHost();
    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Bo', results[0].title);

    // Right under the heading are the singers: the switches are set once a night
    const heading = host.getByRole('heading', { name: /^Queue/ });
    const list = host.getByTestId('show-queue');
    const after = (one: Element, other: Element) =>
      Boolean(one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(heading, list)).toBe(true);
    const turns = host.getByRole('switch', { name: /Take turns/ });
    expect(after(list, turns)).toBe(true);
    expect(host.getByTestId('show-queue-rules')).toContainElement(turns);
    expect(host.getByRole('region', { name: /^Queue/ })).toContainElement(turns);
  });

  it('says so when a singer goes ahead of everyone waiting', async () => {
    const host = openHost();
    await addVideo(host, 'Alex', results[0].title);
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await addVideo(host, 'Alex', results[0].title);

    await addVideo(host, 'Bo', results[0].title);

    expect(order(host)).toEqual(['Bo', 'Alex']);
    expect(await host.findByText('Bo is in the queue, next to sing')).toBeInTheDocument();
  });

  it('puts a singer who goes again behind those still waiting for a turn', async () => {
    const host = openHost();
    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Bo', results[0].title);
    await addVideo(host, 'Cy', results[0].title);
    await addVideo(host, 'Bo', results[0].title);
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
    expect(order(host)).toEqual(['Bo', 'Cy', 'Bo']);

    fireEvent.click(host.getByRole('button', { name: 'Again: put Alex back in the queue' }));

    expect(order(host)).toEqual(['Bo', 'Cy', 'Alex', 'Bo']);
  });

  it('adds to the end of the line once turned off, and stays off after a reload', async () => {
    const host = openHost();
    fireEvent.click(turns(host));
    expect(turns(host)).not.toBeChecked();

    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Bo', results[0].title);
    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Cy', results[0].title);
    expect(order(host)).toEqual(['Alex', 'Bo', 'Alex', 'Cy']);
    expect(await host.findByText('Cy is in the queue')).toBeInTheDocument();

    document.body.innerHTML = '';
    expect(turns(openHost())).not.toBeChecked();
  });

  it('moves nobody when it is turned on or off', async () => {
    const host = openHost();
    fireEvent.click(turns(host));
    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Bo', results[0].title);

    fireEvent.click(turns(host));

    expect(turns(host)).toBeChecked();
    expect(order(host)).toEqual(['Alex', 'Alex', 'Bo']);
  });
});

describe('a video with no stage window open', () => {
  it('says where videos play and offers to open the window', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const host = openHost();
    await addVideo(host, 'Alex', results[0].title);

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));

    expect(
      host.getByText('A video plays on the stage window, and none is open.')
    ).toBeInTheDocument();
    fireEvent.click(host.getByRole('button', { name: 'Open it for this video' }));
    expect(open).toHaveBeenCalledWith('/?stage=1', 'karaoke-stage', expect.any(String));
    open.mockRestore();
  });
});

describe('a show beside its stage window', () => {
  it('knows the stage window is open', () => {
    const { host } = openBoth();

    expect(host.getByText('The stage window is open')).toBeInTheDocument();
  });

  it('shows the night’s name on the stage until a singer is queued, then calls them', async () => {
    const { host, stage } = openBoth();
    expect(stage.getByRole('heading', { name: 'Karaoke night' })).toBeInTheDocument();

    await addVideo(host, 'Alex', results[0].title);

    expect(stage.getByTestId('stage-up-next')).toHaveTextContent('Alex');
    expect(stage.getByTestId('stage-up-next')).toHaveTextContent(results[0].title);
  });

  it('plays a video on the stage window and follows it from the host', async () => {
    const { host, stage } = openBoth();
    await addVideo(host, 'Alex', results[0].title);

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});

    const player = FakeYouTubePlayer.current!;
    expect(player.options.videoId).toBe(ZOOM);
    expect(stage.getByTestId('stage-youtube')).toBeInTheDocument();
    expect(host.getByRole('heading', { name: 'Now singing' })).toBeInTheDocument();

    act(() => player.setState(YT_STATE.playing, 30));
    fireEvent.click(host.getByRole('button', { name: 'Pause' }));
    expect(player.calls).toContain('pause');

    act(() => player.setState(YT_STATE.paused, 31));
    fireEvent.click(host.getByRole('button', { name: 'Play' }));
    expect(player.calls.filter((call) => call === 'play').length).toBeGreaterThan(0);
  });

  it('gives a video that has started the host’s volume', async () => {
    const { host } = openBoth();
    await addVideo(host, 'Alex', results[0].title);
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});
    const player = FakeYouTubePlayer.current!;

    act(() => player.setState(YT_STATE.playing, 1));

    expect(player.calls).toContain('volume 100');
  });

  it('marks a singer as sung when their video ends, and calls the next', async () => {
    const { host, stage } = openBoth();
    await addVideo(host, 'Alex', results[0].title);
    await addVideo(host, 'Bo', results[0].title);
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});

    act(() => FakeYouTubePlayer.current!.setState(YT_STATE.ended, 223));

    expect(within(host.getByTestId('show-sung')).getByText('Alex')).toBeInTheDocument();
    expect(host.getByRole('heading', { name: 'Up next' })).toBeInTheDocument();
    expect(stage.getByTestId('stage-up-next')).toHaveTextContent('Bo');
    expect(stage.queryByTestId('stage-youtube')).toBeNull();
  });

  it('ends a song from the host and lets the singer go again', async () => {
    const { host } = openBoth();
    await addVideo(host, 'Alex', results[0].title);
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));

    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
    expect(host.getByRole('heading', { name: 'Nobody is on' })).toBeInTheDocument();

    fireEvent.click(host.getByRole('button', { name: 'Again: put Alex back in the queue' }));
    expect(queuedSingers(host)[0]).toContain('Alex');
    expect(host.queryByTestId('show-sung')).toBeNull();
  });

  it('plays the server’s copy of a video YouTube refuses when it is played', async () => {
    server.onFetch = { status: 'ready', url: `/api/show/videos/${ZOOM}/file`, progress: 100 };
    const { host, stage } = openBoth();
    await addVideo(host, 'Alex', results[0].title);
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});

    // YouTube listed it as embeddable and its player says otherwise
    act(() => FakeYouTubePlayer.current!.fail(150));

    await waitFor(() => expect(called('POST', `/api/show/videos/${ZOOM}/fetch`)).toBe(true));
    const video = await stage.findByTestId('stage-file-video');
    expect(video).toHaveAttribute('src', `/api/show/videos/${ZOOM}/file`);
    expect(stage.queryByTestId('stage-youtube')).toBeNull();
  });

  it('waits on the card while a refused video’s copy is fetched', async () => {
    const { host, stage } = openBoth();
    await addVideo(host, 'Alex', results[0].title);
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});

    act(() => FakeYouTubePlayer.current!.fail(150));

    expect(await host.findByText(/the server is fetching a copy/)).toBeInTheDocument();
    expect(stage.getByTestId('stage-up-next')).toHaveTextContent('Alex');
  });

  it('says so when a video is gone, and lets the host skip it', async () => {
    const { host } = openBoth();
    await addVideo(host, 'Alex', results[0].title);
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});

    act(() => FakeYouTubePlayer.current!.fail(100));

    expect(host.getByRole('alert')).toHaveTextContent(/gone or private/);
    fireEvent.click(host.getByRole('button', { name: 'Skip' }));
    expect(within(host.getByTestId('show-sung')).getByText('Skipped')).toBeInTheDocument();
  });

  it('plays a library song in the host’s window with its lyrics on the stage', async () => {
    const { host, stage, stageRoot } = openBoth();
    await addLibrarySong(host, 'Cy');

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));

    const audio = (await host.findByTestId('show-audio')) as HTMLAudioElement;
    expect(audio).toHaveAttribute('src', '/static/output/demo_mix.wav');
    fireEvent.canPlay(audio);
    expect(audio.play).toHaveBeenCalled();
    fireEvent.play(audio);
    expect(host.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    // The stage window follows the host's lyrics stage, as it does the studio's
    expect(stage.getByTestId('lyric-display-stage')).toBeInTheDocument();
    expect(stageRoot.querySelector('[data-testid="stage-window"]')).toHaveAttribute(
      'data-scene',
      'lyrics'
    );
    expect(FakeYouTubePlayer.instances).toHaveLength(0);

    fireEvent.ended(audio);
    expect(within(host.getByTestId('show-sung')).getByText('Cy')).toBeInTheDocument();
    expect(stage.queryByTestId('lyric-display-stage')).toBeNull();
  });
});

describe('a library song’s lyrics on the host screen', () => {
  /** The host screen alone: a stage window in the same document would hear its keys too. */
  async function playing() {
    const host = openHost();
    await addLibrarySong(host, 'Cy');
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    const audio = (await host.findByTestId('show-audio')) as HTMLAudioElement;
    fireEvent.canPlay(audio);
    fireEvent.play(audio);
    return { host, audio };
  }

  it('are to watch, not to press: a click on a word moves nobody’s song', async () => {
    const { host, audio } = await playing();
    audio.currentTime = 1;

    const screenOfStage = host.getByTestId('stage-screen');
    expect(screenOfStage).toHaveAttribute('inert');
    // jsdom does not know `inert`, so the press itself is tried too
    screenOfStage.querySelectorAll('button').forEach((button) => fireEvent.click(button));

    expect(audio.currentTime).toBe(1);
  });

  it('leave the song to be moved from the slider', async () => {
    const { host } = await playing();

    expect(host.getByRole('slider', { name: 'Song position' })).toBeEnabled();
  });

  it('have that slider under them, so the controls beside them stay a short column', async () => {
    const { host } = await playing();

    const picture = host.getByTestId('show-song-stage');
    const slider = host.getByRole('slider', { name: 'Song position' });
    expect(picture).toContainElement(slider);
    expect(
      host.getByTestId('stage-screen').compareDocumentPosition(slider) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // The song's buttons and its volume are the column beside the picture
    expect(picture).not.toContainElement(host.getByRole('button', { name: 'Song is over' }));
  });

  it('are paused by Space, but not from under a dialog', async () => {
    const { audio } = await playing();
    const pause = vi.spyOn(audio, 'pause');

    // The stats, or signing in again, over the night: the key is the dialog's
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    fireEvent.keyDown(window, { key: ' ' });
    expect(pause).not.toHaveBeenCalled();

    dialog.remove();
    fireEvent.keyDown(window, { key: ' ' });
    expect(pause).toHaveBeenCalledTimes(1);
  });
});

describe('the host screen’s notices', () => {
  it('say who joined from Add a singer under its heading, not in a notice over the queue', async () => {
    render(
      <ToastProvider>
        <ShowScreen />
      </ToastProvider>
    );
    const host = within(document.body) as unknown as Screen;
    // A line of its own that is there before it has anything to say: a status is read out
    // when its words change, and the lists under it do not move when it speaks
    const joined = host.getByTestId('show-add-joined');
    expect(joined).toHaveAttribute('role', 'status');
    expect(joined).toBeEmptyDOMElement();
    expect(joined.className).toContain('min-h-[1.5rem]');

    await addVideo(host, 'Alex', results[0].title);
    await waitFor(() => expect(joined).toHaveTextContent(/^Alex is in the queue$/));
    // No notice floats over the page for it: one for each singer lay over the queue's names
    expect(document.querySelector('[data-toast-type]')).toBeNull();

    // It has said its piece once the next name is typed
    fireEvent.change(host.getByLabelText('Singer'), { target: { value: 'B' } });
    expect(joined).toBeEmptyDOMElement();

    await addVideo(host, 'Bo', results[0].title);
    await waitFor(() => expect(joined).toHaveTextContent(/^Bo is in the queue$/));
    expect(host.queryByText('Alex is in the queue')).toBeNull();
    expect(document.querySelector('[data-toast-type]')).toBeNull();
  });

  it('come up at the lower left of a wide window, clear of Add a singer', () => {
    render(
      <ToastProvider>
        <ShowScreen />
      </ToastProvider>
    );

    expect(document.querySelector('[aria-label="Notifications"]')).toHaveAttribute(
      'data-side',
      'start'
    );
  });
});

describe('the stage’s video on the host screen', () => {
  /** A video started with a stage window open, and both players made. */
  async function playing() {
    const both = openBoth();
    await addVideo(both.host, 'Alex', results[0].title);
    fireEvent.click(both.host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});
    return both;
  }

  it('shows the same video in a player of its own, without sound', async () => {
    const { host } = await playing();

    const monitor = FakeYouTubePlayer.monitor!;
    expect(monitor).not.toBe(FakeYouTubePlayer.current);
    expect(monitor.options.videoId).toBe(ZOOM);
    expect(monitor.options.playerVars).toMatchObject({ mute: 1, autoplay: 0, controls: 0 });
    expect(host.getByTestId('show-monitor-youtube')).toBeInTheDocument();
    expect(
      host.getByText('The video on the stage window, shown here without sound.')
    ).toBeInTheDocument();
  });

  it('has the slider that moves the video under that player', async () => {
    const { host } = await playing();

    const picture = host.getByTestId('show-video-stage');
    const slider = host.getByRole('slider', { name: 'Song position' });
    expect(picture).toContainElement(host.getByTestId('show-monitor-youtube'));
    expect(picture).toContainElement(slider);
    expect(
      host.getByTestId('show-monitor-youtube').compareDocumentPosition(slider) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('starts where the stage’s video is and pauses when it does', async () => {
    await playing();
    const monitor = FakeYouTubePlayer.monitor!;
    act(() => monitor.ready());
    expect(monitor.calls).toEqual([]);

    act(() => FakeYouTubePlayer.current!.setState(YT_STATE.playing, 30));

    expect(monitor.calls.filter((call) => call.startsWith('seek'))).toHaveLength(1);
    expect(monitor.time).toBeCloseTo(30.25, 1);
    expect(monitor.calls).toContain('play');

    monitor.state = YT_STATE.playing;
    act(() => FakeYouTubePlayer.current!.setState(YT_STATE.paused, 30.5));

    expect(monitor.calls).toContain('pause');
  });

  it('catches up with a video that was playing before its own player was ready', async () => {
    await playing();
    const monitor = FakeYouTubePlayer.monitor!;
    act(() => FakeYouTubePlayer.current!.setState(YT_STATE.playing, 12));
    expect(monitor.calls).toEqual([]);

    act(() => monitor.ready());

    expect(monitor.time).toBeGreaterThanOrEqual(12);
    expect(monitor.calls).toContain('play');
  });

  it('is never given sound, whatever the host’s volume', async () => {
    const { host } = await playing();
    const monitor = FakeYouTubePlayer.monitor!;
    act(() => monitor.ready());
    act(() => FakeYouTubePlayer.current!.setState(YT_STATE.playing, 1));

    fireEvent.change(host.getByTestId('show-volume'), { target: { value: '0.5' } });

    expect(FakeYouTubePlayer.current!.calls).toContain('volume 50');
    expect(monitor.isMuted()).toBe(true);
    expect(monitor.calls.some((call) => /^(volume|unmute)/.test(call))).toBe(false);
  });

  it('mutes a player that came up with sound', async () => {
    await playing();
    const monitor = FakeYouTubePlayer.monitor!;
    monitor.muted = false;

    act(() => monitor.ready());

    expect(monitor.calls).toContain('mute');
  });

  it('cannot be clicked or tabbed into', async () => {
    const { host } = await playing();

    const frame = host.getByTestId('show-monitor-youtube').parentElement!;
    expect(frame).toHaveAttribute('inert');
    expect(frame).toHaveAttribute('aria-hidden', 'true');
  });

  it('goes when the song is over', async () => {
    const { host } = await playing();
    const monitor = FakeYouTubePlayer.monitor!;

    act(() => FakeYouTubePlayer.current!.setState(YT_STATE.ended, 223));

    expect(host.queryByTestId('show-monitor')).toBeNull();
    expect(monitor.destroyed).toBe(true);
  });

  it('says so when it cannot play, and leaves the stage’s video playing', async () => {
    const { host, stage } = await playing();
    act(() => FakeYouTubePlayer.current!.setState(YT_STATE.playing, 5));

    act(() => FakeYouTubePlayer.monitor!.fail(5));

    expect(host.getByTestId('show-monitor')).toHaveTextContent(
      'The video plays on the stage window. It could not be shown here as well.'
    );
    expect(host.queryByRole('alert')).toBeNull();
    expect(host.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(stage.getByTestId('stage-youtube')).toBeInTheDocument();
    expect(FakeYouTubePlayer.current!.destroyed).toBe(false);
  });

  it('shows the server’s copy when that is what the stage plays', async () => {
    server.videos[SINGKING] = videoInfo({
      embeddable: false,
      status: 'ready',
      url: `/api/show/videos/${SINGKING}/file`,
      progress: 100,
    });
    const { host, stage } = openBoth();
    await addVideo(host, 'Alex', results[1].title);
    await waitFor(() => expect(called('GET', `/api/show/videos/${SINGKING}`)).toBe(true));
    fireEvent.click(await host.findByRole('button', { name: 'Start the song' }));
    const onStage = (await stage.findByTestId('stage-file-video')) as HTMLVideoElement;

    const monitor = (await host.findByTestId('show-monitor-file')) as HTMLVideoElement;
    expect(monitor).toHaveAttribute('src', `/api/show/videos/${SINGKING}/file`);
    expect(monitor.muted).toBe(true);
    expect(FakeYouTubePlayer.instances).toHaveLength(0);

    fireEvent.loadedMetadata(monitor);
    onStage.currentTime = 20;
    fireEvent.playing(onStage);

    expect(monitor.paused).toBe(false);
    expect(monitor.currentTime).toBeCloseTo(20.25, 1);
    expect(monitor.muted).toBe(true);

    fireEvent.pause(onStage);
    expect(monitor.paused).toBe(true);
  });

  it('is not there without a stage window, where no video plays', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const host = openHost();
    await addVideo(host, 'Alex', results[0].title);

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});

    expect(host.queryByTestId('show-monitor')).toBeNull();
    expect(FakeYouTubePlayer.instances).toHaveLength(0);
    open.mockRestore();
  });
});
