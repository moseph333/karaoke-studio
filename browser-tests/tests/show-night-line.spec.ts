/**
 * Running the line on a busy night, with a host screen, its TV and phones in the room: a
 * singer who is called and is not there is put on hold and keeps their place; a duet signs
 * up from one phone as one song for both singers; the host sets how many songs a phone
 * may have waiting and calls last call, which the TV and the phones count down to; and on a
 * first-timers night a guest says it is their first time, the host has the last word, and
 * the TV welcomes them. Each window is a browser of its own, as each device is.
 */

import type { Browser, BrowserContext, Page } from '@playwright/test';
import { violations } from './support/axe';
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

/** A phone of its own at the venue's address. */
async function phone(
  browser: Browser,
  address: string
): Promise<{ guest: Page; pocket: BrowserContext }> {
  const pocket = await device(browser, PHONE);
  const guest = await pocket.newPage();
  await guest.goto(address);
  await expect(guest.getByRole('heading', { level: 1 })).toBeVisible();
  return { guest, pocket };
}

/** A guest signs up from that phone; the host has yet to add them. */
async function signUp(guest: Page, name: string, song: string, withThem = ''): Promise<void> {
  await guest.getByRole('textbox', { name: 'Your name' }).fill(name);
  if (withThem) await guest.getByRole('textbox', { name: 'Singing with' }).fill(withThem);
  await pickVenueSong(guest, song);
  await guest.getByRole('button', { name: `Sign up as ${name}` }).click();
}

const queueRows = (host: Page) => host.getByTestId('show-queue').getByRole('listitem');
const upNext = (host: Page) => host.getByRole('region', { name: 'Up next' });

test('a singer who is not there is put on hold and keeps their place @everywhere', async ({
  browser,
  browserName,
}) => {
  // axe is Chromium's to run, as everywhere else in these tests
  const scanned = browserName === 'chromium';
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom());
  const address = await openSignUp(host);
  const dana = await phone(browser, address);
  await signUp(dana.guest, 'Dana', 'Harbor Lights');
  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();
  const sam = await phone(browser, address);
  await signUp(sam.guest, 'Sam', 'Neon Skyline');
  await host.getByRole('button', { name: /^Add Sam to the queue/ }).click();
  await expect(dana.guest.getByTestId('join-place')).toHaveText('You are next.', SOON);
  await expect(upNext(host)).toContainText('Dana');

  // Dana is called and is not there
  await host.getByRole('button', { name: 'Put Dana on hold' }).click();

  // First in the queue still, and the show goes on with Sam
  await expect(queueRows(host).first()).toContainText('Dana');
  await expect(queueRows(host).first().getByTestId('queue-on-hold')).toHaveText('On hold');
  await expect(host.getByTestId('show-queue-held')).toHaveText('1 on hold');
  await expect(upNext(host)).toContainText('Sam');
  await expect(dana.guest.getByTestId('join-on-hold')).toContainText(
    'Your place is kept: tell the host when you are back.',
    SOON
  );
  await expect(sam.guest.getByTestId('join-place')).toHaveText('You are next.', SOON);
  expect(await sidewaysOverflow(dana.guest)).toBe(0);
  if (scanned) {
    expect(await violations(host)).toEqual([]);
    expect(await violations(dana.guest)).toEqual([]);
  }

  // Back from the bar: next again, ahead of Sam
  await host.getByRole('button', { name: 'Dana is back' }).click();
  await expect(queueRows(host).first().getByTestId('queue-on-hold')).toBeHidden();
  await expect(upNext(host)).toContainText('Dana');
  await expect(dana.guest.getByTestId('join-place')).toHaveText('You are next.', SOON);
  await expect(sam.guest.getByTestId('join-place')).toHaveText('You are 2nd in the line.', SOON);

  await dana.pocket.close();
  await sam.pocket.close();
  await bar.close();
});

test('a duet signs up from one phone as one song for both singers @everywhere', async ({
  browser,
  browserName,
}) => {
  const scanned = browserName === 'chromium';
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom());
  const address = await openSignUp(host);
  const duo = await phone(browser, address);
  const { guest } = duo;
  expect(await sidewaysOverflow(guest)).toBe(0);
  if (scanned) expect(await violations(guest)).toEqual([]);

  await signUp(guest, 'Dana', 'Harbor Lights', 'Sam');

  // The host is handed both names, and the queue calls the entry by both
  await host.getByRole('button', { name: /^Add Dana & Sam to the queue/ }).click();
  await expect(host.getByText('Dana & Sam are in the queue')).toBeVisible();
  await expect(queueRows(host).first()).toContainText('Dana & Sam');
  await expect(upNext(host)).toContainText('Dana & Sam');
  await expect(guest.getByTestId('join-own-songs')).toContainText('Harbor Lights', SOON);
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', SOON);

  // It was a turn for each of them: Sam's own song goes behind a newcomer's
  await host.getByRole('textbox', { name: 'Singer' }).fill('Sam');
  await host.getByRole('tab', { name: 'Library' }).click();
  await host.getByRole('button', { name: 'Add the song Neon Skyline' }).click();
  await host.getByRole('textbox', { name: 'Singer' }).fill('Lee');
  await host.getByRole('textbox', { name: 'Singing with' }).fill('Mo, Pat');
  await host.getByRole('button', { name: 'Add the song Neon Skyline' }).click();
  await expect(host.getByText('Lee, Mo & Pat are in the queue, after Dana & Sam')).toBeVisible();
  await expect(queueRows(host).nth(1)).toContainText('Lee, Mo & Pat');
  await expect(queueRows(host).nth(2)).toContainText('Sam');
  if (scanned) expect(await violations(host)).toEqual([]);

  // The phone's line names the group as the host screen does
  await expect(guest.getByText('Lee, Mo & Pat')).toBeVisible(SOON);
  expect(await sidewaysOverflow(guest)).toBe(0);

  await duo.pocket.close();
  await bar.close();
});

test('the host sets the songs a phone may have and calls last call', async ({ browser }) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom());
  const address = await openSignUp(host);
  const opening = host.waitForEvent('popup');
  await host.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;
  await expect(tv.getByTestId('stage-sign-up')).toBeVisible();
  await expect(tv.getByTestId('stage-last-call')).toBeHidden();

  // One song a phone tonight
  await host.getByRole('radio', { name: '1 song a phone' }).click();
  const dana = await phone(browser, address);
  await signUp(dana.guest, 'Dana', 'Harbor Lights');
  await expect(dana.guest.getByTestId('join-limit')).toContainText(
    'You have 1 song waiting, which is as many as one phone can have.',
    SOON
  );
  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();

  // Last call in five minutes: the TV counts down beside the code, a phone says how long
  await host.getByRole('button', { name: 'Last call in 5 minutes' }).click();
  await expect(host.getByTestId('show-last-call-left')).toContainText(
    /Phones can sign up for 4:\d\d more\./
  );
  await expect(tv.getByTestId('stage-last-call')).toContainText(/Last call 4:\d\d/);
  const sam = await phone(browser, address);
  await expect(sam.guest.getByTestId('join-last-call')).toHaveText(
    'Last call: the host takes new songs for 5 minutes more.',
    SOON
  );
  expect(await sidewaysOverflow(sam.guest)).toBe(0);
  expect(await violations(host)).toEqual([]);
  expect(await violations(sam.guest)).toEqual([]);
  expect(await violations(tv)).toEqual([]);

  // Cancelled, the count is gone everywhere
  await host.getByRole('button', { name: 'Cancel last call' }).click();
  await expect(tv.getByTestId('stage-last-call')).toBeHidden();
  await expect(sam.guest.getByTestId('join-last-call')).toBeHidden(SOON);

  // Last call now: the code leaves the TV, and a phone can sign up for nothing new
  await host.getByRole('button', { name: 'Last call now' }).click();
  await expect(host.getByTestId('show-last-call-over')).toBeVisible();
  await expect(tv.getByTestId('stage-sign-up')).toBeHidden();
  await expect(sam.guest.getByTestId('join-last-call-over')).toContainText(
    'Last call has passed: the host is not taking more songs tonight.',
    SOON
  );
  await expect(sam.guest.getByRole('textbox', { name: 'Your name' })).toBeHidden();
  expect(await violations(sam.guest)).toEqual([]);

  // Whoever is in the line keeps their place and can still change their song
  await expect(dana.guest.getByTestId('join-place')).toHaveText('You are next.', SOON);
  await expect(
    dana.guest.getByRole('button', { name: 'Change song: Harbor Lights' })
  ).toBeVisible();

  // The host takes new songs again, and the phone has its form back
  await host.getByRole('button', { name: 'Take new songs again' }).click();
  await expect(tv.getByTestId('stage-sign-up')).toBeVisible();
  await expect(sam.guest.getByRole('textbox', { name: 'Your name' })).toBeVisible(SOON);

  await dana.pocket.close();
  await sam.pocket.close();
  await bar.close();
});

test('a first-timers night welcomes a guest who says it is their first time', async ({
  browser,
}) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom());
  const address = await openSignUp(host);
  const firstTime = (guest: Page) =>
    guest.getByRole('checkbox', { name: 'It is my first time singing here' });
  const mark = (name: string) => host.getByRole('button', { name: `First time here: ${name}` });

  // On any other night the phone does not ask, and no row says anything
  const dana = await phone(browser, address);
  await expect(firstTime(dana.guest)).toBeHidden();
  await host.getByRole('switch', { name: 'First-timers night' }).click();
  await expect(firstTime(dana.guest)).toBeVisible(SOON);
  expect(await sidewaysOverflow(dana.guest)).toBe(0);
  expect(await violations(dana.guest)).toEqual([]);

  // Dana is new and says so; Sam is a regular and leaves the box alone
  await firstTime(dana.guest).check();
  await signUp(dana.guest, 'Dana', 'Harbor Lights');
  const sam = await phone(browser, address);
  await signUp(sam.guest, 'Sam', 'Neon Skyline');
  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();
  await host.getByRole('button', { name: /^Add Sam to the queue/ }).click();

  // The host's rows say who is new, and the button is the host's word on it
  await expect(queueRows(host).nth(0).getByTestId('queue-first-timer')).toHaveText(
    'First time here'
  );
  await expect(mark('Dana')).toHaveAttribute('aria-pressed', 'true');
  await expect(mark('Sam')).toHaveAttribute('aria-pressed', 'false');
  await expect(queueRows(host).nth(1).getByTestId('queue-first-timer')).toBeHidden();
  expect(await violations(host)).toEqual([]);

  // Sam is new too, as the host knows. What was said is kept with the night: a reload of
  // the host screen finds it
  await mark('Sam').click();
  await expect(mark('Sam')).toHaveAttribute('aria-pressed', 'true');
  await host.reload();
  await expect(host.getByRole('switch', { name: 'First-timers night' })).toBeChecked();
  await expect(mark('Dana')).toHaveAttribute('aria-pressed', 'true');
  await expect(mark('Sam')).toHaveAttribute('aria-pressed', 'true');

  // The TV welcomes Dana when she is called
  const opening = host.waitForEvent('popup');
  await host.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;
  const called = tv.getByTestId('stage-up-next');
  await expect(called).toContainText('Dana');
  await expect(called.getByTestId('stage-first-timer')).toHaveText('First time at the mic');
  await expect(called.getByTestId('stage-confetti')).toBeVisible();
  await expect(called.getByTestId('stage-singer-note')).toBeHidden();
  expect(await sidewaysOverflow(tv)).toBe(0);
  expect(await violations(tv)).toEqual([]);

  // The host has the last word: not new after all, and then new again
  await mark('Dana').click();
  await expect(called.getByTestId('stage-first-timer')).toBeHidden();
  await mark('Dana').click();
  await expect(called.getByTestId('stage-first-timer')).toBeVisible();

  // She is counted in with the welcome
  await queueRows(host).nth(0).getByRole('button', { name: 'Start Dana' }).click();
  const walkOn = tv.getByTestId('stage-walk-on');
  await expect(walkOn).toContainText('A big welcome for');
  await expect(walkOn.getByTestId('stage-first-timer')).toBeVisible();

  await dana.pocket.close();
  await sam.pocket.close();
  await bar.close();
});
