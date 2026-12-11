/**
 * A guest's phone on the sign-up page (`/?join=CODE`), where a real browser is needed to
 * see it: what is on the screen after a press, and where the keyboard is. The path a guest
 * takes through a night (signing up, the line, the setlist) is in `show-night.spec.ts`.
 */

import type { Browser, Page } from '@playwright/test';
import { OPEN } from './support/servers';
import { expect, ownRoom, showAt, test } from './support/fixtures';

const PHONE = { width: 390, height: 780 };

/** A host screen with sign-up open, and a phone of its own on the venue's sign-up page. */
async function hostAndGuest(browser: Browser, host: Page): Promise<Page> {
  await host.goto(showAt(ownRoom()));
  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  const code = host.getByTestId('show-signup-qr');
  await expect(code).toBeVisible();
  const address = (await code.getAttribute('data-qr-value')) as string;
  const pocket = await browser.newContext({ baseURL: OPEN.url, viewport: PHONE });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeVisible();
  return guest;
}

/** The venue has made a long list of songs: the last of them is far down the page. */
async function withManySongs(guest: Page): Promise<void> {
  await guest.route('**/api/show/songs', (route) =>
    route.fulfill({
      json: {
        songs: Array.from({ length: 40 }, (_, index) => ({
          id: `song${index + 1}`,
          title: `Song number ${index + 1}`,
          artist: 'The Midnight Static',
          duration: 62,
        })),
      },
    })
  );
}

/** And a long line is waiting, which the page lists under the songs. */
async function withALongLine(guest: Page): Promise<void> {
  await guest.route('**/api/show/line?*', async (route) => {
    const answer = await route.fetch();
    const line = (await answer.json()) as Record<string, unknown>;
    const waiting = Array.from({ length: 40 }, (_, index) => ({
      singer: `Singer ${index + 1}`,
      title: `Their song ${index + 1}`,
      yours: false,
    }));
    await route.fulfill({ response: answer, json: { ...line, waiting } });
  });
}

test('the confirm of a song picked far down a long list is on the screen', async ({
  page: host,
  browser,
}) => {
  const guest = await hostAndGuest(browser, host);
  await withManySongs(guest);
  // With a long line under it the page stays long once the list has gone, so nothing
  // brings the confirm back by itself
  await withALongLine(guest);
  await guest.reload();
  await expect(guest.getByTestId('join-line').getByRole('listitem')).toHaveCount(40);
  await guest.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await guest.getByRole('tab', { name: 'Songs made here' }).click();
  const last = guest.getByRole('button', { name: 'Pick the song Song number 40' });
  await last.scrollIntoViewIfNeeded();
  expect(await guest.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

  await last.click();

  // The list is gone and the page is short again: the confirm is where the guest looks
  const confirm = guest.getByTestId('join-picked');
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await expect(confirm.getByText('Song number 40')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Sign up as Dana' })).toBeInViewport({ ratio: 1 });
  // And the keyboard is there too: one Tab reaches the button
  await guest.keyboard.press('Tab');
  await expect(guest.getByRole('button', { name: 'Sign up as Dana' })).toBeFocused();

  await guest.context().close();
});
