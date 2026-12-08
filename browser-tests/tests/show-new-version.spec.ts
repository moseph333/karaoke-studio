/**
 * A night's screens after the server was updated. The host screen and the stage window are
 * two pages loaded apart, so one can be running older code than the other: the stage window
 * says which build it runs, the host screen says when that is an older one and loads it
 * again, and the host screen itself offers a reload when it is the one behind. Only real
 * windows show whether opening the stage window's address again really loads it again.
 */

import { expect, showAt, test } from './support/fixtures';

const stageStatus = (page: import('@playwright/test').Page, words: string) =>
  page.getByRole('status').filter({ hasText: words });

test('a stage window on an older version is said so and loaded again @everywhere', async ({
  page,
  context,
}) => {
  // A stage window from before the update: until it has been loaded again, it tells the
  // host screen another build than the one the server serves
  // (decided when it first speaks: a popup runs this while it is still a blank page)
  await context.addInitScript(() => {
    const post = BroadcastChannel.prototype.postMessage;
    let before: boolean | null = null;
    BroadcastChannel.prototype.postMessage = function (message: unknown) {
      if (before === null) {
        before =
          new URLSearchParams(location.search).has('stage') &&
          !sessionStorage.getItem('loaded-before');
        if (before) sessionStorage.setItem('loaded-before', '1');
      }
      const told =
        before && message && typeof message === 'object' && 'build' in message
          ? { ...message, build: '/assets/index-before.js' }
          : message;
      return post.call(this, told);
    };
  });
  await page.goto(showAt());

  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;
  await expect(stageStatus(page, 'The stage window is on an older version')).toBeVisible();

  const loadedAgain = tv.waitForEvent('load');
  await page.getByRole('button', { name: 'Reload stage window' }).click();
  await loadedAgain;

  // The same window, now on the build this screen runs
  await expect(stageStatus(page, 'The stage window is open')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show stage window' })).toBeVisible();
  expect(context.pages()).toHaveLength(2);
  // And it shows the night again, sent by the host screen when it said hello
  await expect(tv.getByText('Tell the host what you want to sing.')).toBeVisible();
});

test.describe('once the server serves a newer version', () => {
  // The page the host screen reads is answered by the test, which WebKit only allows on a
  // page no service worker controls
  test.use({ serviceWorkers: 'block' });

  test('the host screen offers its reload, and the night is still there after it', async ({
    page,
  }) => {
    await page.goto(showAt());
    await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
    await page.getByRole('tab', { name: 'Library' }).click();
    await page
      .getByRole('button', { name: /^Add the song / })
      .first()
      .click();
    await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Dana');

    // From here on the server's page names another entry script than the one running
    await page.route(
      (url) => url.pathname === '/' && url.search === '',
      async (route) => {
        const response = await route.fetch();
        const html = (await response.text()).replace(
          /\/assets\/index-[^"']+\.js/,
          '/assets/index-newer.js'
        );
        await route.fulfill({ status: 200, contentType: 'text/html', body: html });
      }
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    await expect(
      page.getByText('Karaoke Studio has been updated. Reload this screen to use the new version')
    ).toBeVisible();
    await page.unroute((url) => url.pathname === '/' && url.search === '');
    const loaded = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Reload' }).click();
    await loaded;

    await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Dana');
  });
});
