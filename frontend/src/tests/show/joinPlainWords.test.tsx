/**
 * The words on a guest's sign-up page, for somebody who has never seen the studio: what
 * signing up leads to is said before anything is typed, the venue's own songs are called
 * that (a guest cannot know a venue "makes" songs) with a line on what they are, and the
 * field for a duet says in its hint, not in a placeholder that vanishes, that it is left
 * empty to sing alone.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { JoinApp } from '../../components/join/JoinApp';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const LINE = {
  title: 'Friday at Sluggos',
  theme: '',
  open: true,
  held: true,
  host_on: true,
  now: null,
  waiting: [] as Array<Record<string, unknown>>,
  pending: [] as Array<Record<string, unknown>>,
  limit: 3,
  first_timers: false,
};

let line: typeof LINE;

beforeEach(() => {
  line = { ...LINE, waiting: [], pending: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/show/line')) return json(line);
      if (url === '/api/show/songs') {
        return json({
          songs: [
            { id: 'song1', title: 'Neon Skyline', artist: 'The Midnight Static', duration: 62 },
          ],
        });
      }
      return json({});
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function open() {
  render(<JoinApp code="K7Q2M9XD" />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
}

describe('what signing up leads to, said up front', () => {
  it('says to tell the host where the host adds sign-ups', async () => {
    await open();

    expect(screen.getByTestId('join-how')).toHaveTextContent(
      'Type your name, pick a song and sign up. Then tell the host, who adds you to the line. This page shows your place in it.'
    );
  });

  it('says they are in the line straight away where sign-ups join by themselves', async () => {
    line.held = false;

    await open();

    expect(screen.getByTestId('join-how')).toHaveTextContent(
      'Type your name, pick a song and sign up. You are in the line straight away, and this page shows your place in it.'
    );
  });

  it('is not repeated to somebody who already has a song waiting', async () => {
    line.waiting = [{ singer: 'Dana', title: 'Halo', yours: true, id: 'g1' }];

    await open();

    expect(screen.getByRole('heading', { name: 'Another song' })).toBeInTheDocument();
    expect(screen.queryByTestId('join-how')).toBeNull();
  });

  it('is not said over a song being changed, which has words of its own', async () => {
    line.pending = [{ id: 'g1', singer: 'Dana', title: 'Halo' }];
    await open();

    fireEvent.click(screen.getByRole('button', { name: 'Change song: Halo' }));

    expect(screen.getByTestId('join-change-song')).toBeInTheDocument();
    expect(screen.queryByTestId('join-how')).toBeNull();
  });
});

describe('the venue’s own songs', () => {
  it('are a tab named for what a guest knows them as', async () => {
    await open();

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Karaoke videos',
      'The venue’s songs',
    ]);
    expect(screen.queryByText(/made here/i)).toBeNull();
  });

  it('say what they are above the list', async () => {
    await open();

    fireEvent.click(screen.getByRole('tab', { name: 'The venue’s songs' }));

    expect(await screen.findByTestId('join-songs-what')).toHaveTextContent(
      'Karaoke this venue made itself: the words light up one by one on the big screen.'
    );
    expect(screen.getByRole('tabpanel', { name: 'The venue’s songs' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pick the song Neon Skyline' })).toBeInTheDocument();
  });
});

describe('the field for a duet or a group', () => {
  it('says in its hint that it is left empty to sing alone, and shows names as its example', async () => {
    await open();

    const field = screen.getByRole('textbox', { name: 'Singing with' });
    expect(field).toHaveAccessibleDescription(
      /^Only for a duet or a group: up to \d+ more names, with commas between them\. Leave it empty to sing alone\.$/
    );
    expect(field).toHaveAttribute('placeholder', 'Sam, Lee');
    expect(screen.queryByPlaceholderText(/Nobody/)).toBeNull();
  });
});
