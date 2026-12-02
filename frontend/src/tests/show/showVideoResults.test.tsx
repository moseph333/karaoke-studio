/**
 * The karaoke videos a show's search lists, on the host screen and on a guest's phone: each
 * row says what tells one upload of a song from another, and its picture plays the video
 * under the row before it is picked. On a host screen the preview is silent and falls back
 * on the server's copy of a video YouTube will not play there; on a phone it has its sound
 * and falls back on the video's page on YouTube.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { VideoResults, type VideoResultsProps } from '../../components/show-videos/VideoResults';
import { COPY_POLL_MS, type ShowVideoInfo } from '../../hooks/useShowVideos';
import {
  asVideoResults,
  embedsOnYouTube,
  formatViews,
  stageNote,
  videoFacts,
  type ShowVideoResult,
} from '../../utils/showVideos';
import { FakeYouTubePlayer, installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';

const SING_KING: ShowVideoResult = {
  id: 'WHayJZ3eMcE',
  title: 'ABBA - Dancing Queen (Karaoke Version)',
  artist: 'Sing King',
  duration: 256,
  thumbnail: 'https://i.ytimg.com/vi/WHayJZ3eMcE/hq720.jpg',
  views: 49606419,
  karaoke: true,
  notes: [],
};
const PIANO: ShowVideoResult = {
  id: '0ZYQLq6F7K4',
  title: 'Dancing Queen - ABBA (Lower Key) Slow Piano Karaoke | Sing2Piano',
  artist: 'Sing2Piano',
  duration: 151,
  thumbnail: null,
  views: 1200,
  karaoke: true,
  notes: ['Lower key', 'Piano', 'Slow'],
};
const LYRICS: ShowVideoResult = {
  id: '3qiMJt-JBb4',
  title: 'ABBA - Dancing Queen (Lyrics)',
  artist: '',
  duration: null,
  thumbnail: null,
  views: null,
  karaoke: false,
  notes: [],
};

const videoInfo = (over: Partial<ShowVideoInfo> = {}): ShowVideoInfo => ({
  embeddable: true,
  status: 'none',
  progress: 0,
  url: null,
  error: null,
  downloads: true,
  ...over,
});

/** The show's video routes: what the server says of each video, and what was asked. */
let server: {
  videos: Record<string, ShowVideoInfo>;
  /** What a video's entry becomes once its copy is asked for. */
  onFetch: Partial<ShowVideoInfo>;
  calls: string[];
};

beforeEach(() => {
  installFakeYouTube();
  server = { videos: {}, onFetch: { status: 'fetching', progress: 10 }, calls: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      server.calls.push(`${(init?.method ?? 'GET').toUpperCase()} ${url}`);
      const video = url.match(/^\/api\/show\/videos\/([^/]+)(\/fetch)?$/);
      if (!video) return new Response('{}', { status: 404 });
      const id = video[1];
      if (video[2]) {
        // As the server does where it keeps no copies
        if (server.videos[id]?.downloads === false) return new Response('{}', { status: 409 });
        server.videos[id] = { ...videoInfo(server.videos[id]), ...server.onFetch };
      }
      return new Response(JSON.stringify(server.videos[id] ?? videoInfo()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  removeFakeYouTube();
});

const onHost: Pick<VideoResultsProps, 'screen'> = { screen: 'host' };
const onPhone: Pick<VideoResultsProps, 'screen'> = { screen: 'phone' };

function list(over: Partial<VideoResultsProps> = {}) {
  const props: VideoResultsProps = {
    videos: [SING_KING, PIANO, LYRICS],
    pickLabel: 'Add',
    pickName: (video) => `Add the video ${video.title}`,
    onPick: vi.fn(),
    testId: 'videos',
    ...onHost,
    ...over,
  };
  return { props, view: render(<VideoResults {...props} />) };
}

const rows = () => within(screen.getByTestId('videos')).getAllByRole('listitem');
const pictureOf = (video: ShowVideoResult) =>
  screen.getByRole('button', { name: `Preview the video ${video.title}` });
const player = () => FakeYouTubePlayer.instances.find((made) => !made.destroyed);

describe('what a row says of a video', () => {
  it('shows the whole title, the channel, the length and how often it was watched', () => {
    list();

    const [singKing, piano] = rows();
    expect(singKing).toHaveTextContent('ABBA - Dancing Queen (Karaoke Version)');
    expect(singKing).toHaveTextContent('Sing King · 4:16 · 49.6M views');
    // The end of a title is where the version is: it is never cut off
    const title = within(piano).getByText(PIANO.title);
    expect(title.className).not.toMatch(/truncate|line-clamp/);
  });

  it('says what the title tells about the version', () => {
    list();

    const [singKing, piano] = rows();
    expect(within(piano).getByTestId('video-notes')).toHaveTextContent('Lower key · Piano · Slow');
    expect(within(singKing).queryByTestId('video-notes')).toBeNull();
  });

  it('warns of a video that is not called karaoke, and only of that one', () => {
    list();

    const [singKing, , lyrics] = rows();
    expect(lyrics).toHaveTextContent('Not called karaoke');
    expect(singKing).not.toHaveTextContent('Not called karaoke');
  });

  it('leaves out what YouTube did not say', () => {
    list();

    // No channel, no length, no views: no line of them, and no made-up channel
    expect(rows()[2].querySelectorAll('p')).toHaveLength(2);
    expect(rows()[2]).not.toHaveTextContent('Unknown');
  });

  it('says on the host screen that a video needs a copy first', () => {
    list({
      videos: [
        { ...SING_KING, stage: 'copy' },
        { ...PIANO, stage: 'embed' },
        { ...LYRICS, stage: 'copied' },
      ],
    });

    const [singKing, piano, lyrics] = rows();
    expect(within(singKing).getByTestId('video-stage')).toHaveTextContent('Needs a copy first');
    // One that plays at once says nothing, from YouTube or from a copy that is there
    expect(within(piano).queryByTestId('video-stage')).toBeNull();
    expect(within(lyrics).queryByTestId('video-stage')).toBeNull();
  });

  it('keeps that from a guest, whose business it is not', () => {
    list({ ...onPhone, videos: [{ ...SING_KING, stage: 'copy' }] });

    expect(screen.queryByTestId('video-stage')).toBeNull();
  });

  it.each([['host' as const], ['phone' as const]])(
    'warns on the %s screen of a video that cannot play here',
    (where) => {
      list({ screen: where, videos: [{ ...SING_KING, stage: 'never' }, PIANO] });

      const [singKing, piano] = rows();
      expect(within(singKing).getByTestId('video-stage')).toHaveTextContent('Cannot play here');
      expect(within(piano).queryByTestId('video-stage')).toBeNull();
      // It can still be picked: what the server last knew may have changed
      expect(
        screen.getByRole('button', { name: `Add the video ${SING_KING.title}` })
      ).toBeEnabled();
    }
  );

  it('says nothing of the stage when YouTube did not answer', () => {
    list({ videos: [{ ...SING_KING, stage: null }, PIANO] });

    expect(screen.queryByTestId('video-stage')).toBeNull();
  });

  it('picks the video with the row’s button', () => {
    const { props } = list();

    fireEvent.click(screen.getByRole('button', { name: `Add the video ${PIANO.title}` }));

    expect(props.onPick).toHaveBeenCalledWith(PIANO);
  });

  it('offers more videos only where there are more to ask for', () => {
    const onMore = vi.fn();
    const { view, props } = list({ onMore });

    fireEvent.click(screen.getByRole('button', { name: 'More videos' }));
    expect(onMore).toHaveBeenCalledTimes(1);

    view.rerender(<VideoResults {...props} onMore={undefined} />);
    expect(screen.queryByRole('button', { name: 'More videos' })).toBeNull();
  });
});

describe('watching a video before picking it', () => {
  it('plays the video under its row when its picture is pressed', async () => {
    list(onPhone);
    expect(screen.queryByTestId('video-preview')).toBeNull();

    fireEvent.click(pictureOf(SING_KING));

    const preview = await screen.findByRole('group', { name: `Preview of ${SING_KING.title}` });
    expect(rows()[0]).toContainElement(preview);
    await waitFor(() => expect(player()?.options.videoId).toBe(SING_KING.id));
    // YouTube's own controls, to move to the first verse
    expect(player()?.options.playerVars).toMatchObject({ controls: 1, autoplay: 1 });
  });

  it('closes it with the same picture', async () => {
    list(onPhone);
    fireEvent.click(pictureOf(SING_KING));
    await waitFor(() => expect(player()).toBeDefined());
    const made = player();

    const close = screen.getByRole('button', { name: `Close the preview of ${SING_KING.title}` });
    expect(close).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(close);

    expect(screen.queryByTestId('video-preview')).toBeNull();
    expect(made?.destroyed).toBe(true);
    expect(pictureOf(SING_KING)).toHaveAttribute('aria-expanded', 'false');
  });

  it('plays one video at a time', async () => {
    list(onPhone);
    fireEvent.click(pictureOf(SING_KING));
    await waitFor(() => expect(player()?.options.videoId).toBe(SING_KING.id));

    fireEvent.click(pictureOf(PIANO));

    await waitFor(() => expect(player()?.options.videoId).toBe(PIANO.id));
    expect(screen.getAllByTestId('video-preview')).toHaveLength(1);
    expect(FakeYouTubePlayer.instances.filter((made) => !made.destroyed)).toHaveLength(1);
  });

  it('stops when a new search no longer lists the video', async () => {
    const { view, props } = list(onPhone);
    fireEvent.click(pictureOf(SING_KING));
    await waitFor(() => expect(player()).toBeDefined());

    view.rerender(<VideoResults {...props} videos={[PIANO]} />);

    await waitFor(() => expect(screen.queryByTestId('video-preview')).toBeNull());
    expect(player()).toBeUndefined();
  });

  it('keeps playing when more videos are listed around it', async () => {
    const { view, props } = list(onPhone);
    fireEvent.click(pictureOf(PIANO));
    await waitFor(() => expect(player()).toBeDefined());
    const made = player();

    view.rerender(<VideoResults {...props} videos={[LYRICS, SING_KING, PIANO]} />);

    expect(player()).toBe(made);
  });
});

describe('a preview on a guest’s phone', () => {
  it('has its sound, and asks the venue’s server for nothing', async () => {
    list(onPhone);

    fireEvent.click(pictureOf(SING_KING));

    await waitFor(() => expect(player()).toBeDefined());
    expect(player()?.options.playerVars?.mute).toBeUndefined();
    expect(server.calls).toEqual([]);
    expect(screen.queryByText(/without sound/)).toBeNull();
  });

  it('goes straight to YouTube for a video the search said only plays there', async () => {
    list({ ...onPhone, videos: [{ ...SING_KING, stage: 'copy' }, PIANO] });

    fireEvent.click(pictureOf(SING_KING));

    expect(await screen.findByText('YouTube plays this video on its own site only.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Watch it on YouTube' })).toBeInTheDocument();
    // Its player is not tried first
    expect(FakeYouTubePlayer.instances).toHaveLength(0);
  });

  it('plays a video the search said YouTube plays anywhere', async () => {
    list({ ...onPhone, videos: [{ ...SING_KING, stage: 'embed' }] });

    fireEvent.click(pictureOf(SING_KING));

    await waitFor(() => expect(player()?.options.videoId).toBe(SING_KING.id));
  });

  it('points to YouTube for a video that only plays there', async () => {
    list(onPhone);
    fireEvent.click(pictureOf(SING_KING));
    await waitFor(() => expect(player()).toBeDefined());

    act(() => player()?.fail(150));

    expect(await screen.findByText('YouTube plays this video on its own site only.')).toBeVisible();
    const link = screen.getByRole('link', { name: 'Watch it on YouTube' });
    expect(link).toHaveAttribute('href', `https://www.youtube.com/watch?v=${SING_KING.id}`);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    // No copy is asked for: a guest's code does not reach those routes
    expect(server.calls).toEqual([]);
  });
});

describe('a preview on the host screen', () => {
  it('starts without sound, by the player’s own setting', async () => {
    list();

    fireEvent.click(pictureOf(SING_KING));

    await waitFor(() => expect(player()).toBeDefined());
    expect(player()?.options.playerVars).toMatchObject({ mute: 1, controls: 1 });
    // Never through the API: YouTube keeps that for the next player, the stage window's
    act(() => player()?.ready());
    expect(player()?.calls).toEqual([]);
    expect(screen.getByText('It starts without sound, so the room hears nothing.')).toBeVisible();
  });

  it('asks the server itself, whatever the search said of the video', async () => {
    // The search said a copy was needed; it has been fetched since
    server.videos[SING_KING.id] = videoInfo({
      embeddable: false,
      status: 'ready',
      url: `/api/show/videos/${SING_KING.id}/file`,
    });
    list({ videos: [{ ...SING_KING, stage: 'copy' }] });

    fireEvent.click(pictureOf(SING_KING));

    expect(await screen.findByTestId('video-preview-file')).toBeInTheDocument();
  });

  it('plays the server’s copy when there is one', async () => {
    server.videos[SING_KING.id] = videoInfo({
      embeddable: false,
      status: 'ready',
      url: `/api/show/videos/${SING_KING.id}/file`,
    });
    list();

    fireEvent.click(pictureOf(SING_KING));

    const video = (await screen.findByTestId('video-preview-file')) as HTMLVideoElement;
    expect(video).toHaveAttribute('src', `/api/show/videos/${SING_KING.id}/file`);
    expect(video.muted).toBe(true);
    expect(video.controls).toBe(true);
    expect(player()).toBeUndefined();
    expect(server.calls).toEqual([`GET /api/show/videos/${SING_KING.id}`]);
  });

  it('says so when the copy will not play', async () => {
    server.videos[SING_KING.id] = videoInfo({
      embeddable: false,
      status: 'ready',
      url: `/api/show/videos/${SING_KING.id}/file`,
    });
    list();
    fireEvent.click(pictureOf(SING_KING));

    fireEvent.error(await screen.findByTestId('video-preview-file'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This video could not be played here.'
    );
    expect(screen.queryByTestId('video-preview-file')).toBeNull();
  });

  it('fetches a copy of a video YouTube will not play here, and plays that', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.videos[SING_KING.id] = videoInfo({ embeddable: false });
    list();

    fireEvent.click(pictureOf(SING_KING));

    expect(await screen.findByText('Fetching a copy to play here, 10%')).toBeVisible();
    expect(server.calls).toContain(`POST /api/show/videos/${SING_KING.id}/fetch`);
    expect(player()).toBeUndefined();

    server.videos[SING_KING.id] = videoInfo({
      embeddable: false,
      status: 'ready',
      url: `/api/show/videos/${SING_KING.id}/file`,
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(COPY_POLL_MS);
    });

    expect(await screen.findByTestId('video-preview-file')).toBeInTheDocument();
  });

  it('turns to the copy when YouTube’s player refuses the video after all', async () => {
    // YouTube said it could be embedded, and its player says otherwise (it does for
    // music on a page served from localhost)
    server.onFetch = { status: 'ready', url: `/api/show/videos/${SING_KING.id}/file` };
    list();
    fireEvent.click(pictureOf(SING_KING));
    await waitFor(() => expect(player()).toBeDefined());

    act(() => player()?.fail(150));

    expect(await screen.findByTestId('video-preview-file')).toBeInTheDocument();
    expect(server.calls).toContain(`POST /api/show/videos/${SING_KING.id}/fetch`);
  });

  it('says so when a video cannot be copied either', async () => {
    server.videos[SING_KING.id] = videoInfo({ embeddable: false });
    server.onFetch = {
      status: 'failed',
      error: 'That video could not be downloaded. Pick another upload of the song.',
    };
    list();

    fireEvent.click(pictureOf(SING_KING));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'That video could not be downloaded. Pick another upload of the song.'
    );
    expect(within(alert).getByRole('link', { name: 'Watch it on YouTube' })).toBeInTheDocument();
  });

  it('says a video cannot play on the stage where the server keeps no copies', async () => {
    server.videos[SING_KING.id] = videoInfo({ embeddable: false, downloads: false });
    list();

    fireEvent.click(pictureOf(SING_KING));

    expect(
      await screen.findByText(
        'YouTube plays this video on its own site only, so it cannot play on the stage. Pick another.'
      )
    ).toBeVisible();
    expect(server.calls).toEqual([`GET /api/show/videos/${SING_KING.id}`]);
  });

  it('says the same when YouTube’s player refuses a video there', async () => {
    server.videos[SING_KING.id] = videoInfo({ downloads: false });
    list();
    fireEvent.click(pictureOf(SING_KING));
    await waitFor(() => expect(player()).toBeDefined());

    act(() => player()?.fail(101));

    expect(
      await screen.findByText(/so it cannot play on the stage\. Pick another\./)
    ).toBeVisible();
    expect(server.calls).toEqual([`GET /api/show/videos/${SING_KING.id}`]);
  });

  it('tries YouTube’s player when the server does not answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 }))
    );
    list();

    fireEvent.click(pictureOf(SING_KING));

    await waitFor(() => expect(player()?.options.videoId).toBe(SING_KING.id));
  });

  it('stops asking about a copy once the preview is closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.videos[SING_KING.id] = videoInfo({ embeddable: false });
    list();
    fireEvent.click(pictureOf(SING_KING));
    await screen.findByText('Fetching a copy to play here, 10%');

    fireEvent.click(
      screen.getByRole('button', { name: `Close the preview of ${SING_KING.title}` })
    );
    const asked = server.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(COPY_POLL_MS * 3);
    });

    expect(server.calls).toHaveLength(asked);
  });
});

describe('what a search answered', () => {
  it('is read as videos, leaving out what is not one', () => {
    const videos = asVideoResults({
      results: [
        { ...SING_KING, extra: 'ignored' },
        { id: 'short', title: 'Not a video id' },
        { id: 'aaaaaaaaaaa', title: '' },
        null,
        { id: 'bbbbbbbbbbb', title: 'Bare' },
      ],
    });

    expect(videos).toEqual([
      { ...SING_KING, stage: null },
      {
        id: 'bbbbbbbbbbb',
        title: 'Bare',
        artist: '',
        duration: null,
        thumbnail: null,
        views: null,
        karaoke: true,
        notes: [],
        stage: null,
      },
    ]);
    expect(asVideoResults(null)).toEqual([]);
    expect(asVideoResults({ results: 'no' })).toEqual([]);
  });

  it('keeps how a video would reach the stage, and nothing it does not know', () => {
    const stages = asVideoResults({
      results: [
        { ...SING_KING, stage: 'copy' },
        { ...PIANO, stage: 'embed' },
        { ...LYRICS, stage: 'tomorrow' },
      ],
    }).map((video) => video.stage);

    expect(stages).toEqual(['copy', 'embed', null]);
  });

  it('says only what stands between a video and the stage', () => {
    expect(stageNote('copy', true)).toEqual({ text: 'Needs a copy first', stops: false });
    expect(stageNote('copy', false)).toBeNull();
    expect(stageNote('never', true)).toEqual({ text: 'Cannot play here', stops: true });
    expect(stageNote('never', false)).toEqual({ text: 'Cannot play here', stops: true });
    for (const plays of ['embed', 'copied', null, undefined] as const) {
      expect(stageNote(plays, true)).toBeNull();
    }
  });

  it('knows whether YouTube’s own player would play a video', () => {
    expect(embedsOnYouTube('embed')).toBe(true);
    expect(embedsOnYouTube('copied')).toBe(false);
    expect(embedsOnYouTube('copy')).toBe(false);
    expect(embedsOnYouTube('never')).toBe(false);
    expect(embedsOnYouTube(null)).toBeNull();
    expect(embedsOnYouTube(undefined)).toBeNull();
  });

  it('counts views in a few characters', () => {
    expect(formatViews(49606419)).toBe('49.6M views');
    expect(formatViews(217084)).toBe('217.1K views');
    expect(formatViews(1)).toBe('1 view');
    expect(formatViews(0)).toBe('0 views');
  });

  it('lists the facts that are known', () => {
    expect(videoFacts(SING_KING)).toBe('Sing King · 4:16 · 49.6M views');
    expect(videoFacts({ ...SING_KING, artist: '', views: null })).toBe('4:16');
    expect(videoFacts(LYRICS)).toBe('');
  });
});
