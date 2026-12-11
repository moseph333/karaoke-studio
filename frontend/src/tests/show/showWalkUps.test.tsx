/**
 * Walk-up songs: the song a singer comes up to the microphone to. The host picks one for a
 * singer (`show/ShowWalkUps`), "Up next" calls the singer up with it (`show/ShowNowSinging`),
 * and the house music's player puts it on in place of the house music
 * (`hooks/useHouseMusic`).
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import {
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
  WALK_UP_FADE_IN_MS,
  houseWanted,
  parseHouseMusic,
  walkUpFor,
  type HouseTrack,
  type WalkUp,
} from '../../utils/houseMusic';
import { saveShowQueue, type ShowEntry } from '../../utils/showQueue';

const ready = { status: 'ready' as const, progress: 100, error: null };
const DREAMS: HouseTrack = {
  id: 'aaa1',
  title: 'Dreams',
  artist: 'Fleetwood Mac',
  duration: 257,
  url: '/api/show/music/audio/aaa1',
  ...ready,
};
const walkUp = (
  id: string,
  singer: string,
  title: string,
  artist: string,
  extra: Partial<WalkUp> = {}
): WalkUp => ({
  id,
  singer,
  title,
  artist,
  duration: 245,
  url: `/api/show/music/audio/${id}`,
  ...ready,
  ...extra,
});
const TIGER = walkUp('w1', 'Maria', 'Eye of the Tiger', 'Survivor');
const THUNDER = walkUp('w2', 'Sam', 'Thunderstruck', 'AC/DC');

const entry = (id: string, singer: string, title = 'Jolene'): ShowEntry => ({
  id,
  singer,
  source: { kind: 'youtube', videoId: `video${id}`.padEnd(11, 'x'), title, artist: 'Sing King' },
  status: 'waiting',
});
const MARIA = entry('e1', 'Maria');
const SAM = entry('e2', 'Sam', 'Landslide');

interface Server {
  tracks: HouseTrack[];
  walkups: WalkUp[];
  downloads: boolean;
  found: Array<{ title: string; artist: string; duration: number; year?: number }>;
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
  closing: null,
  walkups: server.walkups,
  limit: 200,
  downloads: server.downloads,
});

const asked = (method: string, path: string) =>
  server.calls.filter((call) => call.method === method && call.url.startsWith(path));

beforeEach(() => {
  server = { tracks: [], walkups: [], downloads: true, found: [], refusal: null, calls: [] };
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
        return json({
          sources: ['deezer'],
          playlist: null,
          results: server.found.map((found) => ({ ...found, album: '', listed: false })),
        });
      }
      if (url === '/api/show/music/walkups' && method === 'PUT') {
        const sent = JSON.parse(body) as {
          singer: string;
          title: string;
          artist: string;
          duration?: number;
        };
        const chosen = walkUp(`new${server.calls.length}`, sent.singer, sent.title, sent.artist, {
          duration: sent.duration ?? null,
          status: 'fetching',
          progress: 0,
          url: null,
        });
        const same = (w: WalkUp) => w.singer.toLowerCase() === sent.singer.toLowerCase();
        server.walkups = [...server.walkups.filter((w) => !same(w)), chosen];
        return json(listing());
      }
      const id = url.split('?')[0].split('/').pop();
      if (method === 'DELETE' && url.startsWith('/api/show/music/walkups/')) {
        server.walkups = server.walkups.filter((w) => w.id !== id);
      }
      if (method === 'POST' && url.includes('/another')) {
        const wanted = url.split('?')[0].split('/')[4];
        server.walkups = server.walkups.map((w) =>
          w.id === wanted ? { ...w, status: 'fetching', progress: 0, url: null } : w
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

describe('the rules of a walk-up song', () => {
  it('has the room: the house music waits while one plays', () => {
    const quiet = { on: true, onStage: false, waitingForSong: false };

    expect(houseWanted({ ...quiet, walkingUp: true })).toBe(false);
    expect(houseWanted({ ...quiet, walkingUp: false })).toBe(true);
  });

  it('is found by the singer’s name, capitals and spacing aside', () => {
    expect(walkUpFor([TIGER, THUNDER], '  maria ')).toBe(TIGER);
    expect(walkUpFor([TIGER, THUNDER], 'SAM')).toBe(THUNDER);
    expect(walkUpFor([TIGER, THUNDER], 'Dana')).toBeNull();
    expect(walkUpFor([TIGER], '')).toBeNull();
  });

  it('is read from the list with the singer it is for', () => {
    const music = parseHouseMusic({
      tracks: [],
      walkups: [
        TIGER,
        { ...THUNDER, singer: '' },
        { id: 'w3', singer: 'Dana', title: 'Jolene', status: 'fetching', progress: 30 },
        null,
      ],
    });

    expect(music?.walkUps.map((w) => [w.singer, w.title, w.status, w.url])).toEqual([
      ['Maria', 'Eye of the Tiger', 'ready', '/api/show/music/audio/w1'],
      ['Dana', 'Jolene', 'fetching', null],
    ]);
    expect(parseHouseMusic({ tracks: [] })?.walkUps).toEqual([]);
  });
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
    next: MARIA,
    ...props,
  });
  return (
    <>
      {house.audioProps && <audio data-testid="house-audio" {...house.audioProps} />}
      {house.walkAudioProps && <audio data-testid="walk-audio" {...house.walkAudioProps} />}
    </>
  );
};

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** The player opened on a room with house music playing and Maria next. */
async function openPlayer(props: Partial<UseHouseMusicOptions> = {}) {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
  });
  vi.spyOn(Math, 'random').mockReturnValue(0);
  server.tracks = [DREAMS];
  server.walkups = [TIGER, THUNDER];
  const view = render(<Player {...props} />);
  await pass(HOUSE_FADE_IN_MS);
  const walking = () => view.queryByTestId('walk-audio') as HTMLAudioElement | null;
  const set = async (next: Partial<UseHouseMusicOptions>) => {
    view.rerender(<Player {...props} {...next} />);
    await pass(0);
  };
  return { walking, set };
}

const call = async (who: ShowEntry = MARIA) => {
  act(() => house.callUp(who));
  await pass(0);
};

describe('calling a singer up', () => {
  it('plays their song from the top, and the house music makes way for it', async () => {
    const { walking } = await openPlayer();
    expect(house.sounding).toBe(true);
    expect(walking()).toBeNull();

    await call({ ...MARIA, singer: '  MARIA ' });

    expect(walking()).toHaveAttribute('src', TIGER.url);
    expect(house.walkUp).toEqual({ track: TIGER, entryId: 'e1' });
    expect(walking()!.currentTime).toBe(0);

    await pass(HOUSE_FADE_OUT_MS);

    // It is up at the host's volume, and the house music is gone
    expect(walking()!.volume).toBeCloseTo(HOUSE_DEFAULT_VOLUME);
    expect(house.sounding).toBe(false);
  });

  it('comes up fast', async () => {
    const { walking } = await openPlayer();

    await call();
    await pass(WALK_UP_FADE_IN_MS / 2);

    expect(walking()!.volume).toBeGreaterThan(0);
    expect(walking()!.volume).toBeLessThan(HOUSE_DEFAULT_VOLUME);
  });

  it('goes down under the count-in when their song is started, and is gone', async () => {
    const { walking, set } = await openPlayer();
    await call();
    await pass(WALK_UP_FADE_IN_MS);

    await set({ onStage: true, countingIn: true, next: SAM });
    await pass(HOUSE_COUNT_FADE_MS / 2);

    expect(walking()!.volume).toBeGreaterThan(0);
    expect(walking()!.volume).toBeLessThan(HOUSE_DEFAULT_VOLUME);

    await pass(HOUSE_COUNT_FADE_MS / 2);

    expect(walking()).toBeNull();
    expect(house.walkUp).toBeNull();
    expect(house.sounding).toBe(false);
  });

  it('leaves the applause its moment after the song of a singer who was called up', async () => {
    const { set } = await openPlayer();
    await call();
    await pass(WALK_UP_FADE_IN_MS);
    await set({ onStage: true, countingIn: true, next: SAM });
    await pass(HOUSE_COUNT_FADE_MS);
    await set({ onStage: true, countingIn: false, next: SAM });

    // The song is over
    await set({ onStage: false, next: SAM });
    await pass(HOUSE_APPLAUSE_MS - 100);

    expect(house.sounding).toBe(false);

    await pass(100);

    expect(house.sounding).toBe(true);
  });

  it('goes down fast when the song starts with no count', async () => {
    const { walking, set } = await openPlayer();
    await call();

    await set({ onStage: true });
    await pass(HOUSE_FADE_OUT_MS);

    expect(walking()).toBeNull();
  });

  it('is taken down when the host stops it, and the house music comes back', async () => {
    const { walking } = await openPlayer();
    await call();
    await pass(HOUSE_FADE_OUT_MS);
    expect(house.sounding).toBe(false);

    act(() => house.stopWalkUp());
    await pass(HOUSE_FADE_OUT_MS);

    expect(walking()).toBeNull();

    await pass(HOUSE_FADE_IN_MS);

    expect(house.sounding).toBe(true);
  });

  it('is taken down when the singer it was called for is no longer next', async () => {
    const { walking, set } = await openPlayer();
    await call();

    await set({ next: SAM });
    await pass(HOUSE_FADE_OUT_MS);

    expect(walking()).toBeNull();
    expect(house.walkUp).toBeNull();
  });

  it('gives the room back to the house music when it is over and no song has started', async () => {
    const { walking } = await openPlayer();
    await call();
    await pass(HOUSE_FADE_OUT_MS);

    fireEvent.ended(walking()!);
    await pass(HOUSE_FADE_IN_MS);

    expect(house.walkUp).toBeNull();
    expect(house.sounding).toBe(true);
  });

  it('starts nothing while somebody is on stage', async () => {
    const { walking } = await openPlayer({ onStage: true });

    await call();

    expect(house.canWalkUp).toBe(false);
    expect(walking()).toBeNull();
  });

  it('starts nothing for a singer with no song, or one whose song is still being fetched', async () => {
    const { walking } = await openPlayer();
    server.walkups = [{ ...TIGER, status: 'fetching', url: null }];

    await call(entry('e9', 'Dana'));
    expect(walking()).toBeNull();

    // The list is read again: Maria's song is not there to play yet
    await act(async () => {
      await house.fetchAgain('w1');
    });
    await call();

    expect(walking()).toBeNull();
  });

  it('plays without the house music being switched on', async () => {
    const { walking } = await openPlayer();
    act(() => house.setOn(false));
    await pass(HOUSE_FADE_OUT_MS);

    await call();

    expect(walking()).toHaveAttribute('src', TIGER.url);
  });

  it('lets the host hear a walk-up song with nobody called', async () => {
    const { walking, set } = await openPlayer();

    act(() => house.hearWalkUp('w2'));
    await pass(0);

    expect(walking()).toHaveAttribute('src', THUNDER.url);
    expect(house.walkUp).toEqual({ track: THUNDER, entryId: null });

    // It was called for nobody, so who is next does not take it down
    await set({ next: SAM });
    await pass(HOUSE_FADE_OUT_MS);

    expect(walking()).not.toBeNull();
  });

  it('is taken down when its song is taken away', async () => {
    const { walking } = await openPlayer();
    await call();

    await act(async () => {
      await house.removeWalkUp('w1');
    });
    await pass(0);

    expect(asked('DELETE', '/api/show/music/walkups/w1?room=main')).toHaveLength(1);
    expect(walking()).toBeNull();
    expect(house.walkUp).toBeNull();
  });
});

// --- The host screen ----------------------------------------------------------------------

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

const panel = (host: Screen) => within(host.getByTestId('show-walk-ups'));
const rows = (host: Screen) =>
  within(host.getByTestId('show-walk-ups-list'))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

describe('Walk-up songs on the host screen', () => {
  it('picks a song for a singer by name', async () => {
    saveShowQueue([MARIA, SAM]);
    server.found = [
      { title: 'Eye of the Tiger', artist: 'Survivor', duration: 245, year: 1982 },
      { title: 'Eye of the Tiger', artist: 'Some Cover Band', duration: 240 },
    ];
    const host = openHost();
    const section = panel(host);

    fireEvent.change(section.getByLabelText('Song to walk up to'), {
      target: { value: ' eye of the tiger ' },
    });
    fireEvent.click(section.getByRole('button', { name: 'Look up a walk-up song' }));

    // Nobody is named yet: the songs are listed, and none can be picked
    const found = within(await host.findByTestId('show-walk-ups-found'));
    expect(section.getByText('Name the singer, then pick the song.')).toBeInTheDocument();
    expect(
      found.getByRole('button', { name: 'Pick Eye of the Tiger by Survivor to walk up to' })
    ).toBeDisabled();

    fireEvent.change(section.getByLabelText('Who walks up'), {
      target: { value: 'Maria' },
    });
    fireEvent.click(
      found.getByRole('button', { name: 'Pick Eye of the Tiger by Survivor for Maria' })
    );

    await waitFor(() => expect(rows(host)).toHaveLength(1));
    expect(rows(host)[0]).toContain('Maria Eye of the Tiger · Survivor · 4:05');
    expect(rows(host)[0]).toContain('Getting it');
    expect(JSON.parse(asked('PUT', '/api/show/music/walkups')[0].body)).toEqual({
      room: 'main',
      singer: 'Maria',
      title: 'Eye of the Tiger',
      artist: 'Survivor',
      duration: 245,
    });
    expect(
      section.getByText('Maria walks up to Eye of the Tiger by Survivor. The server is getting it.')
    ).toBeInTheDocument();
    // The form is ready for the next singer
    expect(section.getByLabelText('Who walks up')).toHaveValue('');
    expect(host.queryByTestId('show-walk-ups-found')).toBeNull();
  });

  it('offers tonight’s singers by name, each once', async () => {
    saveShowQueue([MARIA, SAM, entry('e3', 'maria', 'Dreams')]);
    const host = openHost();

    const names = [...host.getByTestId('show-walk-ups').querySelectorAll('datalist option')].map(
      (option) => option.getAttribute('value')
    );

    expect(names).toEqual(['Maria', 'Sam']);
  });

  it('says which song a singer has, which the new one replaces', async () => {
    server.walkups = [TIGER];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(1));

    fireEvent.change(panel(host).getByLabelText('Who walks up'), {
      target: { value: 'maria' },
    });

    expect(
      panel(host).getByText(
        'Maria walks up to Eye of the Tiger by Survivor now. Another song takes its place.'
      )
    ).toBeInTheDocument();
  });

  it('calls the next singer up with their song, and stops it when asked', async () => {
    saveShowQueue([MARIA, SAM]);
    server.walkups = [TIGER];
    const host = openHost();

    const callUp = await host.findByRole('button', { name: 'Call up Maria' });
    expect(host.getByTestId('show-walk-up')).toHaveTextContent(
      'Walks up to Eye of the Tiger by Survivor.'
    );
    expect(host.queryByTestId('show-walk-up-audio')).toBeNull();

    fireEvent.click(callUp);

    await waitFor(() =>
      expect(host.getByTestId('show-walk-up-audio')).toHaveAttribute('src', TIGER.url)
    );
    expect(host.getByTestId('show-walk-up')).toHaveTextContent(
      'Maria is walking up to Eye of the Tiger by Survivor. It plays until you start the song.'
    );
    expect(host.queryByRole('button', { name: 'Call up Maria' })).toBeNull();
    expect(host.getByRole('button', { name: 'Start the song' })).toBeInTheDocument();

    fireEvent.click(host.getByRole('button', { name: 'Stop the walk-up' }));

    await waitFor(() => expect(host.queryByTestId('show-walk-up-audio')).toBeNull());
    expect(host.getByRole('button', { name: 'Call up Maria' })).toBeInTheDocument();
  });

  it('offers no call for a singer without a song, and says when a song is not here yet', async () => {
    saveShowQueue([SAM, MARIA]);
    server.walkups = [TIGER, { ...THUNDER, status: 'fetching', progress: 20, url: null }];
    const host = openHost();

    await waitFor(() =>
      expect(host.getByTestId('show-walk-up')).toHaveTextContent(
        'Walks up to Thunderstruck by AC/DC, once it is here. The server is getting it.'
      )
    );
    expect(host.queryByRole('button', { name: /^Call up/ })).toBeNull();
    expect(host.getByRole('button', { name: 'Start the song' })).toBeInTheDocument();
  });

  it('says on a waiting singer’s row what they walk up to', async () => {
    saveShowQueue([MARIA, SAM]);
    server.walkups = [TIGER];
    const host = openHost();

    await waitFor(() => expect(host.getAllByTestId('queue-walk-up')).toHaveLength(1));
    const [maria, sam] = host.getAllByTestId('show-queue-row');

    expect(within(maria).getByTestId('queue-walk-up')).toHaveTextContent(
      'Walks up to Eye of the Tiger'
    );
    expect(within(sam).queryByTestId('queue-walk-up')).toBeNull();
  });

  it('plays a walk-up song for the host to hear, and stops it', async () => {
    server.walkups = [TIGER];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(1));

    fireEvent.click(panel(host).getByRole('button', { name: 'Play Maria’s walk-up song' }));

    await waitFor(() =>
      expect(host.getByTestId('show-walk-up-audio')).toHaveAttribute('src', TIGER.url)
    );

    fireEvent.click(panel(host).getByRole('button', { name: 'Stop Maria’s walk-up song' }));

    await waitFor(() => expect(host.queryByTestId('show-walk-up-audio')).toBeNull());
  });

  it('looks for another recording of a walk-up song, and takes one away', async () => {
    server.walkups = [TIGER, THUNDER];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(2));

    fireEvent.click(
      panel(host).getByRole('button', { name: 'Other version of Maria’s walk-up song' })
    );

    await waitFor(() => expect(rows(host)[0]).toContain('Getting it'));
    expect(asked('POST', '/api/show/music/w1/another?room=main')).toHaveLength(1);

    fireEvent.click(panel(host).getByRole('button', { name: 'Remove Sam’s walk-up song' }));

    // Gone from the list at once; the server is told when the notice with Undo has left
    expect(rows(host)).toHaveLength(1);
    expect(screen.getByText('Sam’s walk-up song was removed')).toBeInTheDocument();
    expect(asked('DELETE', '/api/show/music/walkups/w2?room=main')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));

    await waitFor(() =>
      expect(asked('DELETE', '/api/show/music/walkups/w2?room=main')).toHaveLength(1)
    );
    expect(rows(host)).toHaveLength(1);
  });

  it('gives a singer their walk-up song back with Undo', async () => {
    server.walkups = [TIGER, THUNDER];
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(2));

    fireEvent.click(panel(host).getByRole('button', { name: 'Remove Sam’s walk-up song' }));
    expect(rows(host)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(rows(host)).toHaveLength(2);
    expect(asked('DELETE', '/api/show/music/walkups/w2?room=main')).toHaveLength(0);
  });

  it('shows why the server refused a walk-up song', async () => {
    server.found = [{ title: 'Eye of the Tiger', artist: 'Survivor', duration: 245 }];
    const host = openHost();
    const section = panel(host);
    fireEvent.change(section.getByLabelText('Who walks up'), {
      target: { value: 'Maria' },
    });
    fireEvent.change(section.getByLabelText('Song to walk up to'), { target: { value: 'tiger' } });
    fireEvent.click(section.getByRole('button', { name: 'Look up a walk-up song' }));
    const pick = await section.findByRole('button', {
      name: 'Pick Eye of the Tiger by Survivor for Maria',
    });
    server.refusal = { status: 507, detail: 'The server is out of disk space.' };

    fireEvent.click(pick);

    expect(await section.findByRole('alert')).toHaveTextContent('The server is out of disk space.');
  });

  it('has no walk-up songs on a server that keeps no copies', async () => {
    saveShowQueue([MARIA]);
    server.walkups = [TIGER];
    server.downloads = false;
    const host = openHost();

    await waitFor(() =>
      expect(
        panel(host).getByText('This server keeps no copies of songs, so it has no walk-up songs.')
      ).toBeInTheDocument()
    );
    expect(panel(host).queryByLabelText('Song to walk up to')).toBeNull();
    expect(host.queryByRole('button', { name: /^Call up/ })).toBeNull();
  });

  it('keeps a long list short until the rest is asked for', async () => {
    server.walkups = Array.from({ length: 10 }, (_, n) =>
      walkUp(`w${n}`, `Singer ${n}`, `Song ${n}`, 'Band')
    );
    const host = openHost();
    await waitFor(() => expect(rows(host)).toHaveLength(8));

    fireEvent.click(panel(host).getByRole('button', { name: 'Show all 10 walk-up songs' }));

    expect(rows(host)).toHaveLength(10);
  });
});
