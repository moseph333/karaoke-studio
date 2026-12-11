/**
 * A guest's phone and what the venue does not take (its do-not-play list). The server leaves
 * such videos out of a search and names what the search ran into; the page says so, in
 * place of offering to ask for the song, and shows a refused sign-up's reason.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { JoinApp } from '../../components/join/JoinApp';

const CODE = 'K7Q2M9XD';
const DANCING_QUEEN = {
  id: '0ZYQLq6F7K4',
  title: 'ABBA - Dancing Queen (Karaoke Version)',
  artist: 'Sing King',
  duration: 231,
  thumbnail: null,
  views: 1200,
  karaoke: true,
  notes: [],
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let search: { results: unknown[]; blocked?: unknown[] };
let signUpRefusal: { status: number; detail: string } | null;
let sent: string[];

beforeEach(() => {
  search = { results: [DANCING_QUEEN] };
  signUpRefusal = null;
  sent = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      sent.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.startsWith('/api/show/line')) {
        return json({
          title: 'Friday at Sluggos',
          open: true,
          held: true,
          host_on: true,
          now: null,
          waiting: [],
          pending: [],
          limit: 3,
        });
      }
      if (url === '/api/show/search') return json(search);
      if (url === '/api/show/signups' && signUpRefusal) {
        return json({ detail: signUpRefusal.detail }, signUpRefusal.status);
      }
      return json({ detail: 'Not found' }, 404);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function searchFor(words: string) {
  render(<JoinApp code={CODE} />);
  await screen.findByRole('heading', { name: 'Friday at Sluggos' });
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Dana' } });
  fireEvent.change(screen.getByLabelText('Song or artist'), { target: { value: words } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(sent).toContain('POST /api/show/search'));
}

describe('a guest looks for what the venue does not take', () => {
  it('is told so in place of the videos, and is not offered to ask for it', async () => {
    search = { results: [], blocked: [{ kind: 'song', words: 'Wagon Wheel' }] };

    await searchFor('wagon wheel');

    expect(await screen.findByTestId('join-not-taken')).toHaveTextContent(
      'This venue does not take “Wagon Wheel”. Pick another song.'
    );
    expect(screen.queryByTestId('join-videos')).toBeNull();
    expect(screen.queryByTestId('join-ask')).toBeNull();
    expect(screen.queryByText(/No karaoke video was found/)).toBeNull();
  });

  it('is told of an artist, above the videos that are somebody else’s', async () => {
    search = { results: [DANCING_QUEEN], blocked: [{ kind: 'artist', words: 'Queen' }] };

    await searchFor('queen');

    expect(await screen.findByTestId('join-not-taken')).toHaveTextContent(
      'This venue does not take songs by Queen. These are other songs.'
    );
    const videos = within(screen.getByTestId('join-videos')).getAllByRole('listitem');
    expect(videos).toHaveLength(1);
    expect(videos[0]).toHaveTextContent('ABBA - Dancing Queen');
  });

  it('is told nothing when the search ran into nothing', async () => {
    search = { results: [DANCING_QUEEN], blocked: [] };

    await searchFor('dancing queen');

    await screen.findByTestId('join-videos');
    expect(screen.queryByTestId('join-not-taken')).toBeNull();
    expect(screen.getByTestId('join-ask')).toBeInTheDocument();
  });

  it('still finds nothing in plain words when the venue has no such list', async () => {
    search = { results: [] };

    await searchFor('a song nobody recorded');

    // On the page, and said aloud
    expect(await screen.findAllByText(/No karaoke video was found/)).toHaveLength(2);
    expect(screen.queryByTestId('join-not-taken')).toBeNull();
    expect(screen.getByTestId('join-ask')).toBeInTheDocument();
  });

  it('reads why a sign-up was refused when the song was blocked after the search', async () => {
    signUpRefusal = {
      status: 409,
      detail: 'This venue does not take “Dancing Queen”. Pick another song.',
    };
    await searchFor('dancing queen');
    fireEvent.click(
      await screen.findByRole('button', { name: `Pick the video ${DANCING_QUEEN.title}` })
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Sign up as Dana' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This venue does not take “Dancing Queen”. Pick another song.'
    );
  });
});
