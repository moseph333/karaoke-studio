/**
 * A karaoke night: the host screen runs the queue and the stage window is the room's TV.
 * This is the path a venue depends on, with two real windows.
 */

import type { Page } from '@playwright/test';
import { SONG } from './support/servers';
import { expect, showAt, test } from './support/fixtures';

const showTime = (page: Page): Promise<number> =>
  page.getByTestId('show-audio').evaluate((audio: HTMLAudioElement) => audio.currentTime);

async function addSinger(page: Page, singer: string, song: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Singer' }).fill(singer);
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: `Add the song ${song}` }).click();
}

test('the host screen opens with an empty night @everywhere', async ({ page }) => {
  await page.goto(showAt());

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/host screen/i);
  await expect(page.getByRole('region', { name: 'Nobody is on' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'No stage window yet' })).toBeVisible();
});

test('singers queue by turns and the queue survives a reload @everywhere', async ({ page }) => {
  await page.goto(showAt());

  await addSinger(page, 'Dana', SONG.title);
  await addSinger(page, 'Lee', 'Harbor Lights');
  await addSinger(page, 'Dana', 'Ember Hour');

  const queue = page.getByRole('region', { name: /^Queue/ });
  await expect(queue.getByRole('listitem')).toHaveCount(3);
  await expect(queue.getByRole('listitem').nth(0)).toContainText('Dana');
  await expect(queue.getByRole('listitem').nth(1)).toContainText('Lee');
  await expect(queue.getByRole('listitem').nth(2)).toContainText('Ember Hour');

  await page.reload();

  await expect(page.getByRole('region', { name: /^Queue/ }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Dana');
});

test('a night: add a singer, open the TV, start the song, end it', async ({ page }) => {
  await page.goto(showAt());
  await addSinger(page, 'Dana', SONG.title);
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Dana');

  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;
  await expect(
    page.getByRole('status').filter({ hasText: 'The stage window is open' })
  ).toBeVisible();
  // Before the song starts the TV says who is up
  await expect(tv.getByTestId('stage-up-next')).toContainText('Dana');

  await page.getByRole('button', { name: 'Start the song' }).click();

  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  await expect(nowSinging).toContainText('Dana');
  await expect.poll(() => showTime(page)).toBeGreaterThan(0.5);
  // The TV draws the song's stage, and sings the line the host jumps to
  await expect(tv.getByTestId('stage-frame')).toBeVisible();
  await nowSinging.getByRole('slider', { name: 'Song position' }).fill('7');
  await expect.poll(() => showTime(page)).toBeGreaterThan(SONG.firstLineAt + 1);
  await expect(tv.getByTestId('stage-frame')).toContainText(/city/i);
  // The room hears the host's window only
  await expect(tv.locator('audio')).toHaveCount(0);

  await nowSinging.getByRole('button', { name: 'Song is over' }).click();

  await expect(page.getByRole('region', { name: 'Nobody is on' })).toBeVisible();
  await expect(tv.getByTestId('stage-show-idle')).toBeVisible();
  await expect(page.getByText('Sung tonight')).toBeVisible();

  // The room's stats count the song now that its singer has finished it
  await page.getByRole('button', { name: 'Stats' }).click();
  const stats = page.getByRole('dialog', { name: 'Show stats' });
  await expect(stats.getByRole('list', { name: 'The singers who sang most' })).toContainText(
    'Dana'
  );
  await expect(stats.getByRole('list', { name: 'The songs sung most' })).toContainText(SONG.title);
  await expect(stats.getByTestId('show-stats-figures')).toContainText('Songs sung1');
});
