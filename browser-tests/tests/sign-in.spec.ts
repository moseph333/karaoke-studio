/**
 * A studio behind passphrases, as a hosted one is. After signing in, the pictures and the
 * song must load too: a page asks for those by itself, with the cookie, not with the
 * headers the app adds to its own requests.
 */

import type { Page } from '@playwright/test';
import { LOCKED, PASSPHRASES, SONG } from './support/servers';
import { ownRoom, showAt, brokenPictures, expect, player, test } from './support/fixtures';

// Until somebody signs in the studio's requests are answered 401, which is the point
test.use({ baseURL: LOCKED.url, expectedProblems: /\b401\b/ });

async function signInToStudio(page: Page): Promise<void> {
  await page.goto('/');
  const welcome = page.getByRole('dialog', { name: 'Welcome to Karaoke Studio' });
  await welcome.getByRole('textbox', { name: 'Studio passphrase' }).fill(PASSPHRASES.studio);
  await welcome.getByRole('textbox', { name: 'Your nickname' }).fill('Tester');
  await welcome.getByRole('button', { name: 'Enter Studio' }).click();
  await expect(welcome).toBeHidden();
}

/** Signs in to the host screen of a show of this test's own, and answers its room. */
async function signInToShow(page: Page, passphrase: string): Promise<string> {
  const room = ownRoom();
  await page.goto(showAt(room));
  const door = page.getByRole('dialog', { name: 'Run the show' });
  await door.getByRole('textbox', { name: 'Passphrase' }).fill(passphrase);
  await door.getByRole('button', { name: 'Open the host screen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/host screen/i);
  return room;
}

test.describe('the studio passphrase @everywhere', () => {
  test('nothing of the library shows before signing in', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('dialog', { name: 'Welcome to Karaoke Studio' })).toBeVisible();
    await expect(page.getByRole('button', { name: SONG.title, exact: true })).toBeHidden();
    const listing = await page.request.get('/api/projects');
    expect(listing.status()).toBe(401);
  });

  test('opens the library, with covers that load', async ({ page }) => {
    await signInToStudio(page);

    await expect(page.getByRole('button', { name: SONG.title, exact: true })).toBeVisible();
    const cover = page.getByRole('tabpanel').locator('img').first();
    await cover.scrollIntoViewIfNeeded();
    await expect(cover).toHaveJSProperty('complete', true);
    await expect
      .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    expect(await brokenPictures(page)).toEqual([]);
  });

  test('opens a song whose sound and backdrop load', async ({ page }) => {
    await signInToStudio(page);
    await page.getByRole('button', { name: SONG.title, exact: true }).click();

    await expect(page.getByTestId('stage-frame')).toBeVisible();
    await expect
      .poll(() => player(page).evaluate((audio: HTMLAudioElement) => audio.duration))
      .toBeCloseTo(SONG.seconds, 0);
    const backdrop = await page.request.get(
      `/api/project/${SONG.id}/backdrop?aspect=16:9&look=marquee`
    );
    expect(backdrop.status()).toBe(200);
    expect(backdrop.headers()['content-type']).toBe('image/webp');
  });

  test('stays signed in over a reload', async ({ page }) => {
    await signInToStudio(page);
    // The library has arrived: a reload while it is still on its way cancels that request,
    // which the page then logs as one it could not make
    await expect(page.getByRole('button', { name: SONG.title, exact: true })).toBeVisible();
    await page.reload();

    await expect(page.getByRole('button', { name: SONG.title, exact: true })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Welcome to Karaoke Studio' })).toBeHidden();
  });
});

test.describe('the show passphrase', () => {
  // A venue's sign-in is refused everything but the show, with 403
  test.use({ expectedProblems: /\b401\b|\b403\b/ });

  test('opens the host screen and nothing else @everywhere', async ({ page }) => {
    const room = await signInToShow(page, PASSPHRASES.show);

    // No way back to the songs for a venue, and the app's own address is the host screen
    // (of this test's show: the address keeps its room, and names no show)
    await expect(page.getByRole('link', { name: 'Back to the songs' })).toBeHidden();
    await page.goto(`/?room=${room}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/host screen/i);
  });

  test('can read the library but not change it @everywhere', async ({ page }) => {
    await signInToShow(page, PASSPHRASES.show);
    await page.getByRole('tab', { name: 'Library' }).click();
    await expect(page.getByRole('button', { name: `Add the song ${SONG.title}` })).toBeVisible();

    // As the page itself would ask, with the venue's cookie
    const answers = await page.evaluate(async (id) => {
      const status = async (path: string, method: string) =>
        (await fetch(path, { method, credentials: 'include' })).status;
      return {
        list: await status('/api/projects', 'GET'),
        cover: await status(`/api/project/${id}/cover?size=96`, 'GET'),
        remove: await status(`/api/project/${id}`, 'DELETE'),
        edit: await status(`/api/project/${id}/lyrics`, 'POST'),
        settings: await status('/api/admin/settings', 'GET'),
      };
    }, SONG.id);

    expect(answers).toEqual({ list: 200, cover: 200, remove: 403, edit: 403, settings: 403 });
  });

  test('runs a song from the library', async ({ page }) => {
    await signInToShow(page, PASSPHRASES.show);
    await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
    await page.getByRole('tab', { name: 'Library' }).click();
    await page.getByRole('button', { name: `Add the song ${SONG.title}` }).click();
    await page.getByRole('button', { name: 'Start the song' }).click();

    await expect(page.getByRole('region', { name: 'Now singing' })).toContainText('Dana');
    // The song's sound is asked for by the page with the cookie alone
    await expect
      .poll(() =>
        page.getByTestId('show-audio').evaluate((audio: HTMLAudioElement) => audio.currentTime)
      )
      .toBeGreaterThan(0.5);
  });

  test('the studio passphrase does not run a show where the server has a show passphrase', async ({
    page,
  }) => {
    await page.goto(showAt(ownRoom()));
    const door = page.getByRole('dialog', { name: 'Run the show' });
    await expect(door).toContainText('The studio passphrase does not run a show on this server.');
    await door.getByRole('textbox', { name: 'Passphrase' }).fill(PASSPHRASES.studio);
    await door.getByRole('button', { name: 'Open the host screen' }).click();

    await expect(door.getByRole('alert')).toContainText('That is not the show passphrase');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0);
  });

  test('a studio sign-in is asked for the show passphrase, and keeps the way back to the songs', async ({
    page,
  }) => {
    await signInToStudio(page);

    // The host screen asks all the same: a night is the show sign-in's
    await signInToShow(page, PASSPHRASES.show);

    await expect(page.getByRole('link', { name: 'Back to the songs' })).toBeVisible();
    // Signed in to both, the screen is the host and its night is saved
    await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
    await page.getByRole('tab', { name: 'Library' }).click();
    await page.getByRole('button', { name: `Add the song ${SONG.title}` }).click();
    await expect(page.getByTestId('show-queue').getByRole('listitem')).toContainText('Dana');
  });
});
