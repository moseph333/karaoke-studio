/**
 * Picking another video on a show's host screen. A video that cannot be played used to say
 * "Pick another upload of the song" with nothing to pick one with: the host had to skip the
 * singer, add them again and move them back up the line. A waiting singer whose video
 * cannot be played, and the singer on stage whose video failed, now each have a button that
 * searches for the song again and puts the video picked in their place.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowScreen } from '../../components/show/ShowScreen';
import { ShowTroubleNote } from '../../components/show/ShowNowSinging';
import { ToastProvider } from '../../hooks/useToast';
import {
  SHOW_QUEUE_STORAGE_KEY,
  SHOW_SAVED_AT_STORAGE_KEY,
  showQueueReducer,
  type ShowQueue,
  type ShowSource,
} from '../../utils/showQueue';
import { searchWordsFor } from '../../utils/showVideos';

const BROKEN = 'aaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbb';
const THIRD = 'ccccccccccc';

const video = (videoId: string, title: string): ShowSource => ({
  kind: 'youtube',
  videoId,
  title,
  artist: 'Karaoke Channel',
  song: 'Jolene',
  by: 'Dolly Parton',
});

const waiting = (id: string, singer: string, source: ShowSource): ShowQueue[number] => ({
  id,
  singer,
  status: 'waiting',
  source,
});

describe('the words another video is looked up with', () => {
  it('are the recording the video follows, else its own title', () => {
    expect(searchWordsFor(video(BROKEN, 'Jolene (Karaoke Version)'))).toBe('Jolene Dolly Parton');
    expect(
      searchWordsFor({ kind: 'youtube', videoId: BROKEN, title: 'Jolene karaoke', artist: 'Chan' })
    ).toBe('Jolene karaoke');
    expect(
      searchWordsFor({ kind: 'library', projectId: 'p', title: 'Neon Skyline', artist: 'Static' })
    ).toBe('Neon Skyline');
  });
});

describe('putting another video in a singer’s place', () => {
  const queue: ShowQueue = [
    { ...waiting('a', 'Alex', video(BROKEN, 'Jolene (Karaoke Version)')), status: 'playing' },
    waiting('b', 'Bo', video(BROKEN, 'Jolene (Karaoke Version)')),
  ];
  const next = video(OTHER, 'Jolene Karaoke HD');

  it('is done for somebody waiting, who keeps their place', () => {
    const swapped = showQueueReducer(queue, { type: 'swap', id: 'b', source: next });
    expect(swapped.map((e) => e.id)).toEqual(['a', 'b']);
    expect(swapped[1].source).toEqual(next);
  });

  it('is done for the singer on stage only when the host asks for it', () => {
    // A guest's change of song never reaches somebody who is already on
    expect(showQueueReducer(queue, { type: 'swap', id: 'a', source: next })).toBe(queue);

    const swapped = showQueueReducer(queue, { type: 'swap', id: 'a', source: next, stage: true });
    expect(swapped[0].source).toEqual(next);
    expect(swapped[0].status).toBe('playing');
  });
});

describe('the button beside a video that failed on stage', () => {
  const failed = { kind: 'failed', message: 'That video could not be played.' } as const;

  it('opens the search for another video', async () => {
    const user = userEvent.setup();
    const onPickVideo = vi.fn();
    render(
      <ShowTroubleNote
        trouble={failed}
        onOpenStage={vi.fn()}
        onRetry={vi.fn()}
        onPickVideo={onPickVideo}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Pick another video' }));
    expect(onPickVideo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('is offered while a copy is fetched, with the singer at the microphone', async () => {
    const user = userEvent.setup();
    const onPickVideo = vi.fn();
    render(
      <ShowTroubleNote
        trouble={{ kind: 'fetching', progress: 0 }}
        onOpenStage={vi.fn()}
        onRetry={vi.fn()}
        onPickVideo={onPickVideo}
      />
    );
    // Waiting is the plan, so nothing here is the lit action; but Skip is not the only way out
    expect(screen.getByRole('status')).toHaveTextContent('about a minute');
    await user.click(screen.getByRole('button', { name: 'Pick another video' }));
    expect(onPickVideo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('is not offered for a library song, which has no other video', () => {
    render(<ShowTroubleNote trouble={failed} onOpenStage={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Pick another video' })).toBeNull();
  });
});

describe('a waiting singer whose video cannot be played', () => {
  const searches: string[] = [];

  beforeEach(() => {
    searches.length = 0;
    localStorage.setItem(
      SHOW_QUEUE_STORAGE_KEY,
      JSON.stringify([
        waiting('a', 'Alex', video(BROKEN, 'Jolene (Karaoke Version)')),
        waiting('b', 'Bo', {
          kind: 'library',
          projectId: 'demo',
          title: 'Neon Skyline',
          artist: 'The Static',
        }),
      ])
    );
    localStorage.setItem(SHOW_SAVED_AT_STORAGE_KEY, String(Date.now()));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const path = url.toString();
        let body: unknown = {};
        if (path.includes('/api/show/videos/search')) {
          searches.push((JSON.parse(String(init?.body)) as { query: string }).query);
          body = {
            results: [
              { id: BROKEN, title: 'Jolene (Karaoke Version)', artist: 'Karaoke Channel' },
              { id: OTHER, title: 'Jolene Karaoke HD', artist: 'Sing Along' },
              { id: THIRD, title: 'Jolene instrumental with lyrics', artist: 'Backing Tracks' },
            ],
          };
        } else if (path.includes(`/api/show/videos/${BROKEN}`)) {
          // YouTube will not play it in a page, and the server's copy failed
          body = {
            embeddable: false,
            status: 'failed',
            progress: 0,
            url: null,
            error: 'gone',
            downloads: true,
          };
        }
        return new Response(JSON.stringify(body), {
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  const openHost = () =>
    render(
      <ToastProvider>
        <ShowScreen />
      </ToastProvider>
    );

  it('has a button that searches for the song again and puts the pick in their place', async () => {
    const user = userEvent.setup();
    openHost();

    // The row says the video cannot be played, and now offers what it asks for
    const pick = await screen.findByRole('button', { name: 'Pick another video for Alex' });
    expect(screen.getByText('Cannot be played. Pick another video')).toBeInTheDocument();
    // A library song has nothing to pick
    expect(screen.queryByRole('button', { name: 'Pick another video for Bo' })).toBeNull();

    await user.click(pick);

    const dialog = await screen.findByRole('dialog', { name: 'Pick another video' });
    // The song's own words are filled in and looked up at once
    expect(within(dialog).getByRole('textbox')).toHaveValue('Jolene Dolly Parton');
    await waitFor(() => expect(searches).toEqual(['Jolene Dolly Parton']));
    // How the search went is said, and the video that cannot be played is not offered again
    await waitFor(() =>
      expect(within(dialog).getByTestId('show-pick-video-said')).toHaveTextContent(
        '2 videos to pick from'
      )
    );
    expect(
      within(dialog).queryByRole('button', { name: 'Pick the video Jolene (Karaoke Version)' })
    ).toBeNull();

    await user.click(
      within(dialog).getByRole('button', { name: 'Pick the video Jolene Karaoke HD' })
    );

    // The dialog is gone and Alex, still first, sings to the new video
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const kept = JSON.parse(localStorage.getItem(SHOW_QUEUE_STORAGE_KEY) ?? '[]') as ShowQueue;
    expect(kept.map((e) => e.singer)).toEqual(['Alex', 'Bo']);
    expect(kept[0].source).toMatchObject({ kind: 'youtube', videoId: OTHER });
    expect(screen.getByText('Alex now sings to “Jolene Karaoke HD”')).toBeInTheDocument();
    // The button that opened the search went with the warning: the focus is on Alex's row,
    // not on the page
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-queue-entry', 'a'));

    // And it can be taken back
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      const back = JSON.parse(localStorage.getItem(SHOW_QUEUE_STORAGE_KEY) ?? '[]') as ShowQueue;
      expect(back[0].source).toMatchObject({ kind: 'youtube', videoId: BROKEN });
    });
  });

  it('says so when no other video is found, and leaves the singer as they were', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const path = url.toString();
        const body = path.includes('/api/show/videos/search')
          ? { results: [{ id: BROKEN, title: 'Jolene (Karaoke Version)', artist: 'Chan' }] }
          : path.includes(`/api/show/videos/${BROKEN}`)
            ? {
                embeddable: false,
                status: 'failed',
                progress: 0,
                url: null,
                error: 'gone',
                downloads: true,
              }
            : {};
        return new Response(JSON.stringify(body), {
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
    openHost();
    await user.click(await screen.findByRole('button', { name: 'Pick another video for Alex' }));
    const dialog = await screen.findByRole('dialog', { name: 'Pick another video' });

    await waitFor(() =>
      expect(within(dialog).getByTestId('show-pick-video-said')).toHaveTextContent(
        'No other videos found. Try the artist with the title.'
      )
    );
    await user.click(within(dialog).getByRole('button', { name: 'Close pick another video' }));
    const kept = JSON.parse(localStorage.getItem(SHOW_QUEUE_STORAGE_KEY) ?? '[]') as ShowQueue;
    expect(kept[0].source).toMatchObject({ kind: 'youtube', videoId: BROKEN });
  });
});
