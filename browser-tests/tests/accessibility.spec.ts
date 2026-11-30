/**
 * Accessibility as a browser computes it: axe-core over each screen, laid out and styled
 * (contrast, names, roles, focus order), at WCAG 2.1 A and AA.
 */

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { LOCKED } from './support/servers';
import { showAt, expect, headline, openSong, test } from './support/fixtures';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const LABEL_IN_NAME = 'label-content-name-mismatch';

// A word on the stage is drawn twice, one over the other: the word, and the lit fill that
// sweeps across it as it is sung. axe reads both and wants "City City" in a name that says
// "City" once, as the stage shows it. Those buttons are left out of that one rule; every
// other control is held to it (a name that contains the words the control shows, WCAG
// 2.5.3), and the word buttons to every other rule.
const DRAWN_TWICE = '.ks-word';

async function violations(page: Page): Promise<string[]> {
  const general = await new AxeBuilder({ page })
    .withTags(WCAG)
    .disableRules([LABEL_IN_NAME])
    .analyze();
  const labels = await new AxeBuilder({ page })
    .withRules([LABEL_IN_NAME])
    .exclude(DRAWN_TWICE)
    .analyze();
  return [...general.violations, ...labels.violations].flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')} (${violation.help})`)
  );
}

// The sign-in screen's requests are answered 401 until somebody signs in
test.use({ expectedProblems: /\b401\b/ });

test.describe('accessibility', () => {
  test('the home screen', async ({ page }) => {
    await page.goto('/');
    await expect(headline(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Neon Skyline', exact: true })).toBeVisible();

    expect(await violations(page)).toEqual([]);
  });

  test('the studio with a song open', async ({ page }) => {
    await openSong(page);
    await expect(
      page.getByRole('button', { name: /City lights.*: jump to this line/ })
    ).toBeVisible();

    expect(await violations(page)).toEqual([]);
  });

  test('the studio while a song plays', async ({ page }) => {
    await openSong(page);
    await page.getByRole('button', { name: /City lights.*: jump to this line/ }).click();
    await page.getByRole('button', { name: 'Start playback' }).click();
    // The line being sung is on stage, word by word
    await expect(page.getByTestId('stage-frame').locator('.ks-word').first()).toBeVisible();
    await page.getByRole('button', { name: 'Pause playback' }).click();

    expect(await violations(page)).toEqual([]);
  });

  test('practice', async ({ page }) => {
    await page.goto('/?project=demo&practice=1');
    await expect(page.getByRole('list', { name: 'Parts of the song' })).toBeVisible();

    expect(await violations(page)).toEqual([]);
  });

  test('the song check-up', async ({ page }) => {
    await openSong(page);
    await page.getByRole('button', { name: /^Song check-up/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    expect(await violations(page)).toEqual([]);
  });

  test('the home screen with Advanced options open', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Advanced options/ }).click();
    await expect(page.getByRole('button', { name: /^Advanced options/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );

    expect(await violations(page)).toEqual([]);
  });

  test('the export dialog', async ({ page }) => {
    await openSong(page);
    await page.getByRole('button', { name: 'Open export dialog' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    expect(await violations(page)).toEqual([]);
  });

  test('help', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Help and studio usage guide/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();

    expect(await violations(page)).toEqual([]);
  });

  test('the host screen of a show, with a queue', async ({ page }) => {
    await page.goto(showAt());
    await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
    await page.getByRole('tab', { name: 'Library' }).click();
    await page.getByRole('button', { name: 'Add the song Neon Skyline' }).click();
    await expect(page.getByRole('region', { name: 'Up next' })).toBeVisible();

    expect(await violations(page)).toEqual([]);
  });

  test('the sign-in', async ({ page }) => {
    await page.goto(`${LOCKED.url}/`);
    await expect(page.getByRole('dialog', { name: 'Welcome to Karaoke Studio' })).toBeVisible();

    expect(await violations(page)).toEqual([]);
  });
});
