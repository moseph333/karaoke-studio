/**
 * A show run from the host's phone. The host screen on the karaoke computer plays the songs
 * and keeps the queue; the remote (`/?remote=1`) is a second device that reads the night
 * and asks that screen to do things. These tests open both, each a browser of its own as
 * each device is: a press on the phone starts, pauses and ends the song the computer plays,
 * a singer added on the phone joins the computer's queue, and the phone says what the
 * computer's player is doing. The remote fits a phone and passes axe; on a studio with
 * passphrases it asks for the one a host screen takes.
 */

import type { Browser, Page } from '@playwright/test';
import { violations } from './support/axe';
import { LOCKED, OPEN, PASSPHRASES } from './support/servers';
import { expect, openFold, ownRoom, showAt, sidewaysOverflow, test } from './support/fixtures';

const remoteAt = (room: string): string => `/?remote=1&room=${room}`;
const PHONE = { width: 390, height: 780 };
const DESK = { width: 1280, height: 900 };

/** A device of its own: nothing of another browser's sign-in or storage. */
async function device(browser: Browser, baseURL: string, viewport = DESK): Promise<Page> {
  const context = await browser.newContext({ baseURL, viewport });
  return context.newPage();
}

async function addFromLibrary(screen: Page, singer: string, song: string): Promise<void> {
  await screen.getByRole('textbox', { name: 'Singer' }).fill(singer);
  await screen.getByRole('tab', { name: 'Library' }).click();
  await screen.getByRole('button', { name: `Add the song ${song}` }).click();
}

const hostAudio = (host: Page) =>
  host.getByTestId('show-audio').evaluate((audio: HTMLAudioElement) => ({
    paused: audio.paused,
    time: audio.currentTime,
    volume: audio.volume,
  }));
const queueOf = (screen: Page) => screen.getByTestId('show-queue').getByRole('listitem');
const nowSinging = (screen: Page) => screen.getByRole('region', { name: 'Now singing' });
const upNext = (screen: Page) => screen.getByRole('region', { name: 'Up next' });

test('a phone starts, pauses and ends the songs the karaoke computer plays', async ({
  page: host,
  browser,
}) => {
  const room = ownRoom();
  await host.goto(showAt(room));
  await addFromLibrary(host, 'Dana', 'Harbor Lights');
  await expect(queueOf(host)).toContainText('Dana');

  // The host screen hands the remote's address over as a code for the host's own phone
  await openFold(host, 'Run it from your phone');
  await host.getByRole('button', { name: 'Show the code for your phone' }).click();
  const address = (await host.getByTestId('show-remote-qr').getAttribute('data-qr-value')) ?? '';
  expect(address).toContain(`/?remote=1&room=${room}`);

  const phone = await device(browser, OPEN.url, PHONE);
  await phone.goto(address);
  await expect(upNext(phone)).toContainText('Dana');
  await expect(upNext(phone)).toContainText('Harbor Lights');
  await expect(host.getByTestId('show-remote-connected')).toHaveText(
    'A phone is running the show with this screen.'
  );

  // Start: the computer plays, the phone shows it and keeps the time
  await phone.getByRole('button', { name: 'Start the song' }).click();
  await expect(nowSinging(phone)).toContainText('Dana');
  await expect(nowSinging(host)).toContainText('Dana');
  await expect.poll(async () => (await hostAudio(host)).time).toBeGreaterThan(1);
  expect((await hostAudio(host)).paused).toBe(false);
  await expect(phone.getByTestId('remote-time')).not.toHaveText('0:00');

  // Pause and play
  await phone.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(async () => (await hostAudio(host)).paused).toBe(true);
  await expect(phone.getByRole('button', { name: 'Play' })).toBeVisible();
  await phone.getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => (await hostAudio(host)).paused).toBe(false);

  // The room's volume
  const volume = phone.getByRole('slider', { name: 'Volume in the room' });
  await volume.focus();
  for (let press = 0; press < 4; press += 1) await phone.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await hostAudio(host)).volume).toBeCloseTo(0.8, 2);

  // A singer added on the phone joins the computer's queue
  await phone.getByRole('tab', { name: 'Add a singer' }).click();
  await addFromLibrary(phone, 'Sam', 'Ember Hour');
  await phone.getByRole('tab', { name: 'Queue' }).click();
  await expect(queueOf(phone)).toContainText('Sam');
  await expect(queueOf(host)).toContainText('Sam');

  // The song is over, and the next singer starts, both from the phone
  await phone.getByRole('button', { name: 'Song is over' }).click();
  await expect(upNext(phone)).toContainText('Sam');
  await phone.getByRole('button', { name: 'Start the song' }).click();
  await expect(nowSinging(host)).toContainText('Sam');
  await expect(nowSinging(host)).toContainText('Ember Hour');
  await expect(host.getByRole('heading', { name: 'Sung tonight' })).toBeVisible();
  await expect.poll(async () => (await hostAudio(host)).paused).toBe(false);

  // What the phone shows is what the server holds, not only what it asked for
  await phone.reload();
  await expect(nowSinging(phone)).toContainText('Sam');
  await expect(phone.getByRole('button', { name: 'Pause' })).toBeEnabled();

  // Pause and Song is over stay at the top of the phone however far down the queue is read
  await phone.getByRole('tab', { name: 'Add a singer' }).click();
  await phone.setViewportSize({ width: PHONE.width, height: 560 });
  await phone.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await phone.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await expect(phone.getByRole('button', { name: 'Pause' })).toBeInViewport({ ratio: 1 });
  await expect(phone.getByRole('button', { name: 'Song is over' })).toBeInViewport({ ratio: 1 });
  expect((await phone.getByTestId('remote-song-controls').boundingBox())!.y).toBeLessThan(1);
  await phone.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(async () => (await hostAudio(host)).paused).toBe(true);
  await phone.setViewportSize(PHONE);
  await phone.evaluate(() => window.scrollTo(0, 0));

  // The room, from the phone: the house music's switch and last call, which the computer counts
  await phone.getByRole('tab', { name: 'The room' }).click();
  await phone.getByRole('switch', { name: 'Play house music' }).click();
  await expect(host.getByRole('switch', { name: 'Play house music' })).not.toBeChecked();
  await expect(phone.getByTestId('remote-house-state')).toHaveText('The music is off.');
  await phone.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  await expect(host.getByRole('switch', { name: 'Take sign-ups by phone' })).toBeChecked();
  await phone.getByRole('button', { name: 'Last call in 10 minutes' }).click();
  await expect(host.getByTestId('show-last-call-left')).toBeVisible();
  // It stays on the phone once the server's night has it, and comes off from there too
  await expect(phone.getByRole('button', { name: 'Cancel last call' })).toBeVisible();
  await phone.waitForTimeout(3000);
  await phone.getByRole('button', { name: 'Cancel last call' }).click();
  await expect(host.getByTestId('show-last-call-left')).toBeHidden();
  expect(await violations(phone)).toEqual([]);

  await phone.context().close();
});

test('the remote on a phone: the queue follows both ways @phone', async ({
  page: phone,
  browser,
  browserName,
}) => {
  // It ends by waiting for the server to count the closed host screen as gone
  test.slow();
  const room = ownRoom();
  const host = await device(browser, OPEN.url);
  await host.goto(showAt(room));
  await expect(host.getByRole('heading', { name: 'Add a singer' })).toBeVisible();

  await phone.goto(remoteAt(room));
  await expect(phone.getByRole('tab', { name: 'Queue' })).toBeVisible();
  await expect(phone.getByTestId('remote-no-host')).toBeHidden();

  // Three singers from the phone
  await phone.getByRole('tab', { name: 'Add a singer' }).click();
  await addFromLibrary(phone, 'Ann', 'Paper Satellites');
  await addFromLibrary(phone, 'Bo', 'Ember Hour');
  await addFromLibrary(phone, 'Cy', 'Harbor Lights');
  await expect(queueOf(host)).toHaveCount(3);
  await expect(queueOf(host).nth(2)).toContainText('Cy');

  // Moved and taken off on the phone, and put back
  await phone.getByRole('tab', { name: 'Queue' }).click();
  await phone.getByRole('button', { name: 'Move Cy up' }).click();
  await expect(queueOf(phone).nth(1)).toContainText('Cy');
  await expect(queueOf(host).nth(1)).toContainText('Cy');
  await phone.getByRole('button', { name: 'Take Bo off the queue' }).click();
  await expect(queueOf(host)).toHaveCount(2);
  await phone.getByRole('button', { name: 'Undo' }).click();
  await expect(queueOf(host)).toHaveCount(3);
  await expect(queueOf(phone)).toHaveCount(3);

  // What the computer changes reaches the phone
  await host.getByRole('button', { name: 'Take Ann off the queue' }).click();
  await expect(queueOf(phone)).toHaveCount(2);
  await expect(upNext(phone)).toContainText('Cy');

  // The room: sign-up by phone opens on the computer, and the phone shows the guests' code
  await phone.getByRole('tab', { name: 'The room' }).click();
  await phone.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  await expect(host.getByRole('switch', { name: 'Take sign-ups by phone' })).toBeChecked();
  await expect(phone.getByTestId('remote-signup-qr')).toBeVisible();

  expect(await sidewaysOverflow(phone)).toBe(0);
  if (browserName === 'chromium') {
    expect(await violations(phone)).toEqual([]);
    await phone.getByRole('tab', { name: 'Queue' }).click();
    expect(await violations(phone)).toEqual([]);
  }

  // The computer closes: the phone says there is nobody to steer
  await host.context().close();
  await expect(phone.getByTestId('remote-no-host')).toBeVisible({ timeout: 30_000 });
});

test.describe('on a studio with passphrases', () => {
  // The first look is refused on purpose
  test.use({ baseURL: LOCKED.url, expectedProblems: /\b401\b|\b403\b/ });

  test('the remote opens with the passphrase a venue’s host is given', async ({ page: phone }) => {
    const room = ownRoom();
    await phone.goto(remoteAt(room));
    const door = phone.getByRole('dialog', { name: 'Run the show' });
    await door.getByRole('textbox', { name: 'Passphrase' }).fill(PASSPHRASES.show);
    await door.getByRole('button', { name: 'Open the remote' }).click();

    // Nobody runs a show in this room: the remote says so, and names the way to open one
    const nobody = phone.getByTestId('remote-no-host');
    await expect(nobody).toContainText('No host screen is running the show');
    await expect(
      nobody.getByRole('link', { name: 'Run the show on this screen instead' })
    ).toHaveAttribute('href', new RegExp(`show=1&room=${room}`));
  });
});

test('the remote’s rename form is a field and two buttons that fit a phone @phone', async ({
  page: phone,
  browser,
}) => {
  const room = ownRoom();
  const host = await device(browser, OPEN.url);
  await host.goto(showAt(room));
  await addFromLibrary(host, 'Chris', 'Paper Satellites');
  await expect(queueOf(host)).toContainText('Chris');

  await phone.setViewportSize({ width: 360, height: 740 });
  await phone.goto(remoteAt(room));
  await expect(queueOf(phone)).toContainText('Chris');
  await phone.getByRole('button', { name: 'Rename Chris' }).click();

  const field = phone.getByRole('textbox', { name: 'New name for Chris' });
  await expect(field).toBeFocused();
  expect((await field.boundingBox())!.width).toBeGreaterThanOrEqual(160);
  await expect(phone.getByRole('button', { name: 'Save name' })).toBeInViewport({ ratio: 1 });
  await expect(phone.getByRole('button', { name: 'Keep the old name' })).toBeInViewport({
    ratio: 1,
  });
  expect(await sidewaysOverflow(phone)).toBe(0);

  await field.fill('Chris B');
  await phone.getByRole('button', { name: 'Save name' }).click();

  await expect(queueOf(phone)).toContainText('Chris B');
  await expect(queueOf(host)).toContainText('Chris B');
  await host.context().close();
  await phone.context().close();
});
