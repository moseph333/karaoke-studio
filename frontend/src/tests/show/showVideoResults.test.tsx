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
import { YT_STATE } from '../../utils/youtube';
import { VideoResults, type VideoResultsProps } from '../../components/show-videos/VideoResults';
import { COPY_POLL_MS, type ShowVideoInfo } from '../../hooks/useShowVideos';
import {
  asHere,
  asVideoResults,
  videoSource,
  embedsOnYouTube,
  formatViews,
  markNote,
  stageNote,
  sungHereNote,
  videoFacts,
  videoSections,
  withMark,
  type ShowVideoRecording,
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

/** The list's videos, in order; a heading among them is a row of the list but not one. */
const rows = () =>
  within(screen.getByTestId('videos'))
    .getAllByRole('listitem')
    .filter((item) => item.hasAttribute('data-video'));
/** What the list shows from top to bottom: each heading, and each video by its id. */
const outline = () =>
  within(screen.getByTestId('videos'))
    .getAllByRole('listitem')
    .map((item) =>
      item.hasAttribute('data-video')
        ? item.getAttribute('data-video')?.slice(0, 2)
        : within(item).getByRole('heading').textContent
    );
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

// The 28th of November 2026, at noon where the test runs
const LAST_SUNG = new Date(2026, 10, 28, 12).getTime() / 1000;
const ON_28_NOV = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(
  new Date(2026, 10, 28, 12)
);

describe('what this studio remembers of a video', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 1, 20));
  });

  it('says how often it was sung to here, and when last', () => {
    list({
      videos: [
        { ...SING_KING, here: { plays: 3, lastPlayed: LAST_SUNG, mark: null } },
        { ...PIANO, here: { plays: 1, lastPlayed: LAST_SUNG, mark: null } },
        LYRICS,
      ],
    });

    const [singKing, piano, lyrics] = rows();
    expect(within(singKing).getByTestId('video-here')).toHaveTextContent(
      `Sung here 3 times, last on ${ON_28_NOV}`
    );
    expect(within(piano).getByTestId('video-here')).toHaveTextContent(
      `Sung here once, on ${ON_28_NOV}`
    );
    expect(within(lyrics).queryByTestId('video-here')).toBeNull();
  });

  it('says on the host screen what the host made of it', () => {
    list({
      videos: [
        { ...SING_KING, here: { plays: 2, lastPlayed: LAST_SUNG, mark: 'like' } },
        { ...PIANO, here: { plays: 0, lastPlayed: null, mark: 'dislike' } },
      ],
    });

    const [singKing, piano] = rows();
    expect(within(singKing).getByTestId('video-here')).toHaveTextContent(
      `Liked here · Sung here twice, last on ${ON_28_NOV}`
    );
    expect(within(piano).getByTestId('video-here')).toHaveTextContent(
      'Disliked here. Guests are not shown it'
    );
  });

  it('tells a guest which one the host likes, and gives them nothing to mark with', () => {
    list({
      ...onPhone,
      videos: [{ ...SING_KING, here: { plays: 0, lastPlayed: null, mark: 'like' } }, PIANO],
    });

    expect(within(rows()[0]).getByTestId('video-here')).toHaveTextContent(
      'The host likes this one'
    );
    expect(screen.queryByRole('button', { name: /^Like the video/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Dislike the video/ })).toBeNull();
  });

  it('likes and dislikes a video from its row on the host screen', () => {
    const onMark = vi.fn();
    list({ onMark, videos: [SING_KING, PIANO] });
    const like = screen.getByRole('button', { name: `Like the video ${SING_KING.title}` });
    const dislike = screen.getByRole('button', { name: `Dislike the video ${SING_KING.title}` });
    expect(like).toHaveAttribute('aria-pressed', 'false');
    expect(dislike).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(like);
    fireEvent.click(dislike);

    expect(onMark.mock.calls).toEqual([
      [SING_KING, 'like'],
      [SING_KING, 'dislike'],
    ]);
  });

  it('shows which mark is on, and takes it off when it is pressed again', () => {
    const onMark = vi.fn();
    const liked = { ...SING_KING, here: { plays: 0, lastPlayed: null, mark: 'like' as const } };
    const disliked = { ...PIANO, here: { plays: 0, lastPlayed: null, mark: 'dislike' as const } };
    list({ onMark, videos: [liked, disliked] });
    const like = screen.getByRole('button', { name: `Like the video ${liked.title}` });
    const dislike = screen.getByRole('button', { name: `Dislike the video ${disliked.title}` });
    expect(like).toHaveAttribute('aria-pressed', 'true');
    expect(dislike).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: `Dislike the video ${liked.title}` })
    ).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(like);
    fireEvent.click(dislike);
    // The other one of a marked video changes its mark
    fireEvent.click(screen.getByRole('button', { name: `Dislike the video ${liked.title}` }));

    expect(onMark.mock.calls).toEqual([
      [liked, null],
      [disliked, null],
      [liked, 'dislike'],
    ]);
  });

  it('words how often a video was sung to', () => {
    const now = new Date(2026, 11, 1);
    const sung = (plays: number, lastPlayed: number | null = LAST_SUNG) =>
      sungHereNote({ plays, lastPlayed, mark: null }, now);

    expect(sung(1)).toBe(`Sung here once, on ${ON_28_NOV}`);
    expect(sung(2)).toBe(`Sung here twice, last on ${ON_28_NOV}`);
    expect(sung(12)).toBe(`Sung here 12 times, last on ${ON_28_NOV}`);
    expect(sung(4, null)).toBe('Sung here 4 times');
    expect(sung(0)).toBeNull();
    expect(sungHereNote(null, now)).toBeNull();
    // Another year is said
    const lastYear = new Date(2025, 2, 9, 12).getTime() / 1000;
    expect(sung(1, lastYear)).toContain('2025');
    expect(sung(1)).not.toContain('2026');
  });

  it('words a host’s verdict for each screen', () => {
    const like = { plays: 0, lastPlayed: null, mark: 'like' as const };
    const dislike = { plays: 0, lastPlayed: null, mark: 'dislike' as const };

    expect(markNote(like, true)).toEqual({ text: 'Liked here', stops: false });
    expect(markNote(like, false)).toEqual({ text: 'The host likes this one', stops: false });
    expect(markNote(dislike, true)?.stops).toBe(true);
    expect(markNote({ plays: 3, lastPlayed: null, mark: null }, true)).toBeNull();
    expect(markNote(null, true)).toBeNull();
  });

  it('reads what the server remembers, and nothing where that is nothing', () => {
    expect(asHere({ plays: 3, last_played: 1764331200, mark: 'like' })).toEqual({
      plays: 3,
      lastPlayed: 1764331200,
      mark: 'like',
    });
    expect(asHere({ plays: 0, last_played: null, mark: 'dislike' })).toEqual({
      plays: 0,
      lastPlayed: null,
      mark: 'dislike',
    });
    expect(asHere({ plays: 0, last_played: null, mark: null })).toBeNull();
    expect(asHere({ plays: 2, mark: 'adore' })).toEqual({ plays: 2, lastPlayed: null, mark: null });
    expect(asHere(null)).toBeNull();
    expect(asHere('liked')).toBeNull();
  });

  it('puts a mark on a video before the server has answered', () => {
    const sung = { plays: 2, lastPlayed: LAST_SUNG, mark: null };

    expect(withMark(null, 'like')).toEqual({ plays: 0, lastPlayed: null, mark: 'like' });
    expect(withMark(sung, 'dislike')).toEqual({ ...sung, mark: 'dislike' });
    expect(withMark({ ...sung, mark: 'like' }, null)).toEqual(sung);
    expect(withMark({ plays: 0, lastPlayed: null, mark: 'like' }, null)).toBeNull();
  });
});

const WHITNEY: ShowVideoRecording = { id: 'whitney', label: 'Whitney Houston', duration: 271 };
const DOLLY: ShowVideoRecording = { id: 'dolly', label: 'Dolly Parton', duration: 177 };
const sung = (id: string, title: string, recording: ShowVideoRecording | null) => ({
  ...SING_KING,
  id: id.padEnd(11, 'x'),
  title,
  recording,
});
const MIXED = [
  sung('w1', 'Whitney Houston - I Will Always Love You (Karaoke Version)', WHITNEY),
  sung('w2', 'I Will Always Love You - Whitney Houston (Piano Karaoke)', WHITNEY),
  sung('d1', 'Dolly Parton - I Will Always Love You (Karaoke Version)', DOLLY),
  sung('x1', 'I Will Always Love You - The Best Little Whorehouse in Texas', null),
];

describe('a song that more than one artist recorded', () => {
  it('lists its videos under the artist each follows, with how long that record is', () => {
    list({ videos: MIXED });

    // The ones whose titles name neither come last
    expect(outline()).toEqual([
      'Whitney Houston',
      'w1',
      'w2',
      'Dolly Parton',
      'd1',
      'Other videos',
      'x1',
    ]);
    const [whitney, dolly, others] = screen.getAllByTestId('video-recording');
    expect(whitney).toHaveTextContent('The record is 4:31 long');
    expect(dolly).toHaveTextContent('The record is 2:57 long');
    expect(others).not.toHaveTextContent('The record is');
    // A heading is a heading, for somebody who moves through the page by them
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3);
  });

  it('heads nothing when every video follows the same record', () => {
    list({ videos: [MIXED[0], MIXED[1], MIXED[3]] });

    expect(screen.queryByTestId('video-recording')).toBeNull();
    // In the order they came
    expect(outline()).toEqual(['w1', 'w2', 'x1']);
  });

  it('keeps a preview open when more videos put its video under a heading', async () => {
    const { view, props } = list({ ...onPhone, videos: [MIXED[0], MIXED[3]] });
    fireEvent.click(pictureOf(MIXED[0]));
    await waitFor(() => expect(player()).toBeDefined());

    const playing = player();

    view.rerender(<VideoResults {...props} videos={MIXED} />);

    expect(screen.getAllByTestId('video-recording')).toHaveLength(3);
    // The same player, not another one started from the top
    expect(player()).toBe(playing);
    expect(playing?.destroyed).toBe(false);
    expect(screen.getByTestId('video-preview')).toBeInTheDocument();
  });

  it('puts each recording’s videos together, in the order its first video comes', () => {
    const sections = videoSections([MIXED[2], MIXED[3], MIXED[0], MIXED[1]]);

    expect(sections.map((section) => [section.label, section.videos.length])).toEqual([
      ['Dolly Parton', 1],
      ['Whitney Houston', 2],
      ['Other videos', 1],
    ]);
    expect(sections[1].duration).toBe(271);
  });

  it('is one unnamed list when there is nothing to tell apart', () => {
    const one = videoSections([MIXED[0], MIXED[3]]);
    expect(one).toEqual([
      { key: 'all', label: null, duration: null, videos: [MIXED[0], MIXED[3]] },
    ]);
    expect(videoSections([SING_KING, PIANO])[0].label).toBeNull();
    expect(videoSections([])).toEqual([{ key: 'all', label: null, duration: null, videos: [] }]);
  });

  it('reads whose recording a video follows from a search’s answer', () => {
    const [named, bare, broken] = asVideoResults({
      results: [
        {
          ...SING_KING,
          recording: {
            id: 'whitney houston|i will always love you',
            artist: 'Whitney Houston',
            title: 'I Will Always Love You',
            duration: 271,
            label: 'Whitney Houston',
          },
        },
        { ...PIANO, recording: { id: 'dolly', artist: 'Dolly Parton', duration: 0 } },
        { ...LYRICS, recording: { label: 'No id' } },
      ],
    });

    expect(named.recording).toEqual({
      id: 'whitney houston|i will always love you',
      label: 'Whitney Houston',
      duration: 271,
      title: 'I Will Always Love You',
      artist: 'Whitney Houston',
    });
    // Headed by the artist where no heading was given; no length where none is known
    expect(bare.recording).toEqual({
      id: 'dolly',
      label: 'Dolly Parton',
      duration: null,
      artist: 'Dolly Parton',
    });
    expect(broken.recording).toBeNull();

    // A queue entry made from a video carries the recording it follows, for the show's
    // stats; one whose recording names no song carries none
    expect(videoSource(named)).toMatchObject({
      kind: 'youtube',
      videoId: SING_KING.id,
      title: SING_KING.title,
      song: 'I Will Always Love You',
      by: 'Whitney Houston',
    });
    expect(videoSource(bare)).not.toHaveProperty('song');
    expect(videoSource(broken)).not.toHaveProperty('by');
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
  it('plays without sound, by the player’s own setting, and has no way to turn it up', async () => {
    list();

    fireEvent.click(pictureOf(SING_KING));

    await waitFor(() => expect(player()).toBeDefined());
    // YouTube's own controls include its volume, which would play into the room: the
    // player is made without them and without its keys
    expect(player()?.options.playerVars).toMatchObject({ mute: 1, controls: 0, disablekb: 1 });
    // Never through the API: YouTube keeps that for the next player, the stage window's
    act(() => player()?.ready());
    expect(player()?.calls).toEqual([]);
    expect(screen.getByText('It plays without sound, so the room hears nothing.')).toBeVisible();
  });

  it('is paused and moved with controls of its own, which have no volume', async () => {
    list();
    fireEvent.click(pictureOf(SING_KING));
    await waitFor(() => expect(player()).toBeDefined());
    const preview = player()!;
    act(() => preview.ready());
    act(() => preview.setState(YT_STATE.playing, 12));

    const controls = within(await screen.findByTestId('video-preview-controls'));
    fireEvent.click(controls.getByRole('button', { name: 'Pause the preview' }));
    expect(preview.calls).toContain('pause');
    act(() => preview.setState(YT_STATE.paused, 12));
    expect(controls.getByRole('button', { name: 'Play the preview' })).toBeVisible();
    expect(controls.getByRole('slider', { name: 'Preview position' })).toBeVisible();
    // Nothing here, and nothing sent to the player, is about its sound
    expect(controls.queryByRole('slider', { name: /volume/i })).toBeNull();
    expect(preview.calls.filter((call) => /mute|volume/i.test(String(call)))).toEqual([]);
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
      { ...SING_KING, stage: null, recording: null, here: null },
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
        recording: null,
        here: null,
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
