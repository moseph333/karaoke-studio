/**
 * A night's theme in real windows: the host picks it, the host screen takes its
 * colours, the TV's card between singers is dressed in it (colours, bulbs, pieces on the
 * move behind the words), a guest's phone wears it, and the song on stage does not.
 *
 * jsdom lays nothing out and runs no animation, so what is checked here is what only a
 * browser knows: the colours as computed, the dressing filling the card and staying under
 * the words, the pieces moving, and resting for somebody who asked for no motion.
 */

import { readFileSync } from 'node:fs';
import type { Browser, Locator, Page } from '@playwright/test';
import { violations } from './support/axe';
import { LOCKED, PASSPHRASES, SONG } from './support/servers';
import { expect, ownRoom, showAt, sidewaysOverflow, test } from './support/fixtures';

/** Every theme's name, from the data the app and the server read. */
const THEME_NAMES: string[] = (
  JSON.parse(
    readFileSync(
      new URL('../../backend/assets/shared/show_themes.json', import.meta.url),
      'utf8'
    )
  ) as { themes: { name: string }[] }
).themes.map((each) => each.name);

/** Christmas's ground, and the app's own. */
const EVERGREEN = 'rgb(7, 24, 15)';
const BLACK = 'rgb(0, 0, 0)';

const ground = (target: Locator): Promise<string> =>
  target.evaluate((element) => getComputedStyle(element).backgroundColor);

const theme = (page: Page) => page.getByRole('combobox', { name: 'Theme of the night' });

async function addSinger(page: Page, singer: string, song: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Singer' }).fill(singer);
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: `Add the song ${song}` }).click();
}

async function openTv(host: Page): Promise<Page> {
  const opening = host.waitForEvent('popup');
  await host.getByRole('button', { name: 'Open stage window' }).click();
  return opening;
}

/** Where a piece is drawn, as the browser has it now. */
const whereabouts = (piece: Locator): Promise<string> =>
  piece.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return `${box.x.toFixed(1)},${box.y.toFixed(1)}`;
  });

test('the host screen takes the theme’s colours and keeps them over a reload @everywhere', async ({
  page,
}) => {
  await page.goto(showAt());
  await expect(theme(page)).toHaveValue('');
  expect(await ground(page.locator('body'))).toBe(BLACK);

  await theme(page).selectOption({ label: 'Christmas' });

  await expect(page.locator('html')).toHaveAttribute('data-show-theme', 'christmas');
  expect(await ground(page.locator('body'))).toBe(EVERGREEN);
  await expect(page.getByTestId('theme-bulbs')).toBeVisible();
  // The strip of bulbs reaches from edge to edge and pushes nothing off the screen
  expect(await sidewaysOverflow(page)).toBe(0);

  await page.reload();

  await expect(theme(page)).toHaveValue('christmas');
  expect(await ground(page.locator('body'))).toBe(EVERGREEN);

  await theme(page).selectOption({ label: 'No theme' });
  await expect(page.locator('html')).not.toHaveAttribute('data-show-theme', /./);
  expect(await ground(page.locator('body'))).toBe(BLACK);
});

test('the TV’s card is dressed in the theme, and the song on stage is not', async ({ page }) => {
  await page.goto(showAt());
  await addSinger(page, 'Dana', SONG.title);
  const tv = await openTv(page);
  const card = tv.getByTestId('stage-up-next');
  await expect(card).toContainText('Dana');
  await expect(tv.getByTestId('card-dressing')).toHaveCount(0);

  await theme(page).selectOption({ label: 'Christmas' });

  await expect(card).toHaveAttribute('data-show-theme', 'christmas');
  expect(await ground(card)).toBe(EVERGREEN);
  // The dressing covers the card, takes no clicks and is drawn under the words
  const dressing = tv.getByTestId('card-dressing');
  const [cardBox, dressingBox] = [await card.boundingBox(), await dressing.boundingBox()];
  expect(dressingBox).toEqual(cardBox);
  const drawn = await dressing.evaluate((element) => {
    const style = getComputedStyle(element);
    return { zIndex: style.zIndex, pointerEvents: style.pointerEvents };
  });
  expect(drawn).toEqual({ zIndex: '-10', pointerEvents: 'none' });
  expect(await card.evaluate((element) => getComputedStyle(element).isolation)).toBe('isolate');
  // Bulbs along the top and the bottom, each a square of the card's own measure
  const bulb = dressing.locator('.ks-bulb').first();
  const bulbBox = await bulb.boundingBox();
  expect(bulbBox?.width).toBeGreaterThan(4);
  expect(bulbBox?.width).toBeCloseTo(bulbBox?.height ?? 0, 1);
  // Snow is falling: a piece is somewhere else a moment later
  const piece = dressing.locator('.ks-piece').first();
  const before = await whereabouts(piece);
  await expect.poll(() => whereabouts(piece)).not.toBe(before);
  // Pieces start and end outside the card, and none of that shows as a scrollbar
  expect(await sidewaysOverflow(tv)).toBe(0);
  expect(await violations(tv)).toEqual([]);

  // The song has its own look: the theme stays off the stage
  await page.getByRole('button', { name: 'Start the song' }).click();
  await expect(tv.getByTestId('stage-frame')).toBeVisible();
  await expect(tv.getByTestId('card-dressing')).toHaveCount(0);

  // Between singers it is back
  await page
    .getByRole('region', { name: 'Now singing' })
    .getByRole('button', { name: 'Song is over' })
    .click();
  await expect(tv.getByTestId('stage-show-idle')).toHaveAttribute('data-show-theme', 'christmas');
  await expect(tv.getByTestId('card-dressing')).toBeVisible();
});

test.describe('for somebody who asked for no motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the pieces rest on the card', async ({ page }) => {
    await page.goto(showAt());
    const tv = await openTv(page);
    await theme(page).selectOption({ label: 'Halloween' });
    const dressing = tv.getByTestId('card-dressing');
    await expect(dressing).toBeVisible();

    const pieces = dressing.locator('.ks-piece');
    const still = await pieces.evaluateAll((elements) =>
      elements.every((element) => element.getAnimations().length === 0)
    );
    expect(still).toBe(true);
    // Scattered over the card, not piled in a corner or left outside it
    const card = await dressing.boundingBox();
    const places = await pieces.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return { x: box.x, y: box.y };
      })
    );
    for (const place of places) {
      expect(place.x).toBeGreaterThanOrEqual(0);
      expect(place.x).toBeLessThanOrEqual(card?.width ?? 0);
      expect(place.y).toBeGreaterThanOrEqual(0);
      expect(place.y).toBeLessThanOrEqual(card?.height ?? 0);
    }
    expect(new Set(places.map((place) => Math.round(place.x))).size).toBeGreaterThan(5);
    const bulbs = await dressing
      .locator('.ks-bulb')
      .evaluateAll((elements) =>
        elements.every((element) => getComputedStyle(element).opacity === '1')
      );
    expect(bulbs).toBe(true);
  });
});

test.describe('each theme on the host screen', () => {
  for (const name of THEME_NAMES) {
    test(`${name} passes axe with a queue`, async ({ page }) => {
      await page.goto(showAt());
      await addSinger(page, 'Dana', SONG.title);
      await expect(page.getByRole('region', { name: 'Up next' })).toBeVisible();

      await theme(page).selectOption({ label: name });
      await expect(page.locator('html')).toHaveAttribute('data-show-theme', /./);

      expect(await violations(page)).toEqual([]);
    });
  }
});

test.describe('a guest’s phone', () => {
  // A guest's page asks with the code alone
  test.use({ baseURL: LOCKED.url, expectedProblems: /\b401\b|\b403\b/ });

  const device = (browser: Browser, options: Parameters<Browser['newContext']>[0] = {}) =>
    browser.newContext({ baseURL: LOCKED.url, ...options });

  test('wears the night’s theme', async ({ browser }) => {
    const bar = await device(browser);
    const host = await bar.newPage();
    await host.goto(showAt(ownRoom()));
    const door = host.getByRole('dialog', { name: 'Run the show' });
    await door.getByRole('textbox', { name: 'Passphrase' }).fill(PASSPHRASES.show);
    await door.getByRole('button', { name: 'Open the host screen' }).click();
    await theme(host).selectOption({ label: 'Christmas' });
    await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
    const code = host.getByTestId('show-signup-qr');
    await expect(code).toBeVisible();
    const address = (await code.getAttribute('data-qr-value')) as string;

    const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
    const guest = await pocket.newPage();
    await guest.goto(address);

    await expect(guest.locator('html')).toHaveAttribute('data-show-theme', 'christmas');
    expect(await ground(guest.locator('body'))).toBe(EVERGREEN);
    await expect(guest.getByTestId('theme-bulbs')).toBeVisible();
    expect(await sidewaysOverflow(guest)).toBe(0);
    expect(await violations(guest)).toEqual([]);

    await bar.close();
    await pocket.close();
  });
});
