/**
 * What somebody new meets: a studio with no songs offers a demo song that opens at once and
 * plays, a song can be kept as a favourite, a song being made is announced when it is
 * ready, and a studio behind a passphrase can be signed out of.
 */

import type { Page } from '@playwright/test';
import { FRESH, LOCKED, OPEN, PASSPHRASES } from './support/servers';
import { expect, headline, player, sidewaysOverflow, songTime, test } from './support/fixtures';

const DEMO = { id: 'demo-song', title: 'Neon Skyline', firstLineAt: 6.0, seconds: 62 };

/** Opens the demo song from the home screen's "How it works", as a first visit does. */
async function tryDemoSong(page: Page): Promise<void> {
  await page.goto('/');
  await expect(headline(page)).toBeVisible();
  await page.getByRole('button', { name: 'Try the demo song' }).click();
  await expect(page.getByRole('heading', { level: 1, name: DEMO.title })).toBeVisible();
  await expect(page.getByTestId('stage-frame')).toBeVisible();
}

test.describe('a studio with no songs yet @everywhere', () => {
  test.use({ baseURL: FRESH.url });

  test('offers the demo song, which opens as a whole song with sound', async ({ page }) => {
    await tryDemoSong(page);

    await expect(page).toHaveURL(/[?&]project=demo-song\b/);
    await expect(page.getByTestId('song-header')).toContainText('Demo song · 12 lines');
    // Nothing separated its stems, and its badge does not claim a model did
    await expect(page.getByTestId('stems-badge')).toContainText('Custom stems');
    await expect(
      page.getByRole('button', { name: /City lights are humming low tonight: jump to this line/ })
    ).toBeVisible();
    await expect
      .poll(() => player(page).evaluate((audio: HTMLAudioElement) => audio.duration))
      .toBeCloseTo(DEMO.seconds, 0);
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test('keeps a song as a favourite under the nickname, across a reload', async ({
    page,
  }, testInfo) => {
    // A nickname of this test's own: other browsers' favourites are other people's
    const nickname = `Heart ${testInfo.project.name}`;
    await page.addInitScript((name) => localStorage.setItem('karaoke_user_name', name), nickname);
    await page.request.post('/api/demo-song');
    await page.goto('/');
    const heart = page.getByRole('button', { name: `Favorite: ${DEMO.title}` });
    await expect(heart).toHaveAttribute('aria-pressed', 'false');

    await heart.click();

    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('tab', { name: 'Favorites 1 song' })).toBeVisible();

    // Kept by the server, not by this page
    await page.reload();
    await page.getByRole('tab', { name: 'Favorites 1 song' }).click();
    const favorites = page.getByRole('tabpanel');
    await expect(favorites.getByRole('button', { name: DEMO.title, exact: true })).toBeVisible();

    await favorites.getByRole('button', { name: `Favorite: ${DEMO.title}` }).click();
    await expect(page.getByText('No favorites yet')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Favorites 0 songs' })).toBeVisible();
  });
});

test.describe('the demo song', () => {
  test.use({ baseURL: FRESH.url });

  test('plays, and the stage sings its first line', async ({ page }) => {
    await tryDemoSong(page);
    await page
      .getByRole('button', { name: /City lights are humming low tonight: jump to this line/ })
      .click();
    await expect.poll(() => songTime(page)).toBeCloseTo(DEMO.firstLineAt, 0);

    await page.getByRole('button', { name: 'Start playback' }).click();

    await expect.poll(() => songTime(page)).toBeGreaterThan(DEMO.firstLineAt + 1);
    const stage = page.getByTestId('stage-frame');
    await expect(stage).toContainText(/city/i);
    await expect(stage.locator('.ks-word-sung').first()).toBeAttached();
    await page.getByRole('button', { name: 'Pause playback' }).click();
  });
});

test.describe('a studio with no songs yet, on a phone @phone', () => {
  test.use({ baseURL: FRESH.url });

  test('the demo song’s row and its heart fit the screen', async ({ page }) => {
    await page.request.post('/api/demo-song');
    await page.goto('/');
    const heart = page.getByRole('button', { name: `Favorite: ${DEMO.title}` });
    await heart.scrollIntoViewIfNeeded();

    const box = await heart.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('tab', { name: /Favorites/ })).toBeVisible();
    expect(await sidewaysOverflow(page)).toBe(0);
  });
});

test.describe('a song that is being made @everywhere', () => {
  test.use({ baseURL: OPEN.url });

  test('its screen says what happens when it is ready', async ({ page }) => {
    await page.goto('/?project=demo_processing');

    await expect(page.getByTestId('ready-notice')).toContainText(
      'When the song is ready the studio says so'
    );
    await expect(
      page.getByRole('button', { name: 'Try the demo song while you wait' })
    ).toBeVisible();
    expect(await sidewaysOverflow(page)).toBe(0);
  });
});

test.describe('a song that has just been made @everywhere', () => {
  // The answer below is put in the server's place, which WebKit only allows on a page that
  // no service worker controls
  test.use({ baseURL: OPEN.url, serviceWorkers: 'block' });

  test('is announced in the library when it is ready, with a way to open it', async ({ page }) => {
    // This browser is waiting for the song, and the server now says it is ready
    await page.addInitScript(() =>
      localStorage.setItem('karaoke_watched_songs', JSON.stringify(['demo_processing']))
    );
    await page.route('**/api/project/demo_processing/status', (route) =>
      route.fulfill({
        json: { id: 'demo_processing', status: 'ready', progress: 100, title: 'Glasshouse' },
      })
    );
    await page.goto('/');

    await expect(page.getByText('Glasshouse is ready to sing')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Open the song' })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('karaoke_watched_songs')))
      .toBeNull();
  });
});

test.describe('signing out @everywhere', () => {
  // Signed out, the studio's requests are answered 401, which is the point
  test.use({ baseURL: LOCKED.url, expectedProblems: /\b401\b/ });

  test('leaves no sign-in behind: the passphrase is asked for again', async ({ page }) => {
    await page.goto('/');
    const welcome = page.getByRole('dialog', { name: 'Welcome to Karaoke Studio' });
    await welcome.getByRole('textbox', { name: 'Studio passphrase' }).fill(PASSPHRASES.studio);
    await welcome.getByRole('textbox', { name: 'Your nickname' }).fill('Leaver');
    await welcome.getByRole('button', { name: 'Enter Studio' }).click();
    await expect(welcome).toBeHidden();
    expect((await page.request.get('/api/projects?summary=1')).status()).toBe(200);

    await page.getByRole('button', { name: /Logged in as Leaver/ }).click();
    await page
      .getByRole('dialog', { name: 'Switch Profile' })
      .getByRole('button', { name: 'Sign out' })
      .click();

    await expect(welcome).toBeVisible();
    await expect(welcome.getByRole('textbox', { name: 'Your nickname' })).toHaveValue('');
    // The cookie went with it: the page's own requests are turned away too
    expect((await page.request.get('/api/projects?summary=1')).status()).toBe(401);
    await page.reload();
    await expect(welcome).toBeVisible();
  });
});
