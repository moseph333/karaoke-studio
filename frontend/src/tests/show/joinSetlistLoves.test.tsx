/**
 * A singer's setlist on their phone says how many people loved each song while it was sung
 * (`JoinSetlist`, `loves` in `GET /api/show/setlist`), under the picture and never on it.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { JoinApp } from '../../components/join/JoinApp';
import { parseSetlist } from '../../utils/setlist';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const FRIDAY = 1_764_360_000;

let setlist: unknown;

beforeEach(() => {
  setlist = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/show/line')) {
        return json({
          title: 'Friday at Sluggos',
          open: true,
          host_on: true,
          now: null,
          waiting: [],
          pending: [],
          sung: 2,
        });
      }
      if (url.startsWith('/api/show/setlist')) return json(setlist);
      return json({});
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('the setlist says how many people loved each song', () => {
  const night = { title: 'Friday at Sluggos', started_at: FRIDAY, ended_at: FRIDAY + 600 };
  const song = (title: string, loves?: number) => ({
    title,
    artist: 'Sing King',
    kind: 'youtube',
    at: FRIDAY,
    ...(loves === undefined ? {} : { loves }),
  });

  it('reads the count of each song, and nothing that is not one', () => {
    const setlist = parseSetlist({
      night,
      singer: 'Dana',
      songs: [song('Halo', 2), song('Jolene', 0), song('Wagon Wheel', -1)],
    });

    expect(setlist.songs.map((each) => each.loves)).toEqual([2, undefined, undefined]);
  });

  it('says it under the picture, for the songs somebody loved', async () => {
    setlist = {
      night,
      singer: 'Dana',
      songs: [song('ABBA - Dancing Queen (Karaoke Version)', 1), song('Jolene', 0)],
    };
    render(<JoinApp code="K7Q2M9XD" />);

    const loves = await screen.findByTestId('join-setlist-loves');
    expect(loves).toHaveTextContent('1 person loved ABBA - Dancing Queen.');
    expect(loves).not.toHaveTextContent('Jolene');
  });
});
