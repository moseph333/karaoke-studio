/**
 * Telling the versions of a song apart in a show's search, as a browser lays it out: the
 * host screen's Add a singer (a column no wider than a phone) and a guest's phone. Each
 * video's whole title is shown, with what its title says about the version, and its picture
 * opens a preview under its row.
 *
 * The search itself asks YouTube, so it is answered here; no video is played either. The
 * previews shown are the ones that say why a video cannot play where it was asked for.
 */

import type { Page } from '@playwright/test';
import { violations } from './support/axe';
import { expect, ownRoom, showAt, sidewaysOverflow, test } from './support/fixtures';

// WebKit does not hand a page's requests to `route` while the service worker controls it
test.use({ serviceWorkers: 'block' });

const video = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id,
  title,
  artist: 'Sing King',
  duration: 256,
  thumbnail: null,
  views: 49606419,
  karaoke: true,
  notes: [],
  ...over,
});

// The search found videos of two songs: each follows the record its title names
const ABBA = { id: 'abba|dancing queen', label: 'Dancing Queen · ABBA', duration: 232 };
const GAGA = {
  id: 'lady gaga and bradley cooper|shallow',
  label: 'Shallow · Lady Gaga & Bradley Cooper',
  duration: 216,
};

// Its uploader keeps it to youtube.com: the venue plays it from a copy
const SING_KING = video('WHayJZ3eMcE', 'ABBA - Dancing Queen (Karaoke Version)', {
  stage: 'copy',
  recording: ABBA,
});
const LONG = video(
  '0ZYQLq6F7K4',
  'Shallow - Lady Gaga, Bradley Cooper | A Star Is Born (Lower Key) Piano Karaoke | Sing2Piano',
  {
    artist: 'Sing2Piano | Piano Karaoke Instrumentals',
    duration: 253,
    views: 2763887,
    notes: ['Lower key', 'Piano'],
    recording: GAGA,
    // Three singers have sung to it here
    here: { plays: 3, last_played: 1764331200, mark: null },
  }
);
const DUET = video('cqWbx8BBSbU', 'Shallow (Bradley Cooper Part Only - Karaoke)', {
  artist: 'Clark On Stage',
  notes: ['One part of a duet'],
  recording: GAGA,
});
const RECORD = video('xFrGuyw1V8s', 'ABBA - Dancing Queen (Official Music Video)', {
  artist: 'ABBA',
  views: 1200000000,
  karaoke: false,
  stage: 'never',
});
const RESULTS = [SING_KING, LONG, DUET, RECORD];

/** The list's videos; the heading of a recording is a row of the list but not one. */
const videoRows = (page: Page, list: string) => page.getByTestId(list).locator('li[data-video]');
/** The recordings the list heads its videos with, top to bottom. */
const headings = (page: Page, list: string) =>
  page.getByTestId(list).getByRole('heading', { level: 3 });

/** The rows' texts that are cut off: a title or a line under it wider than its box. */
const clipped = (page: Page, list: string): Promise<string[]> =>
  page
    .getByTestId(list)
    .evaluate((element) =>
      [...element.querySelectorAll('p')]
        .filter((text) => text.scrollWidth > text.clientWidth + 1)
        .map((text) => text.textContent ?? '')
    );

/** The list's controls a finger would miss: under 44 px either way. */
const smallControls = (page: Page, list: string): Promise<string[]> =>
  page.getByTestId(list).evaluate((element) =>
    [...element.querySelectorAll('button, a')]
      .map((control) => ({ control, box: control.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ control, box }) => `${control.textContent}: ${box.width}x${box.height}`)
  );

test('the host screen lists what tells a song’s videos apart, and previews one', async ({
  page,
}) => {
  await page.route('**/api/show/videos/search', (route) =>
    route.fulfill({ json: { results: RESULTS } })
  );
  // YouTube will not embed this one, and this server keeps no copies
  await page.route(`**/api/show/videos/${SING_KING.id}`, (route) =>
    route.fulfill({
      json: {
        video_id: SING_KING.id,
        embeddable: false,
        title: null,
        channel: null,
        status: 'none',
        progress: 0,
        url: null,
        error: null,
        downloads: false,
      },
    })
  );
  await page.route('**/api/show/videos/*/mark', (route) =>
    route.fulfill({ json: { here: { plays: 0, last_played: null, mark: 'like' } } })
  );
  await page.goto(showAt());
  await page.getByRole('textbox', { name: 'Song, artist or a YouTube link' }).fill('shallow');
  await page.getByRole('button', { name: 'Search' }).click();

  const rows = videoRows(page, 'show-video-results');
  await expect(rows).toHaveCount(4);
  // Recording by recording, the video that names none last
  await expect(headings(page, 'show-video-results')).toHaveText([
    'Dancing Queen · ABBA',
    'Shallow · Lady Gaga & Bradley Cooper',
    'Other videos',
  ]);
  await expect(page.getByTestId('show-video-results')).toContainText('The record is 3:36 long');
  await expect(rows.nth(1)).toContainText(LONG.title);
  await expect(rows.nth(1)).toContainText('4:13 · 2.8M views');
  await expect(rows.nth(1).getByTestId('video-notes')).toHaveText('Lower key · Piano');
  await expect(rows.nth(3)).toContainText('Not called karaoke');
  // What stands between a video and the stage is said before it is picked
  await expect(rows.nth(0).getByTestId('video-stage')).toHaveText('Needs a copy first');
  await expect(rows.nth(1).getByTestId('video-stage')).toBeHidden();
  await expect(rows.nth(3).getByTestId('video-stage')).toHaveText('Cannot play here');
  // What the studio remembers of a video, and the host's verdict on one
  await expect(rows.nth(1).getByTestId('video-here')).toContainText('Sung here 3 times');
  // By its whole name: "Dislike the video …" has these words in it too
  const like = page.getByRole('button', {
    name: `Like the video ${DUET.title}`,
    exact: true,
  });
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(rows.nth(2).getByTestId('video-here')).toHaveText('Liked here');
  // Nothing is cut off, however narrow the column
  expect(await clipped(page, 'show-video-results')).toEqual([]);
  expect(await sidewaysOverflow(page)).toBe(0);

  await page.getByRole('button', { name: `Preview the video ${SING_KING.title}` }).click();

  const preview = page.getByRole('group', { name: `Preview of ${SING_KING.title}` });
  await expect(preview).toContainText('it cannot play on the stage. Pick another.');
  await expect(preview.getByRole('link', { name: 'Watch it on YouTube' })).toHaveAttribute(
    'href',
    `https://www.youtube.com/watch?v=${SING_KING.id}`
  );
  await expect(
    page.getByRole('button', { name: `Close the preview of ${SING_KING.title}` })
  ).toHaveAttribute('aria-expanded', 'true');
  expect(await sidewaysOverflow(page)).toBe(0);
  expect(await violations(page)).toEqual([]);

  // The queue is untouched: watching is not adding
  await expect(page.getByTestId('show-queue')).toBeHidden();
});

test('a guest tells a song’s videos apart on a phone @phone', async ({ page, context }) => {
  // The host has opened sign-up: the venue's code
  const night = await context.request.put('/api/show/night', {
    data: {
      host: 'show-search',
      rev: 0,
      title: 'Friday',
      queue: [],
      signup: { open: true },
      room: ownRoom(),
    },
  });
  const { signup } = (await night.json()) as { signup: { code: string } };
  await context.route('**/api/show/search', (route) =>
    route.fulfill({ json: { results: RESULTS } })
  );
  // YouTube's player, as it answers for a video its uploader keeps to youtube.com
  await context.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.YT = { Player: function (element, options) {
          setTimeout(function () { options.events.onError({ data: 150 }); }, 0);
          this.destroy = function () {};
        } };
        if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();`,
    })
  );
  await page.goto(`/?join=${signup.code}`);
  await page.getByRole('textbox', { name: 'Song or artist' }).fill('shallow');
  await page.getByRole('button', { name: 'Search' }).click();

  const rows = videoRows(page, 'join-videos');
  await expect(rows).toHaveCount(4);
  await expect(headings(page, 'join-videos')).toHaveText([
    'Dancing Queen · ABBA',
    'Shallow · Lady Gaga & Bradley Cooper',
    'Other videos',
  ]);
  await expect(rows.nth(1)).toContainText(LONG.title);
  await expect(rows.nth(2).getByTestId('video-notes')).toHaveText('One part of a duet');
  await expect(rows.nth(3)).toContainText('Not called karaoke');
  // A guest is told what cannot play here, and not how the venue plays the rest
  await expect(rows.nth(3).getByTestId('video-stage')).toHaveText('Cannot play here');
  await expect(rows.nth(0).getByTestId('video-stage')).toBeHidden();
  // A guest reads what the studio remembers and has nothing to mark a video with
  await expect(rows.nth(1).getByTestId('video-here')).toContainText('Sung here 3 times');
  await expect(page.getByRole('button', { name: /^(Like|Dislike) the video/ })).toHaveCount(0);
  expect(await clipped(page, 'join-videos')).toEqual([]);
  expect(await smallControls(page, 'join-videos')).toEqual([]);
  expect(await sidewaysOverflow(page)).toBe(0);

  await page.getByRole('button', { name: `Preview the video ${LONG.title}` }).click();

  const preview = page.getByRole('group', { name: `Preview of ${LONG.title}` });
  await expect(preview).toContainText('YouTube plays this video on its own site only.');
  await expect(preview.getByRole('link', { name: 'Watch it on YouTube' })).toBeVisible();
  expect(await smallControls(page, 'join-videos')).toEqual([]);
  expect(await sidewaysOverflow(page)).toBe(0);
  expect(await violations(page)).toEqual([]);

  // The video can still be picked: the venue may play it from a copy
  await page.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await page.getByRole('button', { name: `Pick the video ${LONG.title}` }).click();
  await expect(page.getByTestId('join-picked')).toContainText(LONG.title);
});

test('the host picks another video for a singer whose video cannot be played', async ({ page }) => {
  await page.route('**/api/show/videos/search', (route) =>
    route.fulfill({ json: { results: RESULTS } })
  );
  // YouTube will not embed the first one, and this server keeps no copies: it cannot play.
  // The others play in YouTube's own player
  await page.route(/\/api\/show\/videos\/[A-Za-z0-9_-]{11}$/, (route) => {
    const id = route.request().url().split('/').pop();
    return route.fulfill({
      json: {
        video_id: id,
        embeddable: id !== SING_KING.id,
        title: null,
        channel: null,
        status: 'none',
        progress: 0,
        url: null,
        error: null,
        downloads: false,
      },
    });
  });
  await page.goto(showAt());
  await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
  await page.getByRole('textbox', { name: 'Song, artist or a YouTube link' }).fill('dancing queen');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('button', { name: `Add the video ${SING_KING.title}` }).click();

  // The row says what is wrong and offers what it asks for
  const pick = page.getByRole('button', { name: 'Pick another video for Dana' });
  await expect(pick).toBeVisible();
  await expect(page.getByText('Only plays on YouTube itself. Pick another video')).toBeVisible();
  await pick.click();

  const dialog = page.getByRole('dialog', { name: 'Pick another video' });
  await expect(dialog).toBeVisible();
  // The song's words are filled in and looked up at once; the one that cannot play is left out
  await expect(dialog.getByRole('textbox')).not.toHaveValue('');
  await expect(dialog.getByTestId('show-pick-video-said')).toHaveText('3 videos to pick from');
  await expect(
    dialog.getByRole('button', { name: `Pick the video ${SING_KING.title}` })
  ).toHaveCount(0);
  expect(await sidewaysOverflow(page)).toBe(0);
  expect(await violations(page)).toEqual([]);

  await dialog.getByRole('button', { name: `Pick the video ${DUET.title}` }).click();

  // Dana keeps her place and sings to the video picked; the warning is gone with the old one
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Dana now sings to “${DUET.title}”`)).toBeVisible();
  await expect(pick).toHaveCount(0);
  await expect(page.getByText('Only plays on YouTube itself. Pick another video')).toHaveCount(0);
  // The keyboard is not left on the page
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
});
