/**
 * A guest's phone on the sign-up page (`/?join=CODE`), where a real browser is needed to
 * see it: what is on the screen after a press, and where the keyboard is. The path a guest
 * takes through a night (signing up, the line, the setlist) is in `show-night.spec.ts`.
 */

import type { Browser, Page } from '@playwright/test';
import { violations } from './support/axe';
import { OPEN } from './support/servers';
import { expect, holdSignUps, ownRoom, showAt, sidewaysOverflow, test } from './support/fixtures';

const PHONE = { width: 390, height: 780 };

/** A host screen with sign-up open, and a phone that has scanned the venue's code but has
 *  not opened the page yet. */
async function hostAndPhone(
  browser: Browser,
  host: Page
): Promise<{ guest: Page; address: string }> {
  await host.goto(showAt(ownRoom()));
  await host.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  const code = host.getByTestId('show-signup-qr');
  await expect(code).toBeVisible();
  // The host adds each singer here: these tests press Add
  await holdSignUps(host);
  const address = (await code.getAttribute('data-qr-value')) as string;
  const pocket = await browser.newContext({ baseURL: OPEN.url, viewport: PHONE });
  return { guest: await pocket.newPage(), address };
}

/** A host screen with sign-up open, and a phone of its own on the venue's sign-up page. */
async function hostAndGuest(browser: Browser, host: Page): Promise<Page> {
  const { guest, address } = await hostAndPhone(browser, host);
  await guest.goto(address);
  await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeVisible();
  return guest;
}

/** The sign-up page's own script, which the entry script fetches after it. */
const PAGE_SCRIPT = '**/assets/JoinApp-*.js';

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
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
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

test('a sign-up is said aloud and the keyboard goes to “You are signed up”', async ({
  page: host,
  browser,
}) => {
  const guest = await hostAndGuest(browser, host);
  // With a long line the page is long: what was signed up for is far above the line
  await withALongLine(guest);
  await guest.reload();
  const said = guest.getByTestId('join-said');
  // The region is on the page before it has anything to say
  await expect(said).toHaveAttribute('role', 'status');
  await expect(said).toBeEmpty();
  await guest.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
  await guest.getByRole('button', { name: 'Pick the song Neon Skyline' }).click();

  await guest.getByRole('button', { name: 'Sign up as Dana' }).click();

  const heading = guest.getByRole('heading', { name: 'You are signed up' });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(said).toContainText('You are signed up for “Neon Skyline”.');

  // Taking it back says so too, with the keyboard on those words
  await guest.getByRole('button', { name: 'Take back: Neon Skyline' }).click();
  await guest.getByRole('button', { name: 'Yes, take it back' }).click();
  const tookBack = guest.getByTestId('join-took-back');
  await expect(tookBack).toBeFocused();
  await expect(tookBack).toBeInViewport({ ratio: 1 });
  await expect(said).toContainText('You took “Neon Skyline” back.');

  await guest.context().close();
});

test('a guest whose own song is on is told so, and is not asked to cheer for themselves', async ({
  page: host,
  browser,
}) => {
  const guest = await hostAndGuest(browser, host);
  await guest.getByRole('textbox', { name: 'Your name' }).fill('Dana');
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
  await guest.getByRole('button', { name: 'Pick the song Neon Skyline' }).click();
  await guest.getByRole('button', { name: 'Sign up as Dana' }).click();
  await expect(guest.getByRole('heading', { name: 'You are signed up' })).toBeVisible();

  await host.getByRole('button', { name: /^Add Dana to the queue/ }).click();
  await host.getByRole('button', { name: 'Start the song' }).click();

  const turn = guest.getByTestId('join-your-turn');
  await expect(turn).toContainText('You are on', { timeout: 20_000 });
  await expect(turn).toContainText('Neon Skyline');
  await expect(guest.getByTestId('join-said')).toContainText('You are on.');
  await expect(guest.getByTestId('join-now')).toContainText('Dana · Neon Skyline · You');
  // The sign-up is no longer news, and nothing stands over an empty list
  await expect(guest.getByRole('heading', { name: 'You are signed up' })).toHaveCount(0);
  await expect(guest.getByTestId('join-yours')).toHaveCount(0);
  // The room cheers them on: their own phone has no bar for it
  await expect(guest.getByTestId('join-cheer')).toHaveCount(0);
  expect(await sidewaysOverflow(guest)).toBe(0);
  expect(await violations(guest)).toEqual([]);

  await guest.context().close();
});

test('a phone on slow wifi is told the page is opening, not shown a black screen', async ({
  page: host,
  browser,
}) => {
  const { guest, address } = await hostAndPhone(browser, host);
  let arrive = (): void => {};
  const held = new Promise<void>((resolve) => (arrive = resolve));
  await guest.route(PAGE_SCRIPT, async (route) => {
    await held;
    await route.continue();
  });

  await guest.goto(address);

  const opening = guest.getByTestId('join-opening');
  await expect(opening.getByRole('heading', { level: 1, name: 'Karaoke night' })).toBeVisible();
  await expect(opening.getByRole('status')).toHaveText('Opening the sign-up page…');
  expect(await violations(guest)).toEqual([]);

  arrive();

  await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeVisible();
  await expect(opening).toHaveCount(0);

  await guest.context().close();
});

test('a page that never arrives says so in plain words and opens on a second try', async ({
  page: host,
  browser,
}) => {
  const { guest, address } = await hostAndPhone(browser, host);
  // The venue's wifi drops the page's script, the first time and the try after it
  await guest.route(PAGE_SCRIPT, (route) => route.abort());

  await guest.goto(address);

  const notOpen = guest.getByTestId('join-did-not-open');
  await expect(notOpen.getByRole('alert')).toContainText('This page did not open');
  await expect(notOpen.getByRole('alert')).toContainText('The connection may have dropped');
  // None of the studio's error screen, and none of the error's own text
  await expect(guest.getByText('Karaoke Studio Error')).toHaveCount(0);
  await expect(guest.getByText(/dynamically imported module/)).toHaveCount(0);
  expect(await sidewaysOverflow(guest)).toBe(0);
  expect(await violations(guest)).toEqual([]);

  await guest.unroute(PAGE_SCRIPT);
  await guest.getByRole('button', { name: 'Try again' }).click();

  await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeVisible();

  await guest.context().close();
});

test('an address typed with a slip still opens the sign-up page, and a wrong code can be put right', async ({
  page: host,
  browser,
}) => {
  const { guest, address } = await hostAndPhone(browser, host);
  const code = new URL(address).searchParams.get('join') as string;

  // Without the question mark, as a path, and in two halves: each used to end on a white
  // page with the raw text of an error, or at the studio's front page
  for (const typed of [
    `/join=${code}`,
    `/join/${code}`,
    `/?join=${code.slice(0, 4)}-${code.slice(4)}`,
  ]) {
    await guest.goto(typed);
    await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeVisible();
    // The code as the venue wrote it, whatever was typed into the middle of it
    expect(new URL(guest.url()).searchParams.get('join')?.replace('-', '')).toBe(code);
  }

  // One wrong letter: the page says it opens by itself, and takes the code again
  const wrong = `${code.slice(0, -1)}${code.endsWith('2') ? '3' : '2'}`;
  await guest.goto(`/?join=${wrong}`);
  await expect(guest.getByTestId('join-ended')).toContainText('this page opens by itself');
  const field = guest.getByRole('textbox', { name: 'The code on the screen' });
  await expect(field).toHaveValue(wrong);
  await field.fill(code.toLowerCase());
  await guest.getByRole('button', { name: 'Use this code' }).click();
  await expect(guest.getByRole('textbox', { name: 'Your name' })).toBeVisible();
  await guest.context().close();
});

test.describe('a sign-up the host does not keep', () => {
  test('is said in words on the guest’s phone, where the song used to vanish', async ({
    page: host,
    browser,
  }) => {
    const guest = await hostAndGuest(browser, host);
    await guest.getByRole('textbox', { name: 'Your name' }).fill('Lee');
    await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
    await guest.getByRole('button', { name: 'Pick the song Harbor Lights' }).click();
    await guest.getByRole('button', { name: 'Sign up as Lee' }).click();
    await expect(guest.getByRole('heading', { name: 'You are signed up' })).toBeVisible();
    await expect(guest.getByTestId('join-pending')).toContainText('Now tell the host');

    // The host turns the sign-up away and does not undo it: the server hears when the
    // notice that offers Undo has left, ten seconds on
    await host.getByRole('button', { name: /^Turn away Lee/ }).click();

    await expect(guest.getByTestId('join-gone')).toContainText(
      'The host did not add “Harbor Lights”. Ask them, or pick another song.',
      { timeout: 30_000 }
    );
    // Nothing is signed up any more, and the page says so by not saying it is
    await expect(guest.getByRole('heading', { name: 'You are signed up' })).toHaveCount(0);
    await expect(guest.getByRole('heading', { name: 'Your song', exact: true })).toBeVisible();
    await guest.context().close();
  });
});

test.describe('a name that is already singing tonight', () => {
  // The venue answers 409 and the phone asks whether that is the guest
  test.use({ expectedProblems: /\b409\b/ });

  test('is asked about in view of the keyboard, and “That’s me” signs the guest up @phone', async ({
    page: host,
    browser,
  }) => {
    const { guest, address } = await hostAndPhone(browser, host);
    // The host has Dana in the queue already
    await host.getByRole('textbox', { name: 'Singer' }).fill('Dana');
    await host.getByRole('tab', { name: 'Library' }).click();
    // The name counts as held once the server has the queue, which the host screen saves a
    // moment after the press
    const saved = host.waitForResponse(
      (answer) => answer.request().method() === 'PUT' && answer.url().includes('/api/show/night')
    );
    await host.getByRole('button', { name: 'Add the song Harbor Lights' }).click();
    await expect(host.getByTestId('show-queue').getByRole('listitem')).toContainText('Dana');
    await saved;

    await guest.setViewportSize({ width: 375, height: 667 });
    await guest.goto(address);
    await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
    await guest.getByRole('button', { name: 'Pick the song Neon Skyline' }).click();
    // The name is asked for in the confirm, with the keyboard up: Enter sends it
    await guest.getByRole('textbox', { name: 'Your name' }).fill('Dana');
    await guest.keyboard.press('Enter');

    const question = guest.getByTestId('join-name-taken');
    await expect(question).toBeInViewport({ ratio: 1 });
    await expect(question).toBeFocused();
    await expect(guest.getByRole('button', { name: 'That’s me' })).toBeInViewport({ ratio: 1 });
    await expect(guest.getByRole('button', { name: 'Change my name' })).toBeInViewport({
      ratio: 1,
    });
    await expect(guest.getByTestId('join-said')).toContainText('Is that you?');
    expect(await sidewaysOverflow(guest)).toBe(0);

    await guest.getByRole('button', { name: 'That’s me' }).click();

    await expect(guest.getByRole('heading', { name: 'You are signed up' })).toBeVisible();
    await expect(guest.getByTestId('join-name-taken')).toHaveCount(0);
    await guest.context().close();
  });
});
