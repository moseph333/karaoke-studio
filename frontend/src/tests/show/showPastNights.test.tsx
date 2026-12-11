/**
 * A show's history on the host screen: the room's past nights (who sang what, night by
 * night, read from the server that wrote each song down as it ended) and, in Add a singer,
 * the songs a regular sang before, added again with one press.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { ShowPastNights } from '../../components/show/ShowPastNights';
import { ShowScreen } from '../../components/show/ShowScreen';
import { SUNG_BEFORE_DELAY_MS } from '../../components/show/ShowSungBefore';
import { ToastProvider } from '../../hooks/useToast';
import {
  nightCounts,
  nightDay,
  parseShowHistory,
  shortDay,
  songTime,
  sungNote,
  type PastNight,
  type PastNightSong,
} from '../../utils/showHistory';

const FRIDAY = 1_764_360_000;
const DAY = 24 * 3600;

const night = (
  id: string,
  at: number,
  songs: number,
  singers: number,
  title = 'Karaoke night'
) => ({
  id,
  title,
  started_at: at,
  ended_at: at + 3 * 3600,
  songs,
  singers,
});

const QUEEN = {
  kind: 'youtube',
  videoId: 'WHayJZ3eMcE',
  title: 'ABBA - Dancing Queen (Karaoke Version)',
  artist: 'Sing King',
  duration: 231,
  thumbnail: 'https://i.ytimg.com/vi/WHayJZ3eMcE/mqdefault.jpg',
};
const WAGON = {
  kind: 'youtube',
  videoId: '0ZYQLq6F7K4',
  title: 'Darius Rucker - Wagon Wheel (Karaoke Version)',
  artist: 'KaraFun',
};
const NEON = { kind: 'library', projectId: 'song1', title: 'Neon Skyline', artist: 'The Static' };

interface Server {
  nights: ReturnType<typeof night>[];
  singers: { name: string; songs: number; last_at: number }[];
  /** A night's songs, by its id. */
  songs: Record<string, Array<Record<string, unknown>>>;
  /** What a singer has sung, by their name in lower case. */
  sung: Record<string, Array<Record<string, unknown>>>;
  blocked: Array<Record<string, unknown>>;
  /** What removing a night answers when it is refused. */
  refusal: { status: number; detail: string } | null;
  calls: { method: string; url: string }[];
}

let server: Server;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  server = { nights: [], singers: [], songs: {}, sung: {}, blocked: [], refusal: null, calls: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      server.calls.push({ method, url });
      if (url === '/api/show/requests') return json({ requests: [] });
      if (url.startsWith('/api/show/blocklist')) return json({ blocked: server.blocked });
      if (url.startsWith('/api/show/history/singer?')) {
        const name = new URL(url, 'http://studio').searchParams.get('name') ?? '';
        const songs = server.sung[name.toLowerCase()] ?? [];
        return json({ singer: songs.length > 0 ? name : '', songs });
      }
      if (url.startsWith('/api/show/history/nights/')) {
        const id = url.split('/').pop()?.split('?')[0] ?? '';
        const found = server.nights.find((one) => one.id === id);
        if (!found) return json({ detail: 'That night is not in the history.' }, 404);
        if (method === 'DELETE') {
          if (server.refusal) return json({ detail: server.refusal.detail }, server.refusal.status);
          server.nights = server.nights.filter((one) => one.id !== id);
          return json({ nights: server.nights, singers: server.singers });
        }
        return json({ night: { ...found, songs: server.songs[id] ?? [] } });
      }
      if (url.startsWith('/api/show/history')) {
        return json({ nights: server.nights, singers: server.singers });
      }
      return json({ detail: 'Not found' }, 404);
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function openHost(props: React.ComponentProps<typeof ShowScreen> = {}) {
  const view = render(
    <ToastProvider>
      <ShowScreen {...props} />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return within(view.container);
}

type Screen = ReturnType<typeof openHost>;

const asked = (start: string, method = 'GET') =>
  server.calls.filter((call) => call.method === method && call.url.startsWith(start));
const nightRows = (host: Screen) =>
  Array.from(host.getByTestId('show-past-nights-list').querySelectorAll('li[data-night]'));
const nightButton = (host: Screen, at: number) =>
  within(host.getByTestId('show-past-nights')).getByRole('button', {
    name: new RegExp(`^${nightDay(at)} `),
  });

describe('the host screen lists the nights the room has sung', () => {
  it('lists them, the latest first, with the day and how many sang', async () => {
    server.nights = [night('bbb', FRIDAY + 7 * DAY, 42, 17), night('aaa', FRIDAY, 1, 1)];

    const host = openHost();

    await waitFor(() => expect(nightRows(host)).toHaveLength(2));
    expect(nightRows(host).map((row) => row.querySelector('button')?.textContent)).toEqual([
      `${nightDay(FRIDAY + 7 * DAY)} 42 songs, 17 singers`,
      `${nightDay(FRIDAY)} 1 song, 1 singer`,
    ]);
    expect(asked('/api/show/history').map((call) => call.url)).toEqual([
      '/api/show/history?room=main',
    ]);
    expect(within(host.getByTestId('show-past-nights')).getByRole('heading')).toHaveTextContent(
      'Past nights 2'
    );
  });

  it('shows nothing of it in a room nobody has sung in', async () => {
    const host = openHost();
    await waitFor(() => expect(asked('/api/show/history')).toHaveLength(1));

    expect(host.queryByTestId('show-past-nights')).toBeNull();
    expect(host.queryByTestId('show-singer-names')).toBeNull();
  });

  it('works without a history: a server from before it answers nothing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ detail: 'Not found' }, 404))
    );

    const host = openHost();

    expect(await host.findByRole('heading', { name: 'Add a singer' })).toBeInTheDocument();
    expect(host.queryByTestId('show-past-nights')).toBeNull();
  });

  it('opens a night on who sang what, in the order they sang', async () => {
    server.nights = [night('aaa', FRIDAY, 2, 2, 'Friday at Sluggos')];
    server.songs.aaa = [
      { singer: 'Dana', title: 'Dancing Queen', artist: 'Sing King', kind: 'youtube', at: FRIDAY },
      { singer: 'Sam', title: 'Neon Skyline', artist: '', kind: 'library', at: FRIDAY + 300 },
    ];
    const host = openHost();
    const button = await waitFor(() => nightButton(host, FRIDAY));
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);

    const songs = await host.findByTestId('show-past-night-songs');
    expect(
      within(songs)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual([
      `${songTime(FRIDAY)}Dana Dancing Queen`,
      `${songTime(FRIDAY + 300)}Sam Neon Skyline`,
    ]);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    // The night's own name is said when the host gave it one
    expect(host.getByText('Friday at Sluggos')).toBeInTheDocument();
    expect(asked('/api/show/history/nights/').map((call) => call.url)).toEqual([
      '/api/show/history/nights/aaa?room=main',
    ]);

    fireEvent.click(button);
    expect(host.queryByTestId('show-past-night-songs')).toBeNull();
  });

  it('says so when a night’s songs cannot be read', async () => {
    server.nights = [night('aaa', FRIDAY, 2, 2)];
    const host = openHost();
    const button = await waitFor(() => nightButton(host, FRIDAY));
    server.nights = [];

    fireEvent.click(button);

    expect(
      await within(host.getByTestId('show-past-nights')).findByRole('alert')
    ).toHaveTextContent('could not be read');
  });

  it('shows a long night’s first songs, and the rest when asked', async () => {
    const songs = Array.from({ length: 14 }, (_, i) => ({
      singer: `Singer ${i + 1}`,
      title: 'Song',
      artist: '',
      kind: 'youtube',
      at: FRIDAY + i * 240,
    }));
    server.nights = [night('aaa', FRIDAY, 14, 14)];
    server.songs.aaa = songs;
    const host = openHost();
    fireEvent.click(await waitFor(() => nightButton(host, FRIDAY)));

    const list = await host.findByTestId('show-past-night-songs');
    expect(within(list).getAllByRole('listitem')).toHaveLength(12);

    fireEvent.click(host.getByRole('button', { name: 'Show all 14 songs' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(14);
  });

  it('shows a long history’s latest nights, and the rest when asked', async () => {
    server.nights = Array.from({ length: 7 }, (_, i) => night(`a${i}`, FRIDAY - i * 7 * DAY, 3, 2));
    const host = openHost();

    await waitFor(() => expect(nightRows(host)).toHaveLength(5));
    fireEvent.click(host.getByRole('button', { name: 'Show all 7 nights' }));

    expect(nightRows(host)).toHaveLength(7);
  });
});

describe('a night that is still going grows', () => {
  const tonight: PastNight = {
    id: 'aaa',
    title: 'Karaoke night',
    startedAt: FRIDAY,
    endedAt: FRIDAY,
    songs: 1,
    singers: 1,
  };
  const song = (singer: string, at: number): PastNightSong => ({
    singer,
    title: 'Song',
    artist: '',
    kind: 'youtube',
    at,
  });

  it('reads the open night again once it has another song', async () => {
    const readNight = vi
      .fn<(id: string) => Promise<PastNightSong[] | null>>()
      .mockResolvedValueOnce([song('Dana', FRIDAY)])
      .mockResolvedValueOnce([song('Dana', FRIDAY), song('Sam', FRIDAY + 240)]);
    const view = render(<ShowPastNights nights={[tonight]} readNight={readNight} />);
    fireEvent.click(view.getByRole('button', { expanded: false }));
    await waitFor(() => expect(view.getAllByRole('listitem')).toHaveLength(2));

    // The same night, read again with the history: nothing is asked for
    view.rerender(<ShowPastNights nights={[{ ...tonight }]} readNight={readNight} />);
    expect(readNight).toHaveBeenCalledTimes(1);

    view.rerender(
      <ShowPastNights nights={[{ ...tonight, songs: 2, singers: 2 }]} readNight={readNight} />
    );

    await waitFor(() =>
      expect(
        within(view.getByTestId('show-past-night-songs')).getAllByRole('listitem')
      ).toHaveLength(2)
    );
    expect(readNight).toHaveBeenCalledTimes(2);
  });

  it('reads the history again a moment after a song ends', async () => {
    window.localStorage.setItem(
      'karaoke_show_queue_v1',
      JSON.stringify([{ id: 'a', singer: 'Dana', source: QUEEN, status: 'waiting' }])
    );
    const host = openHost();
    await waitFor(() => expect(asked('/api/show/history')).toHaveLength(1));
    vi.useFakeTimers();

    // Dana goes on and her song is ended: the save that follows writes it down
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
    expect(asked('/api/show/history')).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });

    expect(asked('/api/show/history')).toHaveLength(2);
  });
});

describe('the studio takes a night out of the history', () => {
  it('asks once more, removes the night and lists what is left', async () => {
    server.nights = [night('bbb', FRIDAY + 7 * DAY, 4, 3), night('aaa', FRIDAY, 2, 2)];
    const host = openHost();
    fireEvent.click(await waitFor(() => nightButton(host, FRIDAY)));

    fireEvent.click(
      await host.findByRole('button', { name: `Remove this night: ${nightDay(FRIDAY)}` })
    );
    const confirm = host.getByRole('alertdialog');
    expect(confirm).toHaveTextContent(`Remove ${nightDay(FRIDAY)} and its 2 songs`);
    expect(asked('/api/show/history/nights/', 'DELETE')).toHaveLength(0);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(nightRows(host)).toHaveLength(1));
    expect(asked('/api/show/history/nights/', 'DELETE').map((call) => call.url)).toEqual([
      '/api/show/history/nights/aaa?room=main',
    ]);
    expect(nightRows(host)[0]).toHaveAttribute('data-night', 'bbb');
  });

  it('keeps the night when the host thinks again', async () => {
    server.nights = [night('aaa', FRIDAY, 2, 2)];
    const host = openHost();
    fireEvent.click(await waitFor(() => nightButton(host, FRIDAY)));

    fireEvent.click(await host.findByRole('button', { name: /^Remove this night/ }));
    fireEvent.click(within(host.getByRole('alertdialog')).getByRole('button', { name: 'Keep' }));

    expect(nightRows(host)).toHaveLength(1);
    expect(asked('/api/show/history/nights/', 'DELETE')).toHaveLength(0);
  });

  it('says why a night was not removed', async () => {
    server.nights = [night('aaa', FRIDAY, 2, 2)];
    server.refusal = { status: 507, detail: 'The disk is full.' };
    const host = openHost();
    fireEvent.click(await waitFor(() => nightButton(host, FRIDAY)));

    fireEvent.click(await host.findByRole('button', { name: /^Remove this night/ }));
    fireEvent.click(within(host.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));

    expect(
      await within(host.getByTestId('show-past-nights')).findByRole('alert')
    ).toHaveTextContent('The disk is full.');
    expect(nightRows(host)).toHaveLength(1);
  });

  it('offers no removal to a venue’s show sign-in', async () => {
    server.nights = [night('aaa', FRIDAY, 2, 2)];
    const host = openHost({ canLeave: false });
    fireEvent.click(await waitFor(() => nightButton(host, FRIDAY)));
    await host.findByTestId('show-past-night-songs');

    expect(host.queryByRole('button', { name: /^Remove this night/ })).toBeNull();
  });
});

describe('Add a singer knows the regulars', () => {
  const typeSinger = (host: Screen, name: string) =>
    fireEvent.change(host.getByLabelText('Singer'), { target: { value: name } });

  beforeEach(() => {
    server.nights = [night('aaa', FRIDAY, 3, 2)];
    server.singers = [
      { name: 'Dana', songs: 3, last_at: FRIDAY + 600 },
      { name: 'Sam', songs: 1, last_at: FRIDAY },
    ];
    server.sung.dana = [
      { source: QUEEN, times: 2, last_at: FRIDAY + 600 },
      { source: WAGON, times: 1, last_at: FRIDAY },
    ];
  });

  it('offers the names of the people who have sung here', async () => {
    const host = openHost();

    const names = await host.findByTestId('show-singer-names');

    expect(Array.from(names.querySelectorAll('option')).map((o) => o.value)).toEqual([
      'Dana',
      'Sam',
    ]);
    expect(host.getByLabelText('Singer')).toHaveAttribute('list', names.id);
  });

  it('lists what the singer sang before, once the name is one it knows', async () => {
    const host = openHost();
    await host.findByTestId('show-singer-names');

    typeSinger(host, ' dana ');

    const before = within(await host.findByTestId('show-sung-before'));
    expect(before.getByText('Dana has sung here before')).toBeInTheDocument();
    expect(
      before.getAllByRole('listitem').map((item) => item.querySelector('p')?.textContent)
    ).toEqual([QUEEN.title, WAGON.title]);
    expect(before.getByText(sungNote({ times: 2, lastAt: FRIDAY + 600 }))).toBeInTheDocument();
    expect(asked('/api/show/history/singer').map((call) => call.url)).toEqual([
      '/api/show/history/singer?name=Dana&room=main',
    ]);
  });

  it('asks nothing of the server for a name nobody has sung under', async () => {
    const host = openHost();
    await host.findByTestId('show-singer-names');

    typeSinger(host, 'Dan');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, SUNG_BEFORE_DELAY_MS + 50));
    });

    expect(asked('/api/show/history/singer')).toHaveLength(0);
    expect(host.queryByTestId('show-sung-before')).toBeNull();
  });

  it('adds a song again with one press, under the name typed', async () => {
    const host = openHost();
    await host.findByTestId('show-singer-names');
    typeSinger(host, 'Dana');

    fireEvent.click(await host.findByRole('button', { name: `Add again: ${WAGON.title}` }));

    const row = within(host.getByTestId('show-queue')).getByTestId('show-queue-row');
    expect(row).toHaveTextContent('Dana');
    expect(row).toHaveTextContent(WAGON.title);
    // The field is ready for the next singer, and their songs are gone with the name
    expect(host.getByLabelText('Singer')).toHaveValue('');
    expect(host.queryByTestId('show-sung-before')).toBeNull();
    // The queue holds the very video that was sung
    const stored = JSON.parse(window.localStorage.getItem('karaoke_show_queue_v1') ?? '[]');
    expect(stored[0]).toMatchObject({
      singer: 'Dana',
      status: 'waiting',
      source: { kind: 'youtube', videoId: WAGON.videoId, artist: 'KaraFun' },
    });
  });

  it('says what stands against a song, and offers no song that has left the library', async () => {
    server.sung.dana = [
      { source: NEON, times: 1, last_at: FRIDAY + 900, gone: true },
      { source: QUEEN, times: 2, last_at: FRIDAY + 600, mark: 'dislike' },
      { source: WAGON, times: 1, last_at: FRIDAY },
    ];
    server.blocked = [{ id: 'b1', kind: 'song', words: 'Wagon Wheel', added_at: FRIDAY }];
    const host = openHost();
    await host.findByTestId('show-singer-names');

    typeSinger(host, 'Dana');

    const before = await host.findByTestId('show-sung-before');
    const [gone, disliked, refused] = within(before).getAllByRole('listitem');
    expect(gone).toHaveTextContent('No longer in the library');
    expect(within(gone).queryByRole('button')).toBeNull();
    expect(disliked).toHaveTextContent('This video was disliked here since');
    expect(within(disliked).getByRole('button', { name: /^Add again/ })).toBeInTheDocument();
    await waitFor(() => expect(refused).toHaveTextContent('Do not play: Wagon Wheel'));
    expect(within(refused).getByRole('button', { name: /^Add again/ })).toBeInTheDocument();
  });

  it('shows a regular’s latest songs, and the rest when asked', async () => {
    server.sung.dana = Array.from({ length: 6 }, (_, i) => ({
      source: { ...WAGON, videoId: `video${i}`, title: `Song ${i + 1}` },
      times: 1,
      last_at: FRIDAY - i * DAY,
    }));
    const host = openHost();
    await host.findByTestId('show-singer-names');
    typeSinger(host, 'Dana');

    const before = within(await host.findByTestId('show-sung-before'));
    expect(before.getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(before.getByRole('button', { name: 'Show all 6 of their songs' }));

    expect(before.getAllByRole('listitem')).toHaveLength(6);
  });
});

describe('the history in words', () => {
  const NOW = FRIDAY * 1000;

  it('names the day, with the year only when it is another one', () => {
    const lastYear = FRIDAY - 400 * DAY;
    const year = String(new Date(lastYear * 1000).getFullYear());

    expect(nightDay(FRIDAY, NOW)).not.toContain(String(new Date(NOW).getFullYear()));
    expect(nightDay(lastYear, NOW)).toContain(year);
    expect(shortDay(lastYear, NOW)).toContain(year);
  });

  it('counts songs and singers', () => {
    expect(nightCounts({ songs: 1, singers: 1 })).toBe('1 song, 1 singer');
    expect(nightCounts({ songs: 42, singers: 17 })).toBe('42 songs, 17 singers');
  });

  it('says how often a song was sung and when last', () => {
    const when = shortDay(FRIDAY, NOW);

    expect(sungNote({ times: 1, lastAt: FRIDAY }, NOW)).toBe(`Sung on ${when}`);
    expect(sungNote({ times: 2, lastAt: FRIDAY }, NOW)).toBe(`Sung twice, last on ${when}`);
    expect(sungNote({ times: 5, lastAt: FRIDAY }, NOW)).toBe(`Sung 5 times, last on ${when}`);
    expect(sungNote({ times: 3, lastAt: 0 }, NOW)).toBe('Sung 3 times');
  });

  it('reads only what is a history from an answer', () => {
    expect(parseShowHistory({ requests: [] })).toBeNull();
    expect(parseShowHistory(null)).toBeNull();
    expect(
      parseShowHistory({
        nights: [night('aaa', FRIDAY, 2, 1), { id: 'no-day' }, 'nonsense', null],
        singers: [{ name: ' Dana ', songs: 2, last_at: FRIDAY }, { name: '' }, 7],
      })
    ).toEqual({
      nights: [
        {
          id: 'aaa',
          title: 'Karaoke night',
          startedAt: FRIDAY,
          endedAt: FRIDAY + 3 * 3600,
          songs: 2,
          singers: 1,
        },
      ],
      singers: [{ name: 'Dana', songs: 2, lastAt: FRIDAY }],
      // A server from before the most sung were counted names none
      mostSung: [],
    });
  });
});
