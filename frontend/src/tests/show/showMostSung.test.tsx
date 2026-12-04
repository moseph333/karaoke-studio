/**
 * The room's most sung, on the host screen: the songs sung twice or more, the most sung
 * first, with how often and by how many singers, read with the rest of the history.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import { ShowMostSung } from '../../components/show/ShowMostSung';
import { ShowScreen } from '../../components/show/ShowScreen';
import { ToastProvider } from '../../hooks/useToast';
import { mostSungNote, parseShowHistory, type MostSung } from '../../utils/showHistory';

const FRIDAY = 1_764_360_000;

const song = (title: string, times: number, singers: number, extra: Partial<MostSung> = {}) => ({
  title,
  artist: '',
  kind: 'youtube' as const,
  times,
  singers,
  lastAt: FRIDAY,
  ...extra,
});

/** As the server writes one. */
const told = (title: string, times: number, singers: number, extra = {}) => ({
  title,
  artist: '',
  kind: 'youtube',
  times,
  singers,
  last_at: FRIDAY,
  ...extra,
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let mostSung: unknown[];

beforeEach(() => {
  mostSung = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/show/requests') return json({ requests: [] });
      if (url.startsWith('/api/show/blocklist')) return json({ blocked: [] });
      if (url.startsWith('/api/show/history')) {
        return json({ nights: [], singers: [], most_sung: mostSung });
      }
      return json({ detail: 'Not found' }, 404);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return within(view.container);
}

const rows = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('the host screen lists what the room sings most', () => {
  it('lists the songs with how often and by how many, the most sung first', async () => {
    mostSung = [
      told('Dancing Queen - ABBA | Karaoke Version | KaraFun', 9, 6),
      told('Neon Skyline', 2, 1, { kind: 'library', artist: 'The Midnight Static' }),
    ];

    const host = openHost();

    const list = await host.findByTestId('show-most-sung-list');
    expect(rows(list)).toEqual([
      '1Dancing Queen - ABBA | Karaoke Version | KaraFunSung 9 times by 6 singers',
      '2Neon Skyline · The Midnight StaticSung twice by one singer',
    ]);
    expect(host.getByRole('heading', { name: 'Most sung' })).toBeInTheDocument();
  });

  it('shows nothing of it until a song has been sung twice', async () => {
    const host = openHost();
    expect(await host.findByRole('heading', { name: 'Add a singer' })).toBeInTheDocument();
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/api/show/history?room=main', expect.anything())
    );

    expect(host.queryByTestId('show-most-sung')).toBeNull();
  });

  it('shows a long list’s first five, and the rest when asked', () => {
    const songs = Array.from({ length: 8 }, (_, n) => song(`Song ${n + 1}`, 9 - n, 2));
    const view = render(<ShowMostSung songs={songs} />);
    const list = view.getByTestId('show-most-sung-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);

    const more = view.getByRole('button', { name: 'Show all 8 of the most sung' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);

    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    fireEvent.click(view.getByRole('button', { name: 'Show fewer of the most sung' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
  });

  it('offers no way to show more of a short list', () => {
    const view = render(<ShowMostSung songs={[song('Jolene', 3, 2)]} />);

    expect(view.queryByRole('button')).toBeNull();
  });
});

describe('the most sung, in words and as read from the server', () => {
  it('says how often and by how many', () => {
    expect(mostSungNote({ times: 2, singers: 1 })).toBe('Sung twice by one singer');
    expect(mostSungNote({ times: 2, singers: 2 })).toBe('Sung twice by 2 singers');
    expect(mostSungNote({ times: 12, singers: 7 })).toBe('Sung 12 times by 7 singers');
  });

  it('reads only what is a song from an answer', () => {
    const history = parseShowHistory({
      nights: [],
      singers: [],
      most_sung: [
        told('Jolene', 3, 2),
        told('Neon Skyline', 2, 0, { kind: 'library', artist: 'The Midnight Static' }),
        told('', 4, 2),
        told('Never sung', 0, 0),
        'nonsense',
        null,
      ],
    });

    expect(history?.mostSung).toEqual([
      song('Jolene', 3, 2),
      song('Neon Skyline', 2, 1, { kind: 'library', artist: 'The Midnight Static' }),
    ]);
  });
});
