/**
 * A karaoke night: the host screen runs the queue and the stage window is the room's TV.
 * This is the path a venue depends on, with two real windows.
 */

import type { Page } from '@playwright/test';
import { violations } from './support/axe';
import { SONG } from './support/servers';
import { expect, showAt, sidewaysOverflow, test } from './support/fixtures';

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
});

test('what was sung outlasts the night, and a regular’s song is one press away', async ({
  page,
}) => {
  await page.goto(showAt());
  await addSinger(page, 'Dana', 'Harbor Lights');
  await page.getByRole('button', { name: 'Start the song' }).click();
  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  await expect(nowSinging).toContainText('Dana');
  await expect.poll(() => showTime(page)).toBeGreaterThan(0.2);
  await nowSinging.getByRole('button', { name: 'Song is over' }).click();

  // The night joins the list once its first song has ended, and opens on who sang what
  const past = page.getByRole('region', { name: /^Past nights/ });
  const night = past.getByRole('button', { name: /1 song, 1 singer$/ });
  await expect(night).toBeVisible();
  await night.click();
  const songs = page.getByTestId('show-past-night-songs');
  await expect(songs.getByRole('listitem')).toHaveCount(1);
  await expect(songs).toContainText('Dana');
  await expect(songs).toContainText('Harbor Lights');
  expect(await violations(page)).toEqual([]);

  // A new night empties the queue and leaves the history
  await page.getByRole('button', { name: 'Start a new night' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Clear the queue' }).click();
  await expect(page.getByText('Sung tonight')).toBeHidden();
  await expect(past.getByRole('button', { name: /1 song, 1 singer$/ })).toBeVisible();

  // Dana is back another night: her name is known, and her song is there to add again
  const singer = page.getByLabel('Singer', { exact: true });
  await expect(page.getByTestId('show-singer-names').locator('option')).toHaveCount(1);
  await singer.fill('dana');
  const before = page.getByTestId('show-sung-before');
  await expect(before).toContainText('Dana has sung here before');
  await expect(before).toContainText('Harbor Lights');
  expect(await violations(page)).toEqual([]);

  // On a screen as narrow as a phone nothing of it runs off the side
  await page.setViewportSize({ width: 390, height: 780 });
  expect(await sidewaysOverflow(page)).toBe(0);

  await before.getByRole('button', { name: 'Add again: Harbor Lights' }).click();
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('dana');
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Harbor Lights');
  await expect(singer).toHaveValue('');
});

test('the songs a room sings again and again are counted as its most sung', async ({ page }) => {
  await page.goto(showAt());
  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  const mostSung = page.getByRole('region', { name: 'Most sung' });
  const sing = async (singer: string) => {
    // By its label: the field offers the names of those who have sung once there are some
    await page.getByLabel('Singer', { exact: true }).fill(singer);
    await page.getByRole('tab', { name: 'Library' }).click();
    await page.getByRole('button', { name: 'Add the song Harbor Lights' }).click();
    await page.getByRole('button', { name: 'Start the song' }).click();
    await expect(nowSinging).toContainText(singer);
    await nowSinging.getByRole('button', { name: 'Song is over' }).click();
    await expect(page.getByRole('region', { name: 'Nobody is on' })).toBeVisible();
  };

  // A song sung once is not yet one the room sings again and again
  await sing('Dana');
  await expect(page.getByRole('region', { name: /^Past nights/ })).toBeVisible();
  await expect(mostSung).toBeHidden();

  await sing('Lee');
  await expect(mostSung.getByRole('listitem')).toHaveCount(1);
  await expect(mostSung.getByRole('listitem')).toContainText('Harbor Lights');
  await expect(mostSung.getByRole('listitem')).toContainText('Sung twice by 2 singers');
  expect(await violations(page)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 780 });
  expect(await sidewaysOverflow(page)).toBe(0);
});
