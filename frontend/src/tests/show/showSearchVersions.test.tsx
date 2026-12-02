/**
 * Telling the versions of a song apart in a show's Add a singer: the search lists what each
 * upload is, more of them can be asked for, and one can be watched on the host screen,
 * without sound, before it is queued.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ShowAddSinger } from '../../components/show/ShowAddSinger';
import type { ShowVideoResult } from '../../utils/showVideos';
import { FakeYouTubePlayer, installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';

const video = (id: string, title: string, over: Partial<ShowVideoResult> = {}) => ({
  id,
  title,
  artist: 'Sing King',
  duration: 256,
  thumbnail: `https://i.ytimg.com/vi/${id}/hq720.jpg`,
  views: 1000,
  karaoke: true,
  notes: [],
  ...over,
});

const SING_KING = video('WHayJZ3eMcE', 'ABBA - Dancing Queen (Karaoke Version)', {
  stage: 'copy',
});
const LOWER = video('0ZYQLq6F7K4', 'Dancing Queen - ABBA (Lower Key) Piano Karaoke', {
  artist: 'Sing2Piano',
  notes: ['Lower key', 'Piano'],
});
const RECORD = video('xFrGuyw1V8s', 'ABBA - Dancing Queen (Official Music Video)', {
  artist: 'ABBA',
  karaoke: false,
});
const DUET = video('cqWbx8BBSbU', 'Dancing Queen (Karaoke Duet)', { notes: ['Duet'] });

let server: {
  first: ShowVideoResult[];
  more: ShowVideoResult[];
  /** The search answers 502 while this is set. */
  away: boolean;
  searches: Array<{ query: string; more: boolean }>;
  /** The marks the host has put on videos, as they were sent. */
  marks: Array<{ id: string; mark: string | null; title: string; channel: string }>;
  /** Marking answers 507 while this is set. */
  markFails: boolean;
};

beforeEach(() => {
  installFakeYouTube();
  server = {
    first: [SING_KING, LOWER, RECORD],
    more: [SING_KING, LOWER, DUET, RECORD],
    away: false,
    searches: [],
    marks: [],
    markFails: false,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const answer = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      if (url === '/api/show/videos/search') {
        const sent = JSON.parse(String(init?.body)) as { query: string; more: boolean };
        server.searches.push(sent);
        if (server.away) return answer({ detail: 'The search did not answer.' }, 502);
        return answer({ results: sent.more ? server.more : server.first });
      }
      const marked = url.match(/^\/api\/show\/videos\/([^/]+)\/mark$/);
      if (marked && init?.method === 'PUT') {
        const sent = JSON.parse(String(init.body)) as {
          mark: string | null;
          title: string;
          channel: string;
        };
        server.marks.push({ id: marked[1], ...sent });
        if (server.markFails) return answer({ detail: 'The disk is full.' }, 507);
        return answer({
          here: sent.mark ? { plays: 2, last_played: 1764331200, mark: sent.mark } : null,
        });
      }
      if (/^\/api\/show\/videos\/[^/]+$/.test(url)) {
        return answer({
          embeddable: true,
          title: 'Halo (Karaoke)',
          channel: 'KaraFun',
          status: 'none',
          progress: 0,
          url: null,
          error: null,
          downloads: true,
        });
      }
      return answer({}, 404);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  removeFakeYouTube();
});

function open() {
  const onAdd = vi.fn();
  render(<ShowAddSinger onAdd={onAdd} />);
  return { onAdd };
}

async function searchFor(words: string) {
  fireEvent.change(screen.getByLabelText('Song, artist or a YouTube link'), {
    target: { value: words },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  return screen.findByTestId('show-video-results');
}

const titles = () =>
  within(screen.getByTestId('show-video-results'))
    .getAllByRole('button', { name: /^Add the video / })
    .map((button) => button.getAttribute('aria-label')?.replace('Add the video ', ''));

describe('the versions of a song in Add a singer', () => {
  it('lists each video with what its title says about the version', async () => {
    open();

    const results = await searchFor('dancing queen');

    expect(server.searches).toEqual([{ query: 'dancing queen', more: false }]);
    const [singKing, lower, record] = within(results).getAllByRole('listitem');
    // The largest channels keep their videos to youtube.com: the host is told before picking
    expect(singKing).toHaveTextContent('Needs a copy first');
    expect(lower).not.toHaveTextContent('Needs a copy first');
    expect(lower).toHaveTextContent('Dancing Queen - ABBA (Lower Key) Piano Karaoke');
    expect(lower).toHaveTextContent('Sing2Piano · 4:16 · 1K views');
    expect(lower).toHaveTextContent('Lower key · Piano');
    expect(record).toHaveTextContent('Not called karaoke');
  });

  it('gets more videos of the same song, once', async () => {
    open();
    await searchFor('dancing queen');
    // Typing on does not change what "more" is more of
    fireEvent.change(screen.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'dancing queen abba' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'More videos' }));

    await waitFor(() => expect(titles()).toHaveLength(4));
    expect(server.searches[1]).toEqual({ query: 'dancing queen', more: true });
    expect(titles()).toContain('Dancing Queen (Karaoke Duet)');
    expect(screen.queryByRole('button', { name: 'More videos' })).toBeNull();
  });

  it('keeps the videos it has when more could not be had', async () => {
    open();
    await searchFor('dancing queen');
    server.away = true;

    fireEvent.click(screen.getByRole('button', { name: 'More videos' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The search did not answer.');
    expect(titles()).toHaveLength(3);
    // And it can be asked again
    expect(screen.getByRole('button', { name: 'More videos' })).toBeEnabled();
  });

  it('says the search did not answer, not that there are no videos', async () => {
    server.away = true;
    open();
    fireEvent.change(screen.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'dancing queen' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The search did not answer.');
    expect(screen.queryByText(/No videos found/)).toBeNull();
  });

  it('plays a video on the host screen without sound before it is queued', async () => {
    const { onAdd } = open();
    await searchFor('dancing queen');

    fireEvent.click(screen.getByRole('button', { name: `Preview the video ${LOWER.title}` }));

    await waitFor(() => expect(FakeYouTubePlayer.instances).toHaveLength(1));
    const [player] = FakeYouTubePlayer.instances;
    expect(player.options.videoId).toBe(LOWER.id);
    expect(player.options.playerVars?.mute).toBe(1);
    // Watching is not queueing
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('stops the preview when the video is queued', async () => {
    const { onAdd } = open();
    fireEvent.change(screen.getByLabelText('Singer'), { target: { value: 'Alex' } });
    await searchFor('dancing queen');
    fireEvent.click(screen.getByRole('button', { name: `Preview the video ${LOWER.title}` }));
    await waitFor(() => expect(FakeYouTubePlayer.instances).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: `Add the video ${LOWER.title}` }));

    expect(onAdd).toHaveBeenCalledWith(
      'Alex',
      expect.objectContaining({ kind: 'youtube', videoId: LOWER.id, artist: 'Sing2Piano' })
    );
    expect(screen.queryByTestId('video-preview')).toBeNull();
    expect(FakeYouTubePlayer.instances[0].destroyed).toBe(true);
  });

  it('likes a video for the next time its song is asked for', async () => {
    open();
    const results = await searchFor('dancing queen');
    const like = screen.getByRole('button', { name: `Like the video ${LOWER.title}` });

    fireEvent.click(like);

    // At once, and with what the server remembers of the video once it has answered
    expect(like).toHaveAttribute('aria-pressed', 'true');
    const row = within(results).getAllByRole('listitem')[1];
    expect(await within(row).findByText(/Sung here twice/)).toBeInTheDocument();
    expect(row).toHaveTextContent('Liked here');
    expect(server.marks).toEqual([
      { id: LOWER.id, mark: 'like', title: LOWER.title, channel: 'Sing2Piano' },
    ]);
    // The row stays where it is: it is the next search that lists it first
    expect(titles()[1]).toBe(LOWER.title);
  });

  it('dislikes a video, and takes the mark off again', async () => {
    open();
    await searchFor('dancing queen');
    const dislike = screen.getByRole('button', { name: `Dislike the video ${SING_KING.title}` });

    fireEvent.click(dislike);
    await waitFor(() => expect(server.marks).toHaveLength(1));
    expect(dislike).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText(/Disliked here\. Guests are not shown it/)).toBeInTheDocument();

    fireEvent.click(dislike);

    await waitFor(() => expect(server.marks).toHaveLength(2));
    expect(server.marks[1]).toMatchObject({ id: SING_KING.id, mark: null });
    expect(dislike).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(screen.queryByText(/Disliked here/)).toBeNull());
  });

  it('puts a mark back as it was when it could not be saved', async () => {
    server.markFails = true;
    open();
    await searchFor('dancing queen');
    const like = screen.getByRole('button', { name: `Like the video ${LOWER.title}` });

    fireEvent.click(like);

    expect(await screen.findByRole('alert')).toHaveTextContent('That could not be saved.');
    expect(like).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('Liked here')).toBeNull();
    // The videos are still listed
    expect(titles()).toHaveLength(3);
  });

  it('lists a pasted link as one video, to watch like any other', async () => {
    open();

    await searchFor('https://youtu.be/dQw4w9WgXcQ');

    expect(titles()).toEqual(['Halo (Karaoke)']);
    expect(server.searches).toEqual([]);
    expect(screen.queryByRole('button', { name: 'More videos' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview the video Halo (Karaoke)' }));
    await waitFor(() =>
      expect(FakeYouTubePlayer.instances[0]?.options.videoId).toBe('dQw4w9WgXcQ')
    );
  });
});
