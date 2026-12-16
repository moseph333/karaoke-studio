/**
 * A guest's place in the line, with a host screen and two phones in it: a singer changes
 * their song from the phone and keeps their place, lets the singer behind them go first,
 * and is told roughly how long the wait is once somebody is singing. The host screen does
 * what was asked, says so, and can undo it. Each window is a browser of its own, as each
 * device is.
 */

import type { Browser, BrowserContext, Page } from '@playwright/test';
import { LOCKED, PASSPHRASES } from './support/servers';
import { expect, holdSignUps, ownRoom, showAt, sidewaysOverflow, test } from './support/fixtures';

test.use({ baseURL: LOCKED.url });

const PHONE = { viewport: { width: 390, height: 780 } };
/** What a heartbeat of the host screen and a look of the phone at the line may take. */
const SOON = { timeout: 15_000 };

/** A device of its own: nothing of another browser's sign-in or storage. */
async function device(browser: Browser, options: Parameters<Browser['newContext']>[0] = {}) {
  return browser.newContext({ baseURL: LOCKED.url, ...options });
}

async function openHostScreen(context: BrowserContext, room: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(showAt(room));
  const door = page.getByRole('dialog', { name: 'Run the show' });
  await door.getByRole('textbox', { name: 'Passphrase' }).fill(PASSPHRASES.show);
  await door.getByRole('button', { name: 'Open the host screen' }).click();
  return page;
}

/** Opens sign-up on a host screen whose host adds each singer, and answers the address in
 *  its QR. */
async function openSignUp(host: Page): Promise<string> {
  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  const code = host.getByTestId('show-signup-qr');
  await expect(code).toBeVisible();
  await holdSignUps(host);
  return (await code.getAttribute('data-qr-value')) as string;
}

async function pickVenueSong(guest: Page, song: string): Promise<void> {
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
  await guest.getByRole('textbox', { name: 'Find in the venue’s songs' }).fill(song);
  await guest.getByRole('button', { name: `Pick the song ${song}` }).click();
}

/** A guest on a phone of their own signs up, and the host adds them to the line. The phone
 *  learns of its place with its next look: a test waits for that where it needs it. */
async function inTheLine(
  browser: Browser,
  host: Page,
  address: string,
  name: string,
  song: string
): Promise<{ guest: Page; pocket: BrowserContext }> {
  const pocket = await device(browser, PHONE);
  const guest = await pocket.newPage();
  await guest.goto(address);
  await guest.getByRole('textbox', { name: 'Your name' }).fill(name);
  await pickVenueSong(guest, song);
  await guest.getByRole('button', { name: `Sign up as ${name}` }).click();
  await host.getByRole('button', { name: new RegExp(`^Add ${name} to the queue`) }).click();
  return { guest, pocket };
}

const queueRows = (host: Page) => host.getByTestId('show-queue').getByRole('listitem');

test('a singer changes their song from the phone and keeps their place @everywhere', async ({
  browser,
}) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom());
  const address = await openSignUp(host);
  const dana = await inTheLine(browser, host, address, 'Dana', 'Harbor Lights');
  const { guest } = dana;
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', SOON);

  await guest.getByRole('button', { name: 'Change song: Harbor Lights' }).click();

  // The page's own search picks the new song, under a heading that says what for
  await expect(guest.getByRole('heading', { name: 'Change your song' })).toBeInViewport();
  await expect(guest.getByTestId('join-change-song')).toContainText('instead of “Harbor Lights”');
  await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeHidden();
  expect(await sidewaysOverflow(guest)).toBe(0);
  await pickVenueSong(guest, 'Neon Skyline');
  await guest.getByRole('button', { name: 'Change to this song' }).click();
  await expect(guest.getByTestId('join-changed')).toContainText('Neon Skyline');

  // The host screen changes the song where it stands and says so; the phone has it too
  await expect(host.getByText('Dana changed their song to “Neon Skyline”')).toBeVisible(SOON);
  await expect(queueRows(host).first()).toContainText('Dana');
  await expect(queueRows(host).first()).toContainText('Neon Skyline');
  const own = guest.getByTestId('join-own-songs');
  await expect(own).toContainText('Neon Skyline · next to sing', SOON);
  await expect(guest.getByTestId('join-changing')).toBeHidden(SOON);
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.');
  expect(await sidewaysOverflow(guest)).toBe(0);

  // The host can put the old song back: the phone is shown that one again
  await host.getByRole('button', { name: 'Undo' }).click();
  await expect(queueRows(host).first()).toContainText('Harbor Lights');
  await expect(own).toContainText('Harbor Lights · next to sing', SOON);

  await dana.pocket.close();
  await bar.close();
});

test('a singer who is not ready lets the one behind them go first @everywhere', async ({
  browser,
}) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom());
  const address = await openSignUp(host);
  const dana = await inTheLine(browser, host, address, 'Dana', 'Harbor Lights');
  const sam = await inTheLine(browser, host, address, 'Sam', 'Neon Skyline');
  const { guest } = dana;
  // The last in the line has nobody to let go first
  await expect(sam.guest.getByTestId('join-place')).toHaveText('You are 2nd in the line.', SOON);
  await expect(sam.guest.getByRole('button', { name: /^Go later: / })).toBeHidden();

  // Offered once the phone has seen that somebody is behind it
  const goLater = guest.getByRole('button', {
    name: 'Go later: Harbor Lights',
  });
  await expect(goLater).toBeVisible(SOON);
  await goLater.click();
  await expect(guest.getByTestId('join-later-ask')).toContainText('Let Sam go before you?');
  expect(await sidewaysOverflow(guest)).toBe(0);
  await guest.getByRole('button', { name: 'Yes, go later' }).click();

  // The host screen moves the singer and says so; both phones have their new places
  await expect(host.getByText('Dana let Sam go first')).toBeVisible(SOON);
  await expect(queueRows(host).first()).toContainText('Sam');
  await expect(queueRows(host).nth(1)).toContainText('Dana');
  await expect(guest.getByTestId('join-place')).toHaveText('You are 2nd in the line.', SOON);
  await expect(sam.guest.getByTestId('join-place')).toHaveText('You are next.', SOON);
  await expect(guest.getByRole('button', { name: /^Go later: / })).toBeHidden(SOON);

  // The host can move them back
  await host.getByRole('button', { name: 'Undo' }).click();
  await expect(queueRows(host).first()).toContainText('Dana');
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', SOON);

  await sam.pocket.close();
  await dana.pocket.close();
  await bar.close();
});

test('a phone is told roughly how long the wait is once somebody is singing', async ({
  browser,
}) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom());
  const address = await openSignUp(host);
  const dana = await inTheLine(browser, host, address, 'Dana', 'Harbor Lights');
  const sam = await inTheLine(browser, host, address, 'Sam', 'Neon Skyline');
  // Nobody is singing yet: a place, and no guess at how long it is
  await expect(sam.guest.getByTestId('join-place')).toHaveText('You are 2nd in the line.', SOON);
  await expect(sam.guest.getByTestId('join-wait')).toBeHidden();

  // Dana is on. Sam is next, a minute-long song and a changeover away
  await host.getByRole('button', { name: 'Start the song' }).click();
  await expect(host.getByRole('region', { name: 'Now singing' })).toContainText('Dana');

  await expect(sam.guest.getByTestId('join-place')).toHaveText('You are next. Not long now.', SOON);
  expect(await sidewaysOverflow(sam.guest)).toBe(0);

  await sam.pocket.close();
  await dana.pocket.close();
  await bar.close();
});
