/**
 * Accessibility as a browser computes it: axe-core over each screen, laid out and styled
 * (contrast, names, roles, focus order), at WCAG 2.1 A and AA.
 */

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { LOCKED } from './support/servers';
import { expect, headline, openSong, test } from './support/fixtures';

// Known and not yet fixed: about fifteen controls whose accessible name does not contain
// the words they show (WCAG 2.5.3, Label in Name), which matters to people who speak a
// control's label to press it. Examples: a timeline line is named "Jump to line / Select
// line: ...", a singer chip showing "S1" is named "Singer: Singer 1 / Lead ...", the
// library tabs show "My Songs 7" and are named "My Songs (7)". Renaming them changes names
// the unit tests pin, so it is its own piece of work; take the rule out of this list when
// it is done. Every other rule is held at zero.
const NOT_YET = ['label-content-name-mismatch'];

async function violations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .disableRules(NOT_YET)
    .analyze();
  return results.violations.flatMap((violation) =>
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
    await expect(page.getByRole('button', { name: /Jump to line.*City lights/ })).toBeVisible();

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
    await page.goto('/?show=1');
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
