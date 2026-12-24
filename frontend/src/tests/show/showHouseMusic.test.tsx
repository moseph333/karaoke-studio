/**
 * A show's house music on the host screen: the player that puts the room's list on while
 * nobody is singing (`hooks/useHouseMusic`), and the panel the host keeps the list with
 * (`show/ShowHouseMusic`).
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import {
  HOUSE_RETRY_MS,
  useHouseMusic,
  type UseHouseMusic,
  type UseHouseMusicOptions,
} from '../../hooks/useHouseMusic';
import { ToastProvider } from '../../hooks/useToast';
import {
  HOUSE_APPLAUSE_MS,
  HOUSE_COUNT_FADE_MS,
  HOUSE_DEFAULT_VOLUME,
  HOUSE_FADE_IN_MS,
  HOUSE_FADE_OUT_MS,
  HOUSE_POLL_MS,
  loadHouseChoice,
  saveHouseChoice,
  type HouseTrack,
} from '../../utils/houseMusic';

type Listed = Pick<HouseTrack, 'id' | 'title' | 'artist' | 'duration' | 'status'> &
  Partial<HouseTrack>;

const song = (
  id: string,
  title: string,
  artist: string,
  extra: Partial<HouseTrack> = {}
): Listed => ({
  id,
  title,
  artist,
  duration: 200,
  status: 'ready',
  progress: 100,
  error: null,
  url: `/api/show/music/audio/${id}`,
  ...extra,
});
const DREAMS = song('aaa1', 'Dreams', 'Fleetwood Mac', { duration: 257 });
const JOLENE = song('bbb2', 'Jolene', 'Dolly Parton', { duration: 162 });
const CLOSING_TIME = song('ccc3', 'Closing Time', 'Semisonic', { duration: 267 });

interface Server {
  tracks: Listed[];
  closing: string | null;
  downloads: boolean;
  limit: number;
  /** What a search finds, and whether a catalog answered. */
  found: Array<{ title: string; artist: string; duration: number; year?: number }>;
  sources: string[];
  /** Set when what was typed is a playlist's link. */
  playlist: { name: string; more: boolean } | null;
  /** What a change answers when it is refused. */
  refusal: { status: number; detail: string } | null;
  calls: { method: string; url: string; body: string }[];
}

let server: Server;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const listing = () => ({
  tracks: server.tracks,
  closing: server.closing,
  limit: server.limit,
  downloads: server.downloads,
});

const asked = (method: string, path: string) =>
  server.calls.filter((call) => call.method === method && call.url.startsWith(path));

beforeEach(() => {
  server = {
    tracks: [],
    closing: null,
    downloads: true,
    limit: 200,
    found: [],
    sources: ['deezer'],
    playlist: null,
    refusal: null,
    calls: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : '';
      server.calls.push({ method, url, body });
      if (url.startsWith('/api/projects')) return json({});
      if (url === '/api/show/requests') return json({ requests: [] });
      if (url.startsWith('/api/show/blocklist')) return json({ blocked: [], limit: 200 });
      if (!url.startsWith('/api/show/music')) return json({ detail: 'Not found' }, 404);
      if (method !== 'GET' && server.refusal) {
        return json({ detail: server.refusal.detail }, server.refusal.status);
      }
      if (url === '/api/show/music/search') {
        const have = (found: { title: string; artist: string }) =>
          server.tracks.some((t) => t.title === found.title && t.artist === found.artist);
        return json({
          sources: server.sources,
          playlist: server.playlist,
          results: server.found.map((found) => ({ ...found, album: '', listed: have(found) })),
        });
      }
      if (url === '/api/show/music' && method === 'POST') {
        const sent = JSON.parse(body) as { title: string; artist: string; duration?: number };
        const added = song(`new${server.tracks.length}`, sent.title, sent.artist, {
          duration: sent.duration ?? null,
          status: 'fetching',
          progress: 0,
          url: null,
        });
        server.tracks = [...server.tracks, added];
        return json({ track: added, ...listing() });
      }
      if (url === '/api/show/music/all') {
        const sent = JSON.parse(body) as { songs: { title: string; artist: string }[] };
        const room = Math.max(0, server.limit - server.tracks.length);
        const added = sent.songs.slice(0, room).map((one, n) =>
          song(`all${server.tracks.length + n}`, one.title, one.artist, {
            status: 'fetching',
            progress: 0,
            url: null,
          })
        );
        server.tracks = [...server.tracks, ...added];
        return json({
          added: added.length,
          already: 0,
          left_out: sent.songs.length - added.length,
          ...listing(),
        });
      }
      if (url === '/api/show/music/closing') {
        server.closing = (JSON.parse(body) as { track: string | null }).track;
        return json(listing());
      }
      const id = url.split('?')[0].split('/')[4];
      if (method === 'DELETE') server.tracks = server.tracks.filter((t) => t.id !== id);
      if (method === 'POST' && (url.includes('/fetch') || url.includes('/another'))) {
        server.tracks = server.tracks.map((t) =>
          t.id === id ? { ...t, status: 'fetching', progress: 0, error: null, url: null } : t
        );
      }
      return json(listing());
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  // Not `restoreAllMocks`: it would take the media element's `play` from the tests after
  vi.mocked(Math.random).mockRestore?.();
  vi.unstubAllGlobals();
});

// --- The player --------------------------------------------------------------------------

let house: UseHouseMusic;

const Player: React.FC<Partial<UseHouseMusicOptions>> = (props) => {
  house = useHouseMusic({
    room: 'main',
    onStage: false,
    countingIn: false,
    waitingForSong: false,
    credits: null,
    songs: [],
    ...props,
  });
  return house.audioProps ? <audio data-testid="house-audio" {...house.audioProps} /> : null;
};

const playMock = () => vi.mocked(window.HTMLMediaElement.prototype.play);
const pauseMock = () => vi.mocked(window.HTMLMediaElement.prototype.pause);

/** Lets `ms` pass, with the requests and timers that fall in it. */
async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** The player opened on a list, with the first song of each pick taken. */
async function openPlayer(tracks: Listed[], props: Partial<UseHouseMusicOptions> = {}) {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
  });
  vi.spyOn(Math, 'random').mockReturnValue(0);
  playMock().mockClear();
  pauseMock().mockClear();
  server.tracks = tracks;
  const view = render(<Player {...props} />);
  await pass(0);
  const audio = () => view.queryByTestId('house-audio') as HTMLAudioElement | null;
  const set = async (next: Partial<UseHouseMusicOptions>) => {
    view.rerender(<Player {...props} {...next} />);
    await pass(0);
  };
  return { audio, set };
}

const playing = (audio: HTMLAudioElement | null) => audio?.getAttribute('src') ?? null;

describe('the house music player', () => {
  it('puts a song on when the screen opens with nobody on stage, and brings it up', async () => {
    const { audio } = await openPlayer([DREAMS, JOLENE]);

    expect(playing(audio())).toBe('/api/show/music/audio/aaa1');
    expect(playMock()).toHaveBeenCalledTimes(1);
    expect(house.sounding).toBe(true);
    expect(house.track?.title).toBe('Dreams');
    // It starts silent and comes up to the host's volume
    expect(audio()?.volume).toBe(0);
    await pass(HOUSE_FADE_IN_MS / 2);
    expect(audio()?.volume).toBeGreaterThan(0);
    expect(audio()?.volume).toBeLessThan(HOUSE_DEFAULT_VOLUME);
    await pass(HOUSE_FADE_IN_MS);
    expect(audio()?.volume).toBe(HOUSE_DEFAULT_VOLUME);
  });

  it('plays nothing while the list has no song that is ready', async () => {
    const { audio } = await openPlayer([
      song('aaa1', 'Dreams', 'Fleetwood Mac', { status: 'failed', url: null }),
    ]);

    expect(audio()).toBeNull();
    expect(house.sounding).toBe(false);
    expect(playMock()).not.toHaveBeenCalled();
  });

  it('goes down under a count-in and is paused when it is gone, so it can pick up', async () => {
    const { audio, set } = await openPlayer([DREAMS, JOLENE]);
    await pass(HOUSE_FADE_IN_MS);

    await set({ onStage: true, countingIn: true });

    await pass(HOUSE_COUNT_FADE_MS / 2);
    expect(audio()?.volume).toBeGreaterThan(0);
    expect(audio()?.volume).toBeLessThan(HOUSE_DEFAULT_VOLUME);
    expect(pauseMock()).not.toHaveBeenCalled();
    await pass(HOUSE_COUNT_FADE_MS);
    expect(audio()?.volume).toBe(0);
    expect(pauseMock()).toHaveBeenCalledTimes(1);
    expect(house.sounding).toBe(false);
    // The song is still the player's: nothing was stopped or picked again
    expect(playing(audio())).toBe('/api/show/music/audio/aaa1');
  });

  it('goes down fast when a song starts without a count', async () => {
    const { audio, set } = await openPlayer([DREAMS]);
    await pass(HOUSE_FADE_IN_MS);

    await set({ onStage: true });
    await pass(HOUSE_FADE_OUT_MS);

    expect(audio()?.volume).toBe(0);
    expect(pauseMock()).toHaveBeenCalledTimes(1);
  });

  it('stays down while the applause meter is still listening', async () => {
    const { set } = await openPlayer([DREAMS]);
    await pass(HOUSE_FADE_IN_MS);
    await set({ onStage: true });
    await pass(HOUSE_FADE_OUT_MS);

    await set({ onStage: false, listening: true });
    await pass(HOUSE_APPLAUSE_MS + 100);
    expect(playMock()).toHaveBeenCalledTimes(1);
    expect(house.sounding).toBe(false);

    await set({ listening: false });
    await pass(HOUSE_APPLAUSE_MS);
    expect(playMock()).toHaveBeenCalledTimes(2);
    expect(house.sounding).toBe(true);
  });

  it('comes back with the same song once the applause is over', async () => {
    const { audio, set } = await openPlayer([DREAMS, JOLENE]);
    await pass(HOUSE_FADE_IN_MS);
    await set({ onStage: true });
    await pass(HOUSE_FADE_OUT_MS);
    expect(playMock()).toHaveBeenCalledTimes(1);

    await set({ onStage: false });

    await pass(HOUSE_APPLAUSE_MS - 100);
    expect(playMock()).toHaveBeenCalledTimes(1);
    expect(house.sounding).toBe(false);
    await pass(100);
    expect(playMock()).toHaveBeenCalledTimes(2);
    expect(house.sounding).toBe(true);
    expect(playing(audio())).toBe('/api/show/music/audio/aaa1');
    await pass(HOUSE_FADE_IN_MS);
    expect(audio()?.volume).toBe(HOUSE_DEFAULT_VOLUME);
  });

  it('stays while the singer on stage waits for their video to be copied', async () => {
    const { audio, set } = await openPlayer([DREAMS]);
    await pass(HOUSE_FADE_IN_MS);

    await set({ onStage: true, waitingForSong: true });
    await pass(HOUSE_COUNT_FADE_MS);

    expect(pauseMock()).not.toHaveBeenCalled();
    expect(audio()?.volume).toBe(HOUSE_DEFAULT_VOLUME);
  });

  it('plays another song when one ends', async () => {
    const { audio } = await openPlayer([DREAMS, JOLENE]);

    fireEvent.ended(audio()!);
    await pass(0);

    expect(playing(audio())).toBe('/api/show/music/audio/bbb2');
    expect(playMock()).toHaveBeenCalledTimes(2);
    // And the first one again after that: the list has gone round
    fireEvent.ended(audio()!);
    await pass(0);
    expect(playing(audio())).toBe('/api/show/music/audio/aaa1');
  });

  it('plays a list of one song again from the top', async () => {
    const { audio } = await openPlayer([DREAMS]);
    audio()!.currentTime = 200;

    fireEvent.ended(audio()!);
    await pass(0);

    expect(audio()!.currentTime).toBe(0);
    expect(playMock()).toHaveBeenCalledTimes(2);
  });

  it('goes to another song when the host asks for the next one', async () => {
    const { audio } = await openPlayer([DREAMS, JOLENE]);

    act(() => house.skip());
    await pass(0);

    expect(playing(audio())).toBe('/api/show/music/audio/bbb2');
  });

  it('keeps the closing song for the credits, and plays it from the top when they roll', async () => {
    server.closing = CLOSING_TIME.id;
    const { audio, set } = await openPlayer([CLOSING_TIME, DREAMS]);
    // Not the closing song, though it is first on the list
    expect(playing(audio())).toBe('/api/show/music/audio/aaa1');

    await set({ credits: 1 });

    expect(playing(audio())).toBe('/api/show/music/audio/ccc3');
    expect(house.track?.title).toBe('Closing Time');
    // Taking the credits down leaves it playing
    await set({ credits: null });
    expect(playing(audio())).toBe('/api/show/music/audio/ccc3');
  });

  it('rolls the credits to the song that was playing when no closing song was chosen', async () => {
    const { audio, set } = await openPlayer([DREAMS, JOLENE]);

    await set({ credits: 1 });

    expect(playing(audio())).toBe('/api/show/music/audio/aaa1');
  });

  it('is silent once the host switches it off, and stays off when the screen is opened again', async () => {
    const { audio } = await openPlayer([DREAMS]);
    await pass(HOUSE_FADE_IN_MS);

    act(() => house.setOn(false));
    await pass(HOUSE_FADE_OUT_MS);

    expect(audio()?.volume).toBe(0);
    expect(pauseMock()).toHaveBeenCalledTimes(1);
    expect(loadHouseChoice().on).toBe(false);
  });

  it('opens silent when it was switched off', async () => {
    saveHouseChoice({ on: false, volume: 0.4 });

    const { audio } = await openPlayer([DREAMS]);

    expect(audio()).toBeNull();
    expect(playMock()).not.toHaveBeenCalled();
  });

  it('takes the host’s volume at once, apart from the volume of the songs people sing', async () => {
    const { audio } = await openPlayer([DREAMS]);
    await pass(HOUSE_FADE_IN_MS);

    act(() => house.setVolume(0.2));

    expect(audio()?.volume).toBeCloseTo(0.2);
    expect(loadHouseChoice().volume).toBeCloseTo(0.2);
  });

  it('says so when the browser will not start it, and starts on the next press', async () => {
    const refuse = () => Promise.reject(new DOMException('no gesture yet', 'NotAllowedError'));
    playMock().mockClear();
    playMock().mockImplementationOnce(refuse);
    server.tracks = [DREAMS];
    render(<Player />);
    await waitFor(() => expect(house.held).toBe(true));
    expect(playMock()).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(document.body);

    await waitFor(() => expect(house.held).toBe(false));
    expect(playMock()).toHaveBeenCalledTimes(2);
  });

  it('leaves a copy that will not play and tries the next song a moment later', async () => {
    const { audio } = await openPlayer([DREAMS, JOLENE]);

    fireEvent.error(audio()!);
    await pass(HOUSE_RETRY_MS - 100);
    expect(playing(audio())).toBe('/api/show/music/audio/aaa1');
    await pass(100);

    expect(playing(audio())).toBe('/api/show/music/audio/bbb2');
  });

  it('reads the list again while a song is being fetched, and plays it once it is there', async () => {
    const { audio } = await openPlayer([
      song('aaa1', 'Dreams', 'Fleetwood Mac', { status: 'fetching', progress: 30, url: null }),
    ]);
    expect(audio()).toBeNull();
    const reads = asked('GET', '/api/show/music').length;

    server.tracks = [DREAMS];
    await pass(HOUSE_POLL_MS);

    expect(asked('GET', '/api/show/music').length).toBe(reads + 1);
    expect(playing(audio())).toBe('/api/show/music/audio/aaa1');
    // Nothing is being fetched any more: the list is left alone
    await pass(HOUSE_POLL_MS * 3);
    expect(asked('GET', '/api/show/music').length).toBe(reads + 1);
  });

  it('asks once more for a song whose fetch the server never finished', async () => {
    await openPlayer([song('aaa1', 'Dreams', 'Fleetwood Mac', { status: 'missing', url: null })]);

    expect(asked('POST', '/api/show/music/aaa1/fetch')).toHaveLength(1);
    await pass(HOUSE_POLL_MS * 2);
    expect(asked('POST', '/api/show/music/aaa1/fetch')).toHaveLength(1);
  });

  it('passes over the song the next singer is about to sing', async () => {
    const { audio } = await openPlayer([DREAMS, JOLENE], {
      songs: [{ title: 'Fleetwood Mac - Dreams (Karaoke Version)', artist: 'Sing King' }],
    });

    expect(playing(audio())).toBe('/api/show/music/audio/bbb2');
  });

  it('plays the song the host asks to hear, from the top', async () => {
    const { audio } = await openPlayer([DREAMS, JOLENE]);
    await pass(HOUSE_FADE_IN_MS);
    expect(playing(audio())).toBe(DREAMS.url);

    act(() => house.playNow('bbb2'));
    await pass(0);

    expect(playing(audio())).toBe(JOLENE.url);
    expect(house.sounding).toBe(true);

    // Asked for again, it starts over
    audio()!.currentTime = 42;
    act(() => house.playNow('bbb2'));

    expect(audio()!.currentTime).toBe(0);
  });

  it('plays nothing on request while a singer has the stage', async () => {
    const { audio, set } = await openPlayer([DREAMS, JOLENE]);
    await set({ onStage: true });
    await pass(HOUSE_FADE_OUT_MS);

    act(() => house.playNow('bbb2'));
    await pass(0);

    expect(playing(audio())).toBe(DREAMS.url);
    expect(house.sounding).toBe(false);
  });

  it('moves on when the song it is playing is given another recording', async () => {
    const { audio } = await openPlayer([DREAMS, JOLENE]);
    expect(playing(audio())).toBe(DREAMS.url);

    await act(async () => {
      await house.another('aaa1');
    });
    await pass(0);

    expect(asked('POST', '/api/show/music/aaa1/another?room=main')).toHaveLength(1);
    expect(playing(audio())).toBe(JOLENE.url);
  });

  it('moves on when the song it is playing is taken off the list', async () => {
    const { audio } = await openPlayer([DREAMS, JOLENE]);

    await act(async () => {
      await house.remove(DREAMS.id);
    });
    await pass(0);

    expect(playing(audio())).toBe('/api/show/music/audio/bbb2');
  });
});

// --- The panel on the host screen ----------------------------------------------------------

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return within(view.container);
}

type Screen = ReturnType<typeof openHost>;

const panel = (host: Screen) => within(host.getByTestId('show-house-music'));
const rows = (host: Screen) =>
  within(host.getByTestId('show-house-music-list'))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

describe('House music on the host screen', () => {
  it('lists the room’s songs and says where each one’s copy stands', async () => {
    server.tracks = [
      DREAMS,
      song('bbb2', 'Jolene', 'Dolly Parton', { status: 'fetching', progress: 40, url: null }),
      song('ccc3', 'Gone', 'Nobody', {
        status: 'failed',
        url: null,
        error: 'No recording of that song could be found.',
      }),
    ];

    const host = openHost();

    await waitFor(() => expect(rows(host)).toHaveLength(3));
    const [dreams, jolene, gone] = rows(host);
    expect(dreams).toContain('Dreams Fleetwood Mac · 4:17');
    expect(jolene).toContain('Getting it, 40%');
    expect(gone).toContain('No recording of that song could be found.');
    expect(panel(host).getByRole('heading', { level: 2 })).toHaveTextContent('House music3');
  });

  it('says what is playing, and goes to the next song when asked', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    server.tracks = [DREAMS, JOLENE];
    const host = openHost();
    const state = () => host.getByTestId('show-house-music-state');

    await waitFor(() => expect(state()).toHaveTextContent('Playing Dreams by Fleetwood Mac.'));
    expect(host.getByTestId('show-house-music-audio')).toHaveAttribute(
      'src',
      '/api/show/music/audio/aaa1'
    );

    fireEvent.click(panel(host).getByRole('button', { name: 'Next song' }));

    await waitFor(() => expect(state()).toHaveTextContent('Playing Jolene by Dolly Parton.'));
  });

  it('says what to do when there is nothing to play yet', async () => {
    const host = openHost();

    await waitFor(() =>
      expect(host.getByTestId('show-house-music-state')).toHaveTextContent(
        'Add a song and the music starts.'
      )
    );
    expect(host.queryByTestId('show-house-music-audio')).toBeNull();
    expect(panel(host).queryByRole('button', { name: 'Next song' })).toBeNull();
  });

  it('looks a song up by its name and adds it to the list', async () => {
    server.found = [
      { title: 'Dreams', artist: 'Fleetwood Mac', duration: 257, year: 1977 },
      { title: 'Dreams', artist: 'The Cranberries', duration: 271, year: 1993 },
    ];
    const host = openHost();
    const section = panel(host);

    fireEvent.change(section.getByLabelText('Song for the house music'), {
      target: { value: '  dreams ' },
    });
    fireEvent.click(section.getByRole('button', { name: 'Look up' }));

    const found = within(await host.findByTestId('show-house-music-found'));
    expect(found.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'Dreams Fleetwood Mac · 1977 · 4:17Add',
      'Dreams The Cranberries · 1993 · 4:31Add',
    ]);
    expect(JSON.parse(asked('POST', '/api/show/music/search')[0].body)).toEqual({
      room: 'main',
      query: 'dreams',
    });

    fireEvent.click(found.getByRole('button', { name: 'Add Dreams by Fleetwood Mac' }));

    await waitFor(() => expect(rows(host)).toHaveLength(1));
    expect(rows(host)[0]).toContain('Dreams Fleetwood Mac · 4:17');
    expect(rows(host)[0]).toContain('Getting it');
    const added = asked('POST', '/api/show/music').find((call) => call.url === '/api/show/music');
    expect(JSON.parse(added!.body)).toEqual({
      room: 'main',
      title: 'Dreams',
      artist: 'Fleetwood Mac',
      duration: 257,
    });
    // The song found says it is on the list now, and cannot be added twice
    expect(found.getAllByRole('listitem')[0]).toHaveTextContent('On the list');
    expect(found.queryByRole('button', { name: 'Add Dreams by Fleetwood Mac' })).toBeNull();
  });

  it('says so when no song is found, or no catalog answers', async () => {
    const host = openHost();
    const section = panel(host);
    const look = (words: string) => {
      fireEvent.change(section.getByLabelText('Song for the house music'), {
        target: { value: words },
      });
      fireEvent.click(section.getByRole('button', { name: 'Look up' }));
    };

    look('zzzz');
    expect(await section.findByText('No song was found for those words.')).toBeInTheDocument();

    server.sources = [];
    look('dreams');
    expect(
      await section.findByText('The song search is not answering. Try again in a moment.')
    ).toBeInTheDocument();
  });

  it('shows why the server refused a song', async () => {
    server.found = [{ title: 'Dreams', artist: 'Fleetwood Mac', duration: 257 }];
    const host = openHost();
    const section = panel(host);
    fireEvent.change(section.getByLabelText('Song for the house music'), {
      target: { value: 'dreams' },
    });
    fireEvent.click(section.getByRole('button', { name: 'Look up' }));
    const add = await section.findByRole('button', { name: 'Add Dreams by Fleetwood Mac' });
    server.refusal = { status: 409, detail: 'The list holds 200 songs.' };

    fireEvent.click(add);

    expect(await section.findByRole('alert')).toHaveTextContent('The list holds 200 songs.');
  });

  it('takes a song off the list', async () => {
    server.tracks = [DREAMS, JOLENE];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(2));

    fireEvent.click(panel(host).getByRole('button', { name: 'Remove Dreams by Fleetwood Mac' }));

    // Off the list at once, under a notice that offers Undo; the server is told when the
    // notice has left
    expect(rows(host)).toHaveLength(1);
    expect(rows(host)[0]).toContain('Jolene');
    expect(screen.getByText('Dreams is off the house music')).toBeInTheDocument();
    expect(asked('DELETE', '/api/show/music/aaa1?room=main')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));

    await waitFor(() => expect(asked('DELETE', '/api/show/music/aaa1?room=main')).toHaveLength(1));
    expect(rows(host)).toHaveLength(1);
  });

  it('puts a song taken off by mistake back with Undo, and asks the server nothing', async () => {
    server.tracks = [DREAMS, JOLENE];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(2));

    fireEvent.click(panel(host).getByRole('button', { name: 'Remove Dreams by Fleetwood Mac' }));
    expect(rows(host)).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(rows(host)).toHaveLength(2);
    expect(rows(host)[0]).toContain('Dreams');
    expect(asked('DELETE', '/api/show/music/aaa1?room=main')).toHaveLength(0);
  });

  it('makes one song the closing song, and none again', async () => {
    server.tracks = [DREAMS, CLOSING_TIME];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(2));
    const box = () =>
      panel(host).getByRole('checkbox', { name: 'Closing song is Closing Time by Semisonic' });
    expect(box()).not.toBeChecked();

    fireEvent.click(box());

    await waitFor(() => expect(box()).toBeChecked());
    expect(
      panel(host).getByRole('checkbox', { name: 'Closing song is Dreams by Fleetwood Mac' })
    ).not.toBeChecked();
    expect(JSON.parse(asked('PUT', '/api/show/music/closing')[0].body)).toEqual({
      room: 'main',
      track: 'ccc3',
    });

    fireEvent.click(box());

    await waitFor(() => expect(box()).not.toBeChecked());
    expect(JSON.parse(asked('PUT', '/api/show/music/closing')[1].body).track).toBeNull();
  });

  it('asks again for a song that could not be fetched', async () => {
    server.tracks = [
      song('ccc3', 'Gone', 'Nobody', { status: 'failed', url: null, error: 'It failed.' }),
    ];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(1));

    fireEvent.click(panel(host).getByRole('button', { name: 'Try again: Gone by Nobody' }));

    await waitFor(() => expect(rows(host)[0]).toContain('Getting it'));
    expect(asked('POST', '/api/show/music/ccc3/fetch?room=main')).toHaveLength(1);
  });

  it('has no house music on a server that keeps no copies', async () => {
    server.downloads = false;
    const host = openHost();

    expect(
      await panel(host).findByText(
        'This server keeps no copies of songs, so it has no house music.'
      )
    ).toBeInTheDocument();
    expect(panel(host).queryByLabelText('Song for the house music')).toBeNull();
    expect(host.queryByTestId('show-house-music-on')).toBeNull();
  });

  it('switches the music off and on from the panel', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    server.tracks = [DREAMS];
    const host = openHost();
    const state = () => host.getByTestId('show-house-music-state');
    await waitFor(() => expect(state()).toHaveTextContent('Playing Dreams'));

    fireEvent.click(host.getByTestId('show-house-music-on'));

    await waitFor(() => expect(state()).toHaveTextContent('The music is off.'));
    expect(loadHouseChoice().on).toBe(false);
  });

  it('keeps a long list short until the rest is asked for', async () => {
    server.tracks = Array.from({ length: 11 }, (_, n) => song(`t${n}`, `Song ${n}`, 'Band'));
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(8));

    fireEvent.click(panel(host).getByRole('button', { name: 'Show all 11 songs' }));

    expect(rows(host)).toHaveLength(11);
  });

  const LINK = 'https://open.spotify.com/playlist/37i9dQZF1DX4UtSsGT1Sbe?si=0123456789abcdef';
  const lookUp = (host: Screen, typed: string) => {
    const section = panel(host);
    fireEvent.change(section.getByLabelText('Song for the house music'), {
      target: { value: typed },
    });
    fireEvent.click(section.getByRole('button', { name: 'Look up' }));
  };

  it('lists a pasted playlist’s songs and adds them all at once', async () => {
    server.tracks = [DREAMS];
    server.playlist = { name: 'Sluggos between singers', more: false };
    server.found = [
      { title: 'Dreams', artist: 'Fleetwood Mac', duration: 257 },
      { title: 'Jolene', artist: 'Dolly Parton', duration: 162 },
      { title: 'Closing Time', artist: 'Semisonic', duration: 267 },
    ];
    const host = openHost();

    lookUp(host, LINK);

    const playlist = within(await host.findByTestId('show-house-music-playlist'));
    expect(host.getByTestId('show-house-music-playlist')).toHaveTextContent(
      'Sluggos between singers 3 songs'
    );
    expect(JSON.parse(asked('POST', '/api/show/music/search')[0].body).query).toBe(LINK);

    // The one the list has is not sent again
    fireEvent.click(playlist.getByRole('button', { name: 'Add all 2 songs' }));

    await waitFor(() => expect(rows(host)).toHaveLength(3));
    expect(JSON.parse(asked('POST', '/api/show/music/all')[0].body)).toEqual({
      room: 'main',
      songs: [
        { title: 'Jolene', artist: 'Dolly Parton', duration: 162 },
        { title: 'Closing Time', artist: 'Semisonic', duration: 267 },
      ],
    });
    expect(
      panel(host).getByText(/^2 songs added\. The server gets them one after another/)
    ).toBeInTheDocument();
    expect(host.getByTestId('show-house-music-progress')).toHaveTextContent(
      'Getting the songs: 1 of 3 are ready.'
    );
    const all = playlist.getByRole('button', { name: 'All on the list' });
    expect(all).toBeDisabled();
    expect(
      within(host.getByTestId('show-house-music-found')).queryByRole('button', { name: /^Add / })
    ).toBeNull();
  });

  it('says how many songs of a playlist did not fit', async () => {
    server.limit = 2;
    server.tracks = [DREAMS];
    server.playlist = { name: 'Long one', more: false };
    server.found = [
      { title: 'Jolene', artist: 'Dolly Parton', duration: 162 },
      { title: 'Closing Time', artist: 'Semisonic', duration: 267 },
    ];
    const host = openHost();
    lookUp(host, LINK);

    fireEvent.click(await panel(host).findByRole('button', { name: 'Add all 2 songs' }));

    expect(
      await panel(host).findByText(
        'One song added. The server gets them one after another, so a long playlist takes a while. One was left out: the list was full, or it is too long to be a song.'
      )
    ).toBeInTheDocument();
    // The one left out can still be added once there is room
    expect(
      within(host.getByTestId('show-house-music-found')).getByRole('button', {
        name: 'Add Closing Time by Semisonic',
      })
    ).toBeDisabled();
  });

  it('says that Spotify shows only the start of a long playlist, and keeps what it found short', async () => {
    server.playlist = { name: 'All Out 80s', more: true };
    server.found = Array.from({ length: 100 }, (_, n) => ({
      title: `Song ${n}`,
      artist: 'Band',
      duration: 200,
    }));
    const host = openHost();

    lookUp(host, LINK);

    const found = () => within(host.getByTestId('show-house-music-found')).getAllByRole('listitem');
    await waitFor(() => expect(found()).toHaveLength(8));
    expect(host.getByTestId('show-house-music-playlist')).toHaveTextContent(
      'Spotify shows only the first 100 songs of a playlist.'
    );

    fireEvent.click(panel(host).getByRole('button', { name: 'Show all 100 songs found' }));

    expect(found()).toHaveLength(100);
    expect(panel(host).getByRole('button', { name: 'Show fewer songs found' })).toBeInTheDocument();
  });

  it('shows why a playlist could not be read', async () => {
    server.refusal = {
      status: 404,
      detail: 'That playlist could not be read. Only a public playlist can be.',
    };
    const host = openHost();

    lookUp(host, LINK);

    expect(await panel(host).findByRole('alert')).toHaveTextContent(
      'That playlist could not be read. Only a public playlist can be.'
    );
    expect(host.queryByTestId('show-house-music-playlist')).toBeNull();
  });

  it('plays a song of the list now, to hear which recording it is', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    server.tracks = [DREAMS, JOLENE];
    const host = openHost();
    const state = () => host.getByTestId('show-house-music-state');
    await waitFor(() => expect(state()).toHaveTextContent('Playing Dreams by Fleetwood Mac.'));

    fireEvent.click(panel(host).getByRole('button', { name: 'Play Jolene by Dolly Parton' }));

    await waitFor(() => expect(state()).toHaveTextContent('Playing Jolene by Dolly Parton.'));

    // With the music off there is nothing to hear it on
    fireEvent.click(host.getByTestId('show-house-music-on'));
    await waitFor(() =>
      expect(
        panel(host).getByRole('button', { name: 'Play Jolene by Dolly Parton' })
      ).toBeDisabled()
    );
  });

  it('looks for another recording of a song that is the wrong version', async () => {
    server.tracks = [DREAMS, JOLENE];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(2));

    fireEvent.click(
      panel(host).getByRole('button', { name: 'Other version of Dreams by Fleetwood Mac' })
    );

    await waitFor(() => expect(rows(host)[0]).toContain('Getting it'));
    expect(asked('POST', '/api/show/music/aaa1/another?room=main')).toHaveLength(1);
    // A song that is being fetched has nothing to play or to turn down
    expect(
      panel(host).getByRole('button', { name: 'Remove Dreams by Fleetwood Mac' })
    ).toBeInTheDocument();
    expect(panel(host).queryByRole('button', { name: 'Play Dreams by Fleetwood Mac' })).toBeNull();
    expect(
      panel(host).queryByRole('button', { name: 'Other version of Dreams by Fleetwood Mac' })
    ).toBeNull();
  });
});
