/**
 * Losing the connection: the studio says so, keeps its screen, and recovers by itself. An
 * installed studio that is opened with no connection gets the reconnect page.
 */

import { expect, headline, openSong, test } from './support/fixtures';

const LOST = /can't reach the server\. nothing can be saved or loaded/i;

// With the network off, requests fail: that is what these tests are about
// (the studio also logs each request it could not make)
test.use({ expectedProblems: /no answer|console error: Failed to (load|open|fetch)/ });

test('the home screen says when the server cannot be reached, and when it can again', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(headline(page)).toBeVisible();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Refresh' }).click();

  await expect(page.getByText(LOST)).toBeVisible();
  // The screen is kept: the library is still there to read
  await expect(page.getByRole('button', { name: 'Neon Skyline', exact: true })).toBeVisible();

  await context.setOffline(false);

  await expect(page.getByText('Connected again.')).toBeVisible();
  await expect(page.getByText(LOST)).toBeHidden();
});

test('a song that cannot be opened offline says why in plain words', async ({ page, context }) => {
  await page.goto('/');
  await expect(headline(page)).toBeVisible();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Neon Skyline', exact: true }).click();

  await expect(page.getByText(/can't reach the server\. check the connection/i)).toBeVisible();
  await expect(page.getByText(/failed to fetch/i)).toBeHidden();
  await context.setOffline(false);
});

test('the studio keeps an open song on screen while the server is away', async ({
  page,
  context,
}) => {
  await openSong(page);

  await context.setOffline(true);
  // The browser reports the network gone; the studio asks the server before believing it
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));

  await expect(page.getByText(LOST)).toBeVisible();
  await expect(page.getByTestId('stage-frame')).toBeVisible();
  await expect(
    page.getByRole('button', { name: /City lights.*: jump to this line/ })
  ).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('Connected again.')).toBeVisible();
});

test('a stage window never shows the notice', async ({ page, context }) => {
  await page.goto('/?stage=1');
  await expect(page.getByTestId('stage-idle')).toBeVisible();

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.waitForTimeout(1500);

  await expect(page.getByText(LOST)).toBeHidden();
  await context.setOffline(false);
});

test('the installed studio opens on a reconnect page with no connection', async ({
  page,
  context,
}) => {
  await page.goto('/');
  // The service worker that keeps the reconnect page is in place
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.reload();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Can't reach your studio");
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

  // It comes back by itself once the connection returns
  await context.setOffline(false);
  await expect(headline(page)).toBeVisible();
});
