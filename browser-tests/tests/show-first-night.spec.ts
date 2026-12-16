/**
 * What a host meets on a first night when something is slow or refused, in a real browser:
 * a server that answers late while the host screen opens, and a video whose copy the server
 * will not start.
 *
 * Both used to end in a state with no way out and no words: no sign-up by phone for the
 * rest of the night, and "Fetching a copy" over a bar that never moved. The slow answers
 * and the refusals are made here (`page.route`); the songs are the demo library's.
 */

import type { Page } from '@playwright/test';
import { SONG } from './support/servers';
import { expect, ownRoom, showAt, test } from './support/fixtures';

// WebKit does not hand a page's requests to `route` while the service worker controls it
test.use({ serviceWorkers: 'block' });

const showTime = (page: Page): Promise<number> =>
  page.getByTestId('show-audio').evaluate((audio: HTMLAudioElement) => audio.currentTime);

test('a slow first answer costs the night neither its phone sign-up nor the song on stage', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const room = ownRoom();
  // Every request about the show waits four seconds: longer than the host screen waits
  // for the server before it opens on this browser's own copy
  let slow = true;
  await page.route('**/api/show/**', async (route) => {
    if (slow) await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.continue().catch(() => undefined);
  });

  await page.goto(showAt(room));

  // It opens anyway, and says why sign-up by phone is not there
  await expect(page.getByRole('heading', { name: 'Add a singer' })).toBeVisible();
  await expect(page.getByTestId('show-no-server')).toContainText('The server has not answered');
  await expect(page.getByTestId('show-signup-panel')).toHaveCount(0);

  // The host carries on: a singer, whose song starts
  await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: `Add the song ${SONG.title}` }).click();
  await page.getByRole('button', { name: 'Start the song' }).click();
  await expect.poll(() => showTime(page), { timeout: 15_000 }).toBeGreaterThan(1);
  const before = await showTime(page);

  // The server answers again
  slow = false;

  await expect(page.getByTestId('show-signup-panel')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('show-no-server')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stats' })).toBeVisible();
  // The host screen was not mounted anew to take the answer: the song went on
  await expect(page.getByRole('region', { name: 'Now singing' })).toContainText('Dana');
  expect(await showTime(page)).toBeGreaterThan(before);
  // And the server now holds the night as this screen has it
  await expect
    .poll(
      async () => {
        const night = (await (await page.request.get(`/api/show/night?room=${room}`)).json()) as {
          queue: { singer: string; status: string }[];
          host_on: boolean;
        };
        return [night.host_on, night.queue.map((entry) => `${entry.singer} ${entry.status}`)];
      },
      { timeout: 15_000 }
    )
    .toEqual([true, ['Dana playing']]);

  // Sign-up by phone can be opened like on any night
  await page.getByRole('switch', { name: /Take sign-ups by phone/ }).click();
  await expect(page.getByTestId('show-signup-panel').getByRole('img')).toBeVisible();
});

test.describe('a video whose copy the server will not start', () => {
  // The refusals are the test's own
  test.use({ expectedProblems: /\b507\b/ });

  const VIDEO = 'WHayJZ3eMcE';
  const TITLE = 'ABBA - Dancing Queen (Karaoke Version)';

  test('says so, asks again on Try again, and offers another video while a copy is fetched', async ({
    page,
  }) => {
    // What the server says of the video: its uploader keeps it to youtube.com
    const info = {
      embeddable: false,
      title: TITLE,
      channel: 'Sing King',
      status: 'none',
      progress: 0,
      url: null,
      error: null,
      downloads: true,
      here: null,
    };
    let refuse = true;
    let asked = 0;
    await page.route('**/api/show/videos/search', (route) =>
      route.fulfill({
        json: {
          results: [
            {
              id: VIDEO,
              title: TITLE,
              artist: 'Sing King',
              duration: 256,
              thumbnail: null,
              views: 49606419,
              karaoke: true,
              notes: [],
              stage: 'copy',
            },
          ],
        },
      })
    );
    await page.route(`**/api/show/videos/${VIDEO}`, (route) => route.fulfill({ json: info }));
    await page.route(`**/api/show/videos/${VIDEO}/fetch`, (route) => {
      asked += 1;
      return refuse
        ? route.fulfill({ status: 507, json: { detail: 'Not enough free disk space.' } })
        : route.fulfill({ json: { ...info, status: 'fetching', progress: 5 } });
    });
    await page.goto(showAt());

    await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
    await page.getByLabel('Song, artist or a YouTube link').fill('dancing queen');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: `Add the video ${TITLE}` }).click();

    // The row does not say a copy is on its way when the server refused to start one
    const row = page.getByTestId('show-queue-row');
    await expect(row).toContainText('Cannot be played. Pick another video');
    await expect(row).not.toContainText('Fetching a copy');
    expect(asked).toBe(1);

    // With the singer called up, the host is told in a host's words, and can ask again
    await page.getByRole('button', { name: 'Start the song' }).click();
    const now = page.getByRole('region', { name: 'Now singing' });
    await expect(now.getByRole('alert')).toContainText('This server is out of room');
    await expect.poll(() => asked).toBe(2);
    await now.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => asked).toBe(3);
    await expect(now.getByRole('alert')).toContainText('This server is out of room');

    // The server takes the request now: a copy is on its way, and waiting is not the only choice
    refuse = false;
    await now.getByRole('button', { name: 'Try again' }).click();
    await expect(now).toContainText('the server is fetching a copy');
    await expect(now.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await now.getByRole('button', { name: 'Pick another video' }).click();
    await expect(page.getByRole('dialog')).toContainText('Dana keeps their place');
  });
});
