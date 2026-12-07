/**
 * Karaoke roulette, with two real windows: a singer lets the wheel pick, nobody is told the
 * song (not the host screen, not the room's TV) until the host spins the wheel, and the TV's
 * reel stops on it.
 *
 * The draw asks YouTube for a karaoke video about every other time, so it is answered here
 * with a song of the demo library. The reel itself is not stubbed: it turns for its six
 * seconds, as a room would see it.
 */

import type { Page } from '@playwright/test';
import { violations } from './support/axe';
import { SONG } from './support/servers';
import { expect, showAt, sidewaysOverflow, test } from './support/fixtures';

// WebKit does not hand a page's requests to `route` while the service worker controls it
test.use({ serviceWorkers: 'block' });

const OTHERS = [
  { title: 'Dancing Queen', artist: 'ABBA' },
  { title: 'Mr. Brightside', artist: 'The Killers' },
  { title: 'Valerie', artist: 'Amy Winehouse' },
  { title: 'Wonderwall', artist: 'Oasis' },
];

/** The wheel draws the demo library's song; what the host screen asked it is kept. */
async function wheelDraws(page: Page): Promise<Record<string, unknown>[]> {
  const asked: Record<string, unknown>[] = [];
  await page.route('**/api/show/roulette', async (route) => {
    asked.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      json: {
        key: `library:${SONG.id}`,
        song: { title: SONG.title, artist: SONG.artist },
        source: {
          kind: 'library',
          projectId: SONG.id,
          title: SONG.title,
          artist: SONG.artist,
          duration: SONG.seconds,
          thumbnail: null,
        },
        reel: OTHERS,
      },
    });
  });
  return asked;
}

async function letTheWheelPick(page: Page, singer: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Singer' }).fill(singer);
  await page.getByRole('tab', { name: 'Roulette' }).click();
  await page.getByRole('button', { name: 'Let the wheel pick' }).click();
}

test('the wheel picks a song, and the room learns it when the host spins @everywhere', async ({
  page,
}) => {
  const asked = await wheelDraws(page);
  await page.goto(showAt());

  await letTheWheelPick(page, 'Dana');

  // Nobody is told the song: not the queue, not the card of who is up
  const call = page.getByTestId('show-roulette-call');
  await expect(call).toContainText('Dana');
  await expect(call).toContainText('Karaoke roulette');
  const queue = page.getByRole('region', { name: /^Queue/ });
  await expect(queue.getByRole('listitem')).toHaveCount(1);
  await expect(queue).toContainText('Karaoke roulette');
  await expect(page.getByRole('main')).not.toContainText(SONG.title);
  expect(asked).toHaveLength(1);
  expect(asked[0].exclude).toEqual([]);

  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;
  await expect(tv.getByTestId('stage-up-next')).toContainText('Dana');
  await expect(tv.getByTestId('stage-up-next')).toContainText('Karaoke roulette');
  await expect(tv.getByTestId('stage-up-next')).not.toContainText(SONG.title);

  await call.getByRole('button', { name: 'Spin the wheel' }).click();

  // The wheel is on the TV, turning, and has not stopped yet
  const wheel = tv.getByTestId('stage-roulette');
  await expect(wheel).toContainText('Dana');
  await expect(wheel.getByTestId('roulette-reel')).not.toHaveAttribute('data-landed', 'true');
  await expect(call.getByRole('button', { name: 'Start the song' })).toHaveCount(0);

  // It stops on the song, in the middle of the reel, and both screens name it
  await expect(wheel.getByTestId('roulette-reel')).toHaveAttribute('data-landed', 'true', {
    timeout: 10_000,
  });
  const stoppedOn = wheel.locator('[data-stopped-on]');
  await expect(stoppedOn).toContainText(SONG.title);
  await expect(stoppedOn).toBeInViewport({ ratio: 1 });
  const reel = await wheel.getByTestId('roulette-reel').boundingBox();
  const row = await stoppedOn.boundingBox();
  expect(reel && row && Math.abs(row.y + row.height / 2 - (reel.y + reel.height / 2))).toBeLessThan(
    2
  );
  await expect(call).toContainText(SONG.title);
  await expect(queue).toContainText(SONG.title);
  expect(await sidewaysOverflow(tv)).toBe(0);

  await call.getByRole('button', { name: 'Start the song' }).click();

  await expect(page.getByRole('region', { name: 'Now singing' })).toContainText(SONG.title);
  await expect(tv.getByTestId('stage-frame')).toBeVisible();
  await expect(tv.getByTestId('stage-roulette')).toHaveCount(0);
});

test('a song the wheel drew stays untold over a reload, and is not drawn twice', async ({
  page,
}) => {
  const asked = await wheelDraws(page);
  await page.goto(showAt());
  await letTheWheelPick(page, 'Dana');
  await expect(page.getByTestId('show-roulette-call')).toContainText('Karaoke roulette');

  await page.reload();

  await expect(page.getByTestId('show-roulette-call')).toContainText('Dana');
  await expect(page.getByRole('main')).not.toContainText(SONG.title);

  // The next draw is told what the queue holds
  await letTheWheelPick(page, 'Lee');
  await expect(page.getByRole('region', { name: /^Queue/ }).getByRole('listitem')).toHaveCount(2);
  expect(asked).toHaveLength(2);
  expect(asked[1].exclude).toEqual([`library:${SONG.id}`]);
});

test('the host says what the wheel holds, and the night keeps it @everywhere', async ({ page }) => {
  const asked = await wheelDraws(page);
  await page.goto(showAt());
  await page.getByRole('tab', { name: 'Roulette' }).click();
  const holds = page.getByRole('radiogroup', { name: 'The wheel holds' });
  // Karaoke videos alone, until the host says otherwise
  await expect(holds.getByRole('radio', { name: 'Karaoke videos' })).toBeChecked();

  // Saved with the night before the page goes: the server's copy is what a reload opens with
  const saved = page.waitForResponse(
    (res) =>
      res.url().includes('/api/show/night') &&
      res.request().method() === 'PUT' &&
      (res.request().postDataJSON() as { wheel?: string }).wheel === 'library'
  );
  await holds.getByRole('radio', { name: 'Library' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Roulette' })).toContainText(
    'The wheel picks the song: one from the library.'
  );
  expect((await saved).ok()).toBe(true);
  expect(await sidewaysOverflow(page)).toBe(0);

  await page.reload();
  await page.getByRole('tab', { name: 'Roulette' }).click();
  await expect(holds.getByRole('radio', { name: 'Library' })).toBeChecked();

  await letTheWheelPick(page, 'Dana');
  await expect(page.getByTestId('show-roulette-call')).toContainText('Karaoke roulette');
  expect(asked).toHaveLength(1);
  expect(asked[0].wheel).toBe('library');
});

test.describe('where motion is reduced', () => {
  test.use({ reducedMotion: 'reduce' });

  // Without the tag, so in Chromium alone: axe looks from the page's own world, and
  // Playwright's Firefox crashes a page whose `aria-labelledby` names were read from there
  // after a locator read them (README.md, "Writing one")
  test('the wheel passes the accessibility checks, untold and told', async ({ page }) => {
    await wheelDraws(page);
    await page.goto(showAt());
    await letTheWheelPick(page, 'Dana');
    const call = page.getByTestId('show-roulette-call');
    await expect(call).toContainText('Karaoke roulette');
    expect(await violations(page)).toEqual([]);

    const opening = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Open stage window' }).click();
    const tv = await opening;
    await call.getByRole('button', { name: 'Spin the wheel' }).click();
    await expect(tv.locator('[data-stopped-on]')).toContainText(SONG.title);
    await expect(call.getByRole('button', { name: 'Spin again' })).toBeVisible();

    expect(await violations(page)).toEqual([]);
    expect(await violations(tv)).toEqual([]);
  });

  test('no reel turns: the TV names the song after a moment', async ({ page }) => {
    await wheelDraws(page);
    await page.goto(showAt());
    await letTheWheelPick(page, 'Dana');
    const opening = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Open stage window' }).click();
    const tv = await opening;
    await expect(tv.getByTestId('stage-up-next')).toContainText('Karaoke roulette');

    await page.getByRole('button', { name: 'Spin the wheel' }).click();

    const reel = tv.getByTestId('roulette-reel');
    await expect(reel).toHaveAttribute('data-landed', 'true', { timeout: 5_000 });
    await expect(tv.locator('[data-stopped-on]')).toContainText(SONG.title);
    await expect(tv.locator('[data-stopped-on]')).toBeInViewport({ ratio: 1 });
  });
});
