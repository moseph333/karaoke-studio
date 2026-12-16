/**
 * What a host meets on a first night when something is slow, in a real browser: a server
 * that answers late while the host screen opens.
 *
 * It used to end in a state with no way out and no words: no sign-up by phone for the rest
 * of the night. The slow answers are made here (`page.route`); the song is the demo
 * library's.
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
