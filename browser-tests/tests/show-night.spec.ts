/**
 * A night with more than one screen in it: the host screen keeps the night on the server,
 * a guest signs up from a phone with the venue's code and nothing else, the host adds them
 * when handed their ticket, the TV carries the code, and a second computer can take the
 * show over or run a separate one. A guest takes their song back from the phone, and asks
 * for one no search finds. What the venue does not take (its do-not-play list) is kept from
 * the phone and marked for the host. A phone that sang here finds its song again another
 * night, and no other phone does. A singer's phone draws a setlist of what they sang
 * tonight and saves it as a picture; a paper slip's songs are found by name, and the host
 * makes anybody's. Each window is a browser of its own, as each device is.
 */

import { readFileSync } from 'node:fs';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { violations } from './support/axe';
import { LOCKED, PASSPHRASES } from './support/servers';
import {
  expect,
  holdSignUps,
  openFold,
  ownRoom,
  showAt,
  sidewaysOverflow,
  test,
} from './support/fixtures';

// A guest without the code, and a second host, are refused on purpose
test.use({ baseURL: LOCKED.url, expectedProblems: /\b401\b|\b403\b|\b409\b/ });

/** A device of its own: nothing of another browser's sign-in or storage. */
async function device(browser: Browser, options: Parameters<Browser['newContext']>[0] = {}) {
  return browser.newContext({ baseURL: LOCKED.url, ...options });
}

async function openHostScreen(context: BrowserContext, room: string, passphrase: string) {
  const page = await context.newPage();
  await page.goto(showAt(room));
  const door = page.getByRole('dialog', { name: 'Run the show' });
  await door.getByRole('textbox', { name: 'Passphrase' }).fill(passphrase);
  await door.getByRole('button', { name: 'Open the host screen' }).click();
  return page;
}

/** Opens sign-up on a host screen and answers the address in its QR. The host adds each
 *  singer, as most of these tests have it, unless `held` is false: then the room is as a
 *  new one starts, and sign-ups join the queue by themselves. */
async function openSignUp(host: Page, held = true): Promise<string> {
  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  const code = host.getByTestId('show-signup-qr');
  await expect(code).toBeVisible();
  if (held) await holdSignUps(host);
  return (await code.getAttribute('data-qr-value')) as string;
}

async function signUpFromPhone(guest: Page, name: string, song: string): Promise<void> {
  await guest.getByRole('textbox', { name: 'Your name' }).fill(name);
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
  await guest.getByRole('textbox', { name: 'Find in the venue’s songs' }).fill(song);
  await guest.getByRole('button', { name: `Pick the song ${song}` }).click();
  await guest.getByRole('button', { name: `Sign up as ${name}` }).click();
}

test('a guest signs up from a phone and the host adds them @everywhere', async ({ browser }) => {
  const room = ownRoom();
  const bar = await device(browser);
  const host = await openHostScreen(bar, room, PASSPHRASES.show);
  await expect(host.getByRole('heading', { name: 'Add a singer' })).toBeVisible();
  const address = await openSignUp(host);
  expect(address).toMatch(/\/\?join=[A-Z0-9]{8}$/);

  // The phone has no passphrase: only the address in the QR
  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await expect(guest.getByRole('heading', { level: 1 })).toBeVisible();
  await signUpFromPhone(guest, 'Dana', 'Harbor Lights');
  await expect(guest.getByTestId('join-pending')).toContainText('Now tell the host');
  expect(await sidewaysOverflow(guest)).toBe(0);

  // It waits for the host: nobody is in the queue until the host adds them
  const waiting = host.getByTestId('show-signups');
  await expect(waiting).toContainText('Dana');
  await expect(host.getByTestId('show-queue')).toBeHidden();
  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();
  await expect(host.getByTestId('show-queue').getByRole('listitem')).toContainText('Dana');
  // The list keeps its place while sign-up is open, and says nobody is waiting
  await expect(waiting.getByTestId('show-signup')).toHaveCount(0);
  await expect(waiting).toContainText('Nobody is waiting.');

  // The phone finds its place by itself
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', { timeout: 15_000 });

  await pocket.close();
  await bar.close();
});

test('in a new room a guest who signs up is in the line without the host @everywhere', async ({
  browser,
}) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host, false);
  await expect(
    host.getByRole('switch', { name: /Add sign-ups to the queue by themselves/ })
  ).toBeChecked();

  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await signUpFromPhone(guest, 'Dana', 'Harbor Lights');

  // Nobody at the computer pressed anything: the singer is in the queue, and no list of
  // sign-ups waits above it
  await expect(host.getByTestId('show-queue').getByRole('listitem')).toContainText('Dana', {
    timeout: 15_000,
  });
  await expect(host.getByTestId('show-signups')).toHaveCount(0);
  // The phone sends nobody to the host, and finds its place
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', { timeout: 15_000 });
  await expect(guest.getByText('Now tell the host')).toHaveCount(0);
  expect(await sidewaysOverflow(guest)).toBe(0);

  await pocket.close();
  await bar.close();
});

test('the code opens the line and a sign-up, and nothing of the studio', async ({ browser }) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const code = new URL(await openSignUp(host)).searchParams.get('join') as string;
  const pocket = await device(browser);
  const asGuest = { headers: { 'X-Join-Code': code } };

  const status = async (method: 'get' | 'post' | 'put' | 'delete', path: string, data?: object) =>
    (await pocket.request[method](path, { ...asGuest, data })).status();

  expect(await status('get', '/api/show/line')).toBe(200);
  expect(await status('get', '/api/show/songs')).toBe(200);
  expect(await status('get', '/api/projects')).toBe(401);
  expect(await status('get', '/api/project/demo')).toBe(401);
  expect(await status('delete', '/api/project/demo')).toBe(401);
  expect(await status('get', '/api/show/night')).toBe(401);
  expect(await status('put', '/api/show/night', { host: 'x', rev: 0, queue: [] })).toBe(401);
  expect(await status('post', '/api/show/host', { host: 'x', take: true })).toBe(401);
  expect(await status('get', '/static/output/demo_master.wav')).toBe(401);
  // It takes back only a song of the phone's own, and the list of songs asked for is the
  // host's and the owner's to read
  expect(await status('delete', '/api/show/signups/nobodys?device=phone-0001')).toBe(404);
  expect(await status('get', '/api/show/requests')).toBe(401);
  expect(await status('delete', '/api/show/requests/any')).toBe(401);
  // And without the code, not even the line
  expect((await pocket.request.get('/api/show/line')).status()).toBe(401);

  await pocket.close();
  await bar.close();
});

/** Presses Take back on the guest's song and says yes when asked once more. */
async function takeBackFromPhone(guest: Page, song: string): Promise<void> {
  await guest.getByRole('button', { name: `Take back: ${song}` }).click();
  await expect(guest.getByTestId('join-take-back-ask')).toBeVisible();
  // The question fits a phone's width
  expect(await sidewaysOverflow(guest)).toBe(0);
  await guest.getByRole('button', { name: 'Yes, take it back' }).click();
}

test('a guest takes back a sign-up the host has not added yet', async ({ browser }) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);
  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await signUpFromPhone(guest, 'Dana', 'Harbor Lights');
  const waiting = host.getByTestId('show-signups');
  await expect(waiting).toContainText('Dana');

  await takeBackFromPhone(guest, 'Harbor Lights');

  // Gone from the phone at once, and from the host's list with its next heartbeat
  await expect(guest.getByTestId('join-took-back')).toContainText('Harbor Lights');
  await expect(guest.getByTestId('join-yours')).toBeHidden();
  await expect(waiting.getByTestId('show-signup')).toHaveCount(0, { timeout: 15_000 });
  await expect(host.getByTestId('show-queue')).toBeHidden();

  await pocket.close();
  await bar.close();
});

test('a guest takes back a song that is in the queue, and the host can keep them in @everywhere', async ({
  browser,
}) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);
  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await signUpFromPhone(guest, 'Dana', 'Harbor Lights');
  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', { timeout: 15_000 });

  await takeBackFromPhone(guest, 'Harbor Lights');

  // The host screen takes the singer off and says so; the phone's song is gone
  await expect(host.getByText('Dana took their song back')).toBeVisible({ timeout: 15_000 });
  await expect(host.getByTestId('show-queue')).toBeHidden();
  await expect(guest.getByTestId('join-yours')).toBeHidden({ timeout: 15_000 });

  // The host can keep the singer in: the phone has its place again
  await host.getByRole('button', { name: 'Undo' }).click();
  await expect(host.getByTestId('show-queue').getByRole('listitem')).toContainText('Dana');
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', { timeout: 15_000 });

  await pocket.close();
  await bar.close();
});

test('a guest asks for a song no search finds, and the owner sees it', async ({ browser }) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);
  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  // The server would search YouTube for it: here nothing is found
  await pocket.route('**/api/show/search', (route) => route.fulfill({ json: { results: [] } }));
  const guest = await pocket.newPage();
  await guest.goto(address);
  const song = `Nobody has this ${ownRoom()}`;

  await guest.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await guest.getByRole('textbox', { name: 'Song or artist' }).fill(song);
  await guest.getByRole('button', { name: 'Search' }).click();
  await guest.getByRole('button', { name: 'Ask for it' }).click();

  await expect(guest.getByTestId('join-asked')).toContainText(`asked for “${song}”`);
  await expect(guest.getByTestId('join-asked')).toContainText('It will not be here tonight');
  expect(await sidewaysOverflow(guest)).toBe(0);
  // Nobody joined the line by it
  await expect(guest.getByTestId('join-yours')).toBeHidden();
  await expect(host.getByTestId('show-signup')).toHaveCount(0);

  // The owner finds it among the songs asked for, with who asked and at which night
  const asStudio = { headers: { 'X-App-Password': PASSPHRASES.studio } };
  const listed = (await (await bar.request.get('/api/show/requests', asStudio)).json()) as {
    requests: Array<{ id: string; song: string; singers: string[]; count: number }>;
  };
  const request = listed.requests.find((entry) => entry.song === song);
  expect(request).toMatchObject({ singers: ['Dana'], count: 1 });
  // The studio is shared by every test: the list is left as it was found
  await bar.request.delete(`/api/show/requests/${request?.id}`, asStudio);

  await pocket.close();
  await bar.close();
});

test('an artist the venue does not take is kept from the phone and marked for the host', async ({
  browser,
}) => {
  const bar = await device(browser);
  // The venue's own sign-in keeps the venue's list
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);
  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await guest.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
  const offered = guest.getByRole('button', { name: 'Pick the song Harbor Lights' });
  await expect(offered).toBeVisible();

  const doNotPlay = host.getByTestId('show-do-not-play');
  await openFold(host, 'Do not play');
  await doNotPlay.getByRole('radio', { name: 'Artist' }).click();
  await doNotPlay.getByRole('textbox', { name: 'Artist not to play' }).fill('coastline echo');
  await doNotPlay.getByRole('button', { name: 'Block' }).click();
  await expect(host.getByTestId('show-do-not-play-list')).toContainText('coastline echo');
  expect(await sidewaysOverflow(host)).toBe(0);

  // The phone still lists the song it read a moment ago: the server refuses it, in words
  await offered.click();
  await guest.getByRole('button', { name: 'Sign up as Dana' }).click();
  await expect(guest.getByRole('alert')).toHaveText(
    'This venue does not take songs by coastline echo. Pick another song.'
  );
  await expect(host.getByTestId('show-signup')).toHaveCount(0);
  expect(await sidewaysOverflow(guest)).toBe(0);

  // Read again, the venue's songs leave it out
  await guest.reload();
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
  await expect(guest.getByRole('button', { name: 'Pick the song Ember Hour' })).toBeVisible();
  await expect(offered).toBeHidden();

  // The host is told, not stopped
  await host.getByRole('tab', { name: 'Library' }).click();
  const song = host
    .getByTestId('show-library-results')
    .getByRole('listitem')
    .filter({ hasText: 'Harbor Lights' });
  await expect(song.getByTestId('library-warning')).toHaveText('Do not play: coastline echo');
  await expect(song.getByRole('button', { name: 'Add the song Harbor Lights' })).toBeEnabled();

  // Off the list, the song is offered again
  await doNotPlay.getByRole('button', { name: 'Remove the artist coastline echo' }).click();
  await expect(host.getByTestId('show-do-not-play-list')).toBeHidden();
  await expect(song.getByTestId('library-warning')).toBeHidden();
  await guest.reload();
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
  await expect(offered).toBeVisible();

  await pocket.close();
  await bar.close();
});

test('a phone finds the song it sang here on another night, and no other phone does', async ({
  browser,
}) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);
  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await expect(guest.getByRole('heading', { level: 1 })).toBeVisible();
  // A phone that has not sung here is offered nothing but the search
  await expect(
    guest.getByText('Search for the song and pick a karaoke video of it.')
  ).toBeVisible();
  await expect(guest.getByTestId('join-sung-yours')).toHaveCount(0);

  // Dana signs up from the phone, the host adds her, and she sings
  await signUpFromPhone(guest, 'Dana', 'Harbor Lights');
  await expect(host.getByTestId('show-signups')).toContainText('Dana');
  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();
  await host.getByRole('button', { name: 'Start the song' }).click();
  const nowSinging = host.getByRole('region', { name: 'Now singing' });
  await expect(nowSinging).toContainText('Dana');
  await nowSinging.getByRole('button', { name: 'Song is over' }).click();
  // The song is written down, and the night after is another night
  await expect(host.getByRole('region', { name: /^Past nights/ })).toBeVisible();
  await host.getByRole('button', { name: 'Start a new night' }).click();
  await host.getByRole('alertdialog').getByRole('button', { name: 'Clear the queue' }).click();
  await expect(host.getByText('Sung tonight')).toBeHidden();

  // The phone opens the venue's page again: her song is there, one press away
  await guest.reload();
  const yours = guest.getByTestId('join-sung-yours');
  await expect(yours).toContainText('You sang these here');
  await expect(yours).toContainText('Harbor Lights');
  expect(await sidewaysOverflow(guest)).toBe(0);
  expect(await violations(guest)).toEqual([]);
  await yours.getByRole('button', { name: 'Pick your song Harbor Lights' }).click();
  await guest.getByRole('button', { name: 'Sign up as Dana' }).click();
  await expect(guest.getByTestId('join-pending')).toContainText('Now tell the host');
  await expect(host.getByTestId('show-signups')).toContainText('Harbor Lights');

  // Somebody else's phone, with the same code and even the same name, is shown none of it
  const other = await device(browser, { viewport: { width: 390, height: 780 } });
  const stranger = await other.newPage();
  await stranger.goto(address);
  await stranger.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await expect(
    stranger.getByText('Search for the song and pick a karaoke video of it.')
  ).toBeVisible();
  await expect(stranger.getByTestId('join-sung-yours')).toHaveCount(0);

  await other.close();
  await pocket.close();
  await bar.close();
});

/** What a setlist's canvas holds: its size, and whether the one yellow and the off-white
 *  were painted on its black (a canvas nothing was drawn on is all one colour). */
async function drawn(picture: Locator) {
  return picture.locator('canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let yellow = 0;
    let light = 0;
    let dark = 0;
    for (let at = 0; at < data.length; at += 4) {
      const [red, green, blue] = [data[at], data[at + 1], data[at + 2]];
      if (red > 230 && green > 180 && blue < 80) yellow += 1;
      else if (red > 220 && green > 220 && blue > 200) light += 1;
      else if (red < 16 && green < 16 && blue < 16) dark += 1;
    }
    return { width: canvas.width, height: canvas.height, yellow, light, dark };
  });
}

test('a singer takes home a setlist of what they sang tonight @everywhere', async ({
  browser,
  browserName,
}) => {
  // axe is Chromium's to run, as everywhere else in these tests
  const scanned = browserName === 'chromium';
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);
  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await expect(guest.getByRole('heading', { level: 1 })).toBeVisible();
  // Nothing has been sung: there is no setlist to offer anybody
  await expect(guest.getByTestId('join-setlist')).toHaveCount(0);

  // Dana signs up from the phone and sings; Robin hands in a paper slip and sings
  await signUpFromPhone(guest, 'Dana', 'Harbor Lights');
  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();
  await host.getByRole('button', { name: 'Start the song' }).click();
  const nowSinging = host.getByRole('region', { name: 'Now singing' });
  await expect(nowSinging).toContainText('Dana');
  await nowSinging.getByRole('button', { name: 'Song is over' }).click();
  await host.getByRole('textbox', { name: 'Singer' }).fill('Robin');
  await host.getByRole('tab', { name: 'Library' }).click();
  await host.getByRole('button', { name: 'Add the song Ember Hour' }).click();
  await host.getByRole('button', { name: 'Start the song' }).click();
  await expect(nowSinging).toContainText('Robin');
  await nowSinging.getByRole('button', { name: 'Song is over' }).click();

  // The phone finds its own song by itself, and draws it
  const setlist = guest.getByTestId('join-setlist');
  await expect(setlist).toContainText('The song you sang tonight', { timeout: 20_000 });
  const picture = setlist.getByTestId('setlist-picture');
  await expect(picture.getByRole('img')).toHaveAccessibleName(
    /^Setlist of Dana, .*: Harbor Lights by Coastline Echo$/
  );
  const save = setlist.getByRole('button', { name: 'Download my setlist' });
  await expect(save).toBeEnabled();
  const sheet = await drawn(picture);
  expect([sheet.width, sheet.height]).toEqual([1080, 1080]);
  // The singer's name in yellow, the song in off-white, on black
  expect(sheet.yellow).toBeGreaterThan(5_000);
  expect(sheet.light).toBeGreaterThan(5_000);
  expect(sheet.dark).toBeGreaterThan(sheet.width * sheet.height * 0.7);
  expect(await sidewaysOverflow(guest)).toBe(0);
  if (scanned) expect(await violations(guest)).toEqual([]);

  // It is saved as a picture named for the singer and the day
  const saving = guest.waitForEvent('download');
  await save.click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toMatch(/^setlist-dana-\d{4}-\d{2}-\d{2}\.png$/);
  const file = readFileSync(await saved.path());
  expect(file.subarray(1, 4).toString('latin1')).toBe('PNG');
  expect(file.length).toBeGreaterThan(5_000);

  // Robin signed up on paper: another phone finds those songs by the name the host called
  const other = await device(browser, { viewport: { width: 390, height: 780 } });
  const robin = await other.newPage();
  await robin.goto(address);
  const theirs = robin.getByTestId('join-setlist');
  await expect(theirs).toContainText('After you sing');
  await expect(theirs.getByTestId('setlist-picture')).toHaveCount(0);
  await theirs.getByRole('button', { name: 'Signed up on paper?' }).click();
  await theirs.getByRole('textbox', { name: 'The name the host called you' }).fill('robin');
  await theirs.getByRole('button', { name: 'Find my songs' }).click();
  await expect(theirs.getByRole('img')).toHaveAccessibleName(
    /^Setlist of Robin, .*: Ember Hour by /
  );
  await expect(theirs.getByRole('button', { name: 'Download my setlist' })).toBeEnabled();
  if (scanned) expect(await violations(robin)).toEqual([]);

  // The host makes anybody's from the night's songs
  const past = host.getByRole('region', { name: /^Past nights/ });
  await openFold(host, /^Past nights/);
  await past.getByRole('button', { expanded: false }).first().click();
  await past.getByRole('combobox', { name: 'A singer’s setlist' }).selectOption('Robin · 1 song');
  await expect(past.getByRole('img')).toHaveAccessibleName(/^Setlist of Robin, /);
  await expect(past.getByRole('button', { name: 'Download the setlist' })).toBeEnabled();
  expect((await drawn(past.getByTestId('setlist-picture'))).yellow).toBeGreaterThan(5_000);

  // Sign-up closes before the night is over: the phone keeps the picture it was given
  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  await guest.reload();
  await expect(guest.getByTestId('join-ended')).toBeVisible({ timeout: 15_000 });
  await expect(setlist.getByRole('img')).toHaveAccessibleName(/^Setlist of Dana, /);
  await expect(save).toBeEnabled();

  await other.close();
  await pocket.close();
  await bar.close();
});

test('closing sign-up shuts the phone out until it opens again', async ({ browser }) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);
  const pocket = await device(browser);
  const guest = await pocket.newPage();
  await guest.goto(address);
  await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeVisible();

  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  await expect(guest.getByTestId('join-ended')).toBeVisible({ timeout: 15_000 });

  // The code is the same when it opens again: it is on the venue's slips
  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  await expect(host.getByTestId('show-signup-qr')).toHaveAttribute('data-qr-value', address);
  await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeVisible({ timeout: 15_000 });

  await pocket.close();
  await bar.close();
});

test('a guest in the line keeps their songs on the phone when sign-up closes @everywhere', async ({
  browser,
}) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);
  const pocket = await device(browser, { viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await signUpFromPhone(guest, 'Dana', 'Harbor Lights');
  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', { timeout: 15_000 });

  // The host takes no more songs. The code opens nothing now, so the page cannot follow
  // the line, but it does not forget what it knew
  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  await expect(guest.getByTestId('join-ended')).toContainText('The host has closed sign-up', {
    timeout: 15_000,
  });
  await expect(guest.getByTestId('join-own-songs')).toContainText('Harbor Lights');
  await expect(guest.getByTestId('join-place')).toHaveText('You were next when sign-up closed.');
  await expect(guest.getByRole('heading', { name: 'The line when sign-up closed' })).toBeVisible();
  // Nothing to press that would be refused, and no new song
  await expect(
    guest.getByRole('button', { name: /^(Take back|Change song|Go later)/ })
  ).toHaveCount(0);
  await expect(guest.getByRole('textbox', { name: 'Your name' })).toHaveCount(0);
  expect(await sidewaysOverflow(guest)).toBe(0);
  if (test.info().project.name === 'chromium') expect(await violations(guest)).toEqual([]);

  // Loaded again while sign-up is closed, the page is answered nothing by the venue: it
  // shows the line the phone kept from its last look, and says that it is that
  await guest.reload();
  await expect(guest.getByTestId('join-ended')).toContainText(
    'This is the line as this phone last read it',
    { timeout: 15_000 }
  );
  await expect(guest.getByTestId('join-own-songs')).toContainText('Harbor Lights');
  await expect(guest.getByTestId('join-place')).toHaveText(
    'You were next when this phone last read the line.'
  );
  await expect(guest.getByRole('textbox', { name: 'Your name' })).toHaveCount(0);
  expect(await sidewaysOverflow(guest)).toBe(0);

  // Opened again, the page follows the line as before
  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  await expect(guest.getByTestId('join-place')).toHaveText('You are next.', { timeout: 15_000 });
  await expect(guest.getByRole('button', { name: 'Take back: Harbor Lights' })).toBeVisible();

  await pocket.close();
  await bar.close();
});

test('the TV carries the sign-up code between singers', async ({ browser }) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);

  const opening = host.waitForEvent('popup');
  await host.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;

  const corner = tv.getByTestId('stage-sign-up');
  await expect(corner).toContainText('Scan to sign up from your phone');
  await expect(corner.locator('svg')).toHaveAttribute('data-qr-value', address);

  // Switched off, the TV shows none
  await host.getByRole('switch', { name: 'Show the code on the TV between singers' }).click();
  await expect(corner).toBeHidden();

  await bar.close();
});

test('another computer finds the night, and can take the show or run its own', async ({
  browser,
}) => {
  const room = ownRoom();
  const bar = await device(browser);
  const host = await openHostScreen(bar, room, PASSPHRASES.show);
  await host.getByRole('textbox', { name: 'Singer' }).fill('Lee');
  await host.getByRole('tab', { name: 'Library' }).click();
  await host.getByRole('button', { name: 'Add the song Harbor Lights' }).click();
  await expect(host.getByTestId('show-queue').getByRole('listitem')).toContainText('Lee');

  // A second computer, signed in to the same show
  const laptop = await device(browser);
  const second = await openHostScreen(laptop, room, PASSPHRASES.studio);
  await expect(
    second.getByRole('heading', { name: 'The show is running on another screen' })
  ).toBeVisible();
  // It can run a show of its own instead, in a room nobody is in
  await expect(second.getByRole('link', { name: 'Run a separate show here' })).toHaveAttribute(
    'href',
    /\?show=1&room=show-[a-z0-9]+$/
  );

  // Taking a show from another device asks first
  await second.getByRole('button', { name: 'Run the show here' }).click();
  await second.getByRole('button', { name: 'Take the show' }).click();

  // The queue came with it, and the first screen steps aside
  await expect(second.getByTestId('show-queue').getByRole('listitem')).toContainText('Lee');
  await expect(
    host.getByRole('heading', { name: 'The show is running on another screen' })
  ).toBeVisible({ timeout: 15_000 });

  await laptop.close();
  await bar.close();
});

test('the sheet of slips carries the code on every slip', async ({ browser }) => {
  const bar = await device(browser);
  const host = await openHostScreen(bar, ownRoom(), PASSPHRASES.show);
  const address = await openSignUp(host);

  const opening = host.waitForEvent('popup');
  await host.getByRole('link', { name: 'Print slips with this code' }).click();
  const sheet = await opening;

  await expect(sheet.getByTestId('slip')).toHaveCount(8);
  for (const slip of await sheet.getByTestId('slip').all()) {
    await expect(slip.locator('svg')).toHaveAttribute('data-qr-value', address);
  }
  // The address to type runs along the foot of the slip: the place on one line, the code
  // beside it in large letters, and all of it inside the slip
  await sheet.evaluate(() => document.fonts.ready);
  const typed = await sheet
    .getByTestId('slip')
    .first()
    .evaluate((slip) => {
      const part = (testId: string) => {
        const element = slip.querySelector(`[data-testid="${testId}"]`) as HTMLElement;
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          text: element.textContent,
          size: parseFloat(style.fontSize),
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
          height: box.height,
        };
      };
      const within = slip.getBoundingClientRect();
      return {
        place: part('slip-place'),
        code: part('slip-code'),
        slip: { right: within.right, bottom: within.bottom },
        spills: slip.scrollHeight > slip.clientHeight + 1,
      };
    });
  expect(`http://${typed.place.text}${typed.code.text}`).toBe(address);
  // 15 pt and at least 9 pt on paper, where the whole address was 6 pt
  expect(typed.code.size).toBeGreaterThanOrEqual(19.9);
  expect(typed.place.size).toBeGreaterThanOrEqual(12);
  // One line each, side by side
  expect(typed.place.height).toBeLessThan(typed.place.size * 1.6);
  expect(typed.place.right).toBeLessThanOrEqual(typed.code.left);
  expect(typed.code.top).toBeLessThan(typed.place.bottom);
  expect(typed.code.right).toBeLessThanOrEqual(typed.slip.right);
  expect(typed.code.bottom).toBeLessThanOrEqual(typed.slip.bottom);
  expect(typed.spills).toBe(false);

  // Black on white, whatever the app's colours: it is paper
  const paper = await sheet
    .getByTestId('slips-sheet')
    .evaluate((sheetBox) => getComputedStyle(sheetBox.parentElement as Element).backgroundColor);
  expect(paper).toBe('rgb(255, 255, 255)');

  await bar.close();
});
