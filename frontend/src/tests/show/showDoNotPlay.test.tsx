/**
 * A show's "Do not play" on the host screen: the host keeps the list of artists and songs
 * the venue does not take, and the screen marks what matches it where a song is picked or
 * waits (a karaoke video found, a library song, a singer in the queue, a sign-up from a
 * phone). The host can still add a marked song: the server holds guests to the list, not
 * the host.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { ShowSignUps } from '../../components/show/ShowSignUps';
import { ToastProvider } from '../../hooks/useToast';
import type { BlockEntry } from '../../utils/showBlocklist';
import type { ShowSignup } from '../../utils/showNight';

const WAGON_WHEEL = {
  id: 'a3vO3thiYV4',
  title: 'Darius Rucker - Wagon Wheel (Karaoke Version)',
  artist: 'Sing King',
  duration: 280,
};
const DANCING_QUEEN = {
  id: '0ZYQLq6F7K4',
  title: 'ABBA - Dancing Queen (Karaoke Version)',
  artist: 'Sing King',
  duration: 231,
};

const entryOf = (kind: BlockEntry['kind'], words: string): BlockEntry => ({
  id: words.toLowerCase().replace(/\W+/g, ''),
  kind,
  words,
  added_at: 1_800_000_000,
});

interface Server {
  blocked: BlockEntry[];
  /** What adding or removing answers when it is refused. */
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

beforeEach(() => {
  server = { blocked: [], refusal: null, calls: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : '';
      server.calls.push({ method, url, body });
      if (url === '/api/show/videos/search') {
        return json({ results: [WAGON_WHEEL, DANCING_QUEEN] });
      }
      if (url.startsWith('/api/projects')) {
        return json({
          one: { id: 'one', status: 'ready', title: 'All Summer Long', artist: 'Kid Rock' },
          two: {
            id: 'two',
            status: 'ready',
            title: 'Neon Skyline',
            artist: 'The Static',
            lyrics_flag: 'other_version',
          },
          three: {
            id: 'three',
            status: 'ready',
            title: 'Paper Moon',
            artist: 'The Static',
            lyrics_flag: 'other_song',
          },
        });
      }
      if (url === '/api/show/requests') return json({ requests: [] });
      if (url.startsWith('/api/show/blocklist')) {
        if (method !== 'GET' && server.refusal) {
          return json({ detail: server.refusal.detail }, server.refusal.status);
        }
        if (method === 'POST') {
          const sent = JSON.parse(body) as { kind: BlockEntry['kind']; words: string };
          const entry = entryOf(sent.kind, sent.words);
          server.blocked = [...server.blocked, entry];
          return json({ entry, blocked: server.blocked });
        }
        if (method === 'DELETE') {
          const id = url.split('/').pop()?.split('?')[0];
          server.blocked = server.blocked.filter((entry) => entry.id !== id);
        }
        return json({ blocked: server.blocked, limit: 200 });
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

type Screen = ReturnType<typeof openHost>;

const section = (host: Screen) => within(host.getByTestId('show-do-not-play'));
const listed = (host: Screen) =>
  within(host.getByTestId('show-do-not-play-list'))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('p')?.textContent);
const sent = (method: string) =>
  server.calls.filter(
    (call) => call.method === method && call.url.startsWith('/api/show/blocklist')
  );

async function block(host: Screen, kind: 'Song' | 'Artist', words: string) {
  fireEvent.click(section(host).getByRole('radio', { name: kind }));
  fireEvent.change(section(host).getByLabelText(`${kind} not to play`), {
    target: { value: words },
  });
  fireEvent.click(section(host).getByRole('button', { name: 'Block' }));
}

async function searchFor(host: Screen, words: string) {
  fireEvent.change(host.getByLabelText('Song, artist or a YouTube link'), {
    target: { value: words },
  });
  fireEvent.click(host.getByRole('button', { name: 'Search' }));
  await host.findByTestId('show-video-results');
}

describe('the host keeps the venue’s do-not-play list', () => {
  it('reads the room’s list when the screen opens', async () => {
    server.blocked = [entryOf('artist', 'Kid Rock'), entryOf('song', 'Wagon Wheel')];

    const host = openHost();

    await waitFor(() => expect(listed(host)).toEqual(['Kid Rock Artist', 'Wagon Wheel Song']));
    expect(sent('GET').map((call) => call.url)).toEqual(['/api/show/blocklist?room=main']);
    expect(section(host).getByRole('heading')).toHaveTextContent('Do not play 2');
  });

  it('shows no list and no count while nothing is on it', async () => {
    const host = openHost();
    await waitFor(() => expect(sent('GET')).toHaveLength(1));

    expect(host.queryByTestId('show-do-not-play-list')).toBeNull();
    expect(section(host).getByRole('heading')).toHaveTextContent(/^Do not play$/);
    expect(section(host).getByRole('button', { name: 'Block' })).toBeDisabled();
  });

  it('blocks a song, for the room it runs in', async () => {
    const host = openHost();

    await block(host, 'Song', '  Wagon   Wheel ');

    await waitFor(() => expect(listed(host)).toEqual(['Wagon Wheel Song']));
    expect(sent('POST').map((call) => JSON.parse(call.body))).toEqual([
      { room: 'main', kind: 'song', words: 'Wagon Wheel' },
    ]);
    expect(section(host).getByLabelText('Song not to play')).toHaveValue('');
  });

  it('blocks an artist', async () => {
    const host = openHost();

    await block(host, 'Artist', 'Kid Rock');

    await waitFor(() => expect(listed(host)).toEqual(['Kid Rock Artist']));
    expect(JSON.parse(sent('POST')[0].body)).toMatchObject({ kind: 'artist', words: 'Kid Rock' });
  });

  it('takes an entry off the list', async () => {
    server.blocked = [entryOf('artist', 'Kid Rock'), entryOf('song', 'Wagon Wheel')];
    const host = openHost();

    fireEvent.click(await host.findByRole('button', { name: 'Remove the song Wagon Wheel' }));

    await waitFor(() => expect(listed(host)).toEqual(['Kid Rock Artist']));
    expect(sent('DELETE').map((call) => call.url)).toEqual([
      '/api/show/blocklist/wagonwheel?room=main',
    ]);
  });

  it('says why an entry was not taken, and keeps the words typed', async () => {
    server.refusal = { status: 409, detail: 'The list holds 200 artists and songs.' };
    const host = openHost();

    await block(host, 'Song', 'Wagon Wheel');

    expect(await section(host).findByRole('alert')).toHaveTextContent(
      'The list holds 200 artists and songs.'
    );
    expect(section(host).getByLabelText('Song not to play')).toHaveValue('Wagon Wheel');
    expect(host.queryByTestId('show-do-not-play-list')).toBeNull();
  });

  it('does not send words with no letter or digit in them', async () => {
    const host = openHost();

    await block(host, 'Artist', '?!');

    expect(await section(host).findByRole('alert')).toHaveTextContent(
      'Type the name in letters or numbers.'
    );
    expect(sent('POST')).toEqual([]);
  });

  it('shows a long list’s first entries, and the rest when asked', async () => {
    server.blocked = Array.from({ length: 10 }, (_, n) => entryOf('song', `Song number ${n}`));
    const host = openHost();

    await waitFor(() => expect(listed(host)).toHaveLength(8));
    fireEvent.click(section(host).getByRole('button', { name: 'Show all 10' }));

    expect(listed(host)).toHaveLength(10);
    expect(section(host).getByRole('button', { name: 'Show fewer' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });
});

describe('the host screen marks what the venue does not take', () => {
  it('marks a karaoke video of a song on the list, and not the others', async () => {
    server.blocked = [entryOf('song', 'Wagon Wheel')];
    const host = openHost();
    await waitFor(() => expect(listed(host)).toHaveLength(1));

    await searchFor(host, 'wagon wheel');

    const rows = within(host.getByTestId('show-video-results')).getAllByRole('listitem');
    expect(within(rows[0]).getByTestId('video-warning')).toHaveTextContent(
      'Do not play: Wagon Wheel'
    );
    expect(within(rows[1]).queryByTestId('video-warning')).toBeNull();
  });

  it('marks a video as soon as its song is blocked, and no longer once it is removed', async () => {
    const host = openHost();
    await searchFor(host, 'wagon wheel');
    expect(host.queryByTestId('video-warning')).toBeNull();

    await block(host, 'Song', 'Wagon Wheel');
    expect(await host.findByTestId('video-warning')).toHaveTextContent('Do not play: Wagon Wheel');

    fireEvent.click(host.getByRole('button', { name: 'Remove the song Wagon Wheel' }));
    await waitFor(() => expect(host.queryByTestId('video-warning')).toBeNull());
  });

  it('still lets the host add a marked song, and marks it in the queue', async () => {
    server.blocked = [entryOf('song', 'Wagon Wheel')];
    const host = openHost();
    await waitFor(() => expect(listed(host)).toHaveLength(1));
    fireEvent.change(host.getByLabelText('Singer'), { target: { value: 'Dana' } });
    await searchFor(host, 'wagon wheel');

    fireEvent.click(host.getByRole('button', { name: `Add the video ${WAGON_WHEEL.title}` }));

    const row = await host.findByTestId('show-queue-row');
    expect(row).toHaveTextContent('Dana');
    expect(within(row).getByTestId('queue-warning')).toHaveTextContent('Do not play: Wagon Wheel');
  });

  it('marks a library song by an artist on the list', async () => {
    server.blocked = [entryOf('artist', 'Kid Rock')];
    const host = openHost();
    await waitFor(() => expect(listed(host)).toHaveLength(1));

    fireEvent.click(host.getByRole('tab', { name: 'Library' }));

    const songs = within(await host.findByTestId('show-library-results')).getAllByRole('listitem');
    const marked = songs.filter((song) => within(song).queryByTestId('library-warning'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent('All Summer Long');
    expect(marked[0]).toHaveTextContent('Do not play: Kid Rock');
  });

  it('says when a library song’s lyrics may not match its singing', async () => {
    const host = openHost();
    fireEvent.click(host.getByRole('tab', { name: 'Library' }));

    const songs = within(await host.findByTestId('show-library-results')).getAllByRole('listitem');
    const noteOf = (title: string) => {
      const row = songs.find((song) => song.textContent?.includes(title))!;
      return within(row).queryByTestId('library-lyrics-note')?.textContent ?? null;
    };
    expect(noteOf('All Summer Long')).toBeNull();
    expect(noteOf('Neon Skyline')).toBe('Its lyrics may be from another version');
    expect(noteOf('Paper Moon')).toBe('Its lyrics may belong to another song');
  });

  it('says only "Do not play" of a song the venue does not take', async () => {
    server.blocked = [entryOf('song', 'Paper Moon')];
    const host = openHost();
    await waitFor(() => expect(listed(host)).toHaveLength(1));
    fireEvent.click(host.getByRole('tab', { name: 'Library' }));

    const songs = within(await host.findByTestId('show-library-results')).getAllByRole('listitem');
    const paperMoon = songs.find((song) => song.textContent?.includes('Paper Moon'))!;
    expect(within(paperMoon).getByTestId('library-warning')).toHaveTextContent('Do not play');
    expect(within(paperMoon).queryByTestId('library-lyrics-note')).toBeNull();
  });

  it('marks a sign-up from a phone that was made before its song was blocked', () => {
    const signup = (id: string, singer: string, title: string): ShowSignup => ({
      id,
      singer,
      source: { kind: 'youtube', videoId: 'a3vO3thiYV4', title, artist: 'Sing King' },
    });
    const view = render(
      <ShowSignUps
        signups={[signup('g1', 'Dana', WAGON_WHEEL.title), signup('g2', 'Bo', DANCING_QUEEN.title)]}
        onAdd={() => {}}
        onTurnAway={() => {}}
        blocked={[entryOf('song', 'Wagon Wheel')]}
      />
    );

    const rows = within(view.container).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Do not play: Wagon Wheel');
    expect(rows[1]).not.toHaveTextContent('Do not play');
    // The host decides: both can still be added
    expect(within(rows[0]).getByRole('button', { name: /^Add Dana/ })).toBeEnabled();
  });
});
