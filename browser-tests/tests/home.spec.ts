/**
 * The home screen: the first thing a visitor sees, in every browser engine.
 */

import { SONG } from './support/servers';
import { brokenPictures, expect, headline, sidewaysOverflow, test } from './support/fixtures';

test.describe('the home screen @everywhere', () => {
  test('shows the headline, the intake box and the library', async ({ page }) => {
    await page.goto('/');

    await expect(headline(page)).toBeVisible();
    await expect(page.getByRole('textbox', { name: /search for a song or artist/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /my songs 7 songs/i })).toBeVisible();
    await expect(page.getByRole('button', { name: SONG.title, exact: true })).toBeVisible();
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test('puts Run a show on the first screen, where a host finds it, and opens the host screen', async ({
    page,
  }) => {
    await page.goto('/');

    const runShow = page.getByRole('button', { name: 'Run a show' });
    // Whole, without scrolling: it sits under the headline, before the song search
    await expect(runShow).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('region', { name: 'Running karaoke tonight?' })).toBeVisible();

    await runShow.click();

    await expect(page).toHaveURL(/[?&]show=1\b/);
  });

  test('draws every cover as a small picture, none of them broken', async ({ page }) => {
    const covers: { url: string; type: string; bytes: number }[] = [];
    page.on('response', async (response) => {
      if (!/\/api\/project\/[^/]+\/cover/.test(response.url())) return;
      const body = await response.body().catch(() => Buffer.alloc(0));
      covers.push({
        url: response.url(),
        type: response.headers()['content-type'] ?? '',
        bytes: body.length,
      });
    });
    await page.goto('/');

    // Covers load as they come into view
    const pictures = page.getByRole('tabpanel').locator('img');
    await expect(pictures).toHaveCount(6);
    for (const picture of await pictures.all()) {
      await picture.scrollIntoViewIfNeeded();
      await expect(picture).toHaveJSProperty('complete', true);
    }
    await expect.poll(() => covers.length).toBe(6);

    expect(await brokenPictures(page)).toEqual([]);
    for (const cover of covers) {
      expect(cover.type, cover.url).toBe('image/webp');
      expect(cover.bytes, cover.url).toBeLessThan(20_000);
    }
  });

  test('finds a song in the library by its name', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('textbox', { name: 'Search project library' }).fill('harbor');

    await expect(page.getByRole('button', { name: 'Harbor Lights', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: SONG.title, exact: true })).toBeHidden();
  });

  test('opens a song from the library, and Back returns to the library', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('button', { name: SONG.title, exact: true }).click();

    await expect(page.getByRole('heading', { level: 1, name: SONG.title })).toBeVisible();
    await expect(page.getByTestId('stage-frame')).toBeVisible();
    await expect(page).toHaveURL(/[?&]project=demo\b/);

    await page.goBack();

    await expect(headline(page)).toBeVisible();
    await expect(page).not.toHaveURL(/project=/);
  });
});
