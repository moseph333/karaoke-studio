/**
 * What's new: the page of release notes, and the banner a returning visitor sees when the
 * server is newer than the version this browser last saw.
 */

import { violations } from './support/axe';
import { expect, headline, sidewaysOverflow, test } from './support/fixtures';

test.describe("What's new", () => {
  test('opens from the address and lists a release', async ({ page }) => {
    await page.goto('/?whats-new=1');

    await expect(page.getByRole('heading', { name: "What's new" })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Features' }).first()).toBeVisible();
    expect(await sidewaysOverflow(page)).toBe(0);
    expect(await violations(page)).toEqual([]);
  });

  test('opens from Help', async ({ page }) => {
    await page.goto('/');
    await expect(headline(page)).toBeVisible();
    await page.getByRole('button', { name: /help and studio usage guide/i }).click();
    await page.getByRole('button', { name: "What's new" }).click();

    await expect(page.getByRole('heading', { name: "What's new" })).toBeVisible();
  });

  test('stays away on a first visit', async ({ page }) => {
    await page.goto('/');
    await expect(headline(page)).toBeVisible();

    await expect(page.getByRole('status', { name: "What's new" })).toHaveCount(0);
  });

  test('shows a banner when this browser last saw an older version', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('karaoke_whats_new_seen', '0.0.0');
    });
    await page.goto('/');
    await expect(headline(page)).toBeVisible();

    const banner = page.getByRole('status', { name: "What's new" });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('link', { name: /see what's new/i })).toBeVisible();
    expect(await sidewaysOverflow(page)).toBe(0);

    await banner.getByRole('link', { name: /see what's new/i }).click();
    await expect(page.getByRole('heading', { name: "What's new" })).toBeVisible();
    await expect(page.getByRole('status', { name: "What's new" })).toHaveCount(0);
  });

  test('the banner fits a phone @phone', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('karaoke_whats_new_seen', '0.0.0');
    });
    await page.goto('/');
    await expect(page.getByRole('status', { name: "What's new" })).toBeVisible();
    expect(await sidewaysOverflow(page)).toBe(0);
  });
});
