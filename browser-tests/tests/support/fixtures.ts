/**
 * `test` for every spec: Playwright's, plus a watch on each window of the test for things
 * that are wrong whatever the test is about. A test fails when a page throws, logs an
 * error, breaks its content security policy, or gets a 4xx/5xx or no answer from the
 * studio, unless it says which of those it expects:
 *
 *   test.use({ expectedProblems: /\b401\b|\b403\b/ });
 */

import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { SONG } from './servers';

interface Fixtures {
  /** The problems this test causes on purpose. One pattern, not a list: Playwright reads a
   *  two-item array given to `test.use` as a value and its options. */
  expectedProblems: RegExp | null;
  problems: string[];
}

// A request the page itself gave up on: leaving a screen, a player reading a file in
// ranges, a preload the browser dropped. Chromium, Firefox and WebKit word it differently
const GAVE_UP =
  /ERR_ABORTED|NS_BINDING_ABORTED|NS_ERROR_ABORT|NS_ERROR_PARSED_DATA_CACHED|cancelled|Load cannot follow/i;

// WebKit words a request the page left behind (a reload, another address) as one that failed
// "access control checks", and reports it as an error of the page. A request to the studio
// itself is to the page's own origin and cannot fail those checks, so that is all it means
const LEFT_BEHIND = /127\.0\.0\.1:\d+\/\S* due to access control checks/;

function watch(context: BrowserContext, problems: string[]): void {
  const origin = (url: string) => {
    try {
      return new URL(url).origin;
    } catch {
      return '';
    }
  };
  const studio = (url: string) => /^http:\/\/127\.0\.0\.1:\d+$/.test(origin(url));
  const path = (url: string) => url.replace(/^http:\/\/127\.0\.0\.1:\d+/, '');

  context.on('weberror', (error) => {
    const { message } = error.error();
    if (!LEFT_BEHIND.test(message)) problems.push(`page error: ${message}`);
  });
  context.on('console', (message) => {
    if (message.type() !== 'error' || LEFT_BEHIND.test(message.text())) return;
    problems.push(`console error: ${message.text()}`);
  });
  context.on('response', (response) => {
    if (response.status() >= 400 && studio(response.url())) {
      problems.push(`${response.status()} ${response.request().method()} ${path(response.url())}`);
    }
  });
  context.on('requestfailed', (request) => {
    const reason = request.failure()?.errorText ?? 'failed';
    if (GAVE_UP.test(reason) || !studio(request.url())) return;
    problems.push(`no answer (${reason}): ${request.method()} ${path(request.url())}`);
  });
}

export const test = base.extend<Fixtures>({
  expectedProblems: [null, { option: true }],
  problems: [
    async ({ context, expectedProblems }, use) => {
      const problems: string[] = [];
      watch(context, problems);
      await use(problems);
      const unexpected = problems.filter((problem) => !expectedProblems?.test(problem));
      expect(unexpected, 'problems the browser reported during the test').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * A show of a test's own. The server keeps a show's night per room, and one screen is its
 * host: tests run side by side against the same studios, so each runs its show in a room
 * nobody else is in.
 */
export const ownRoom = (): string => `t${Math.random().toString(36).slice(2, 10)}`;

/** The address of the host screen of a room (a new room of this test's own by default). */
export const showAt = (room: string = ownRoom()): string => `/?show=1&room=${room}`;

/**
 * Opens one of the host screen's folded sections, by the words of its heading. What a venue
 * sets up once (the house music's list, walk-up songs, do not play, requested songs, the
 * remote, past nights, most sung) starts closed in a browser that has not opened it.
 */
export async function openFold(page: Page, heading: string | RegExp): Promise<void> {
  const fold = page.locator('h2, h3').getByRole('button', { name: heading });
  await expect(fold).toBeVisible();
  if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
}

/**
 * Has the host add each singer who signs up by phone. A room nobody has set up adds
 * sign-ups to the queue by themselves; a test about the host's part in it (the list of
 * sign-ups, Add, Turn away, what a phone is told meanwhile) switches that off, as a venue
 * would. Sign-up must be open: the switch is under its code.
 */
export async function holdSignUps(host: Page): Promise<void> {
  const byThemselves = host.getByRole('switch', {
    name: /Add sign-ups to the queue by themselves/,
  });
  await expect(byThemselves).toBeChecked();
  await byThemselves.click();
  await expect(byThemselves).not.toBeChecked();
}

/** Opens the demo song in the studio and waits for its stage and timeline. */
export async function openSong(page: Page, id: string = SONG.id): Promise<void> {
  await page.goto(`/?project=${id}`);
  await expect(page.getByTestId('stage-frame')).toBeVisible();
  await expect(page.getByTestId('transport-dock')).toBeVisible();
}

/** The song's player: the one `<audio>` element of the page. */
export const player = (page: Page) => page.getByTestId('audio-element');

/** Where the song is, in seconds. */
export const songTime = (page: Page): Promise<number> =>
  player(page).evaluate((audio: HTMLAudioElement) => audio.currentTime);

/** Every picture on the page that has been asked for and did not load. */
export const brokenPictures = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.images]
      .filter((img) => img.complete && img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.src)
  );

/** How far the page can be scrolled sideways, in pixels (0 when nothing sticks out). */
export const sidewaysOverflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** The home screen's headline (its words are drawn twice, once as the sung fill). */
export const headline = (page: Page) =>
  page.getByRole('heading', { level: 1, name: /turn any song into karaoke/i });
