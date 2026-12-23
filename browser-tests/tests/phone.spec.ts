/**
 * On a phone: layout that only a real browser lays out. Runs in a phone-sized Chromium and
 * a phone-sized WebKit (the engine of every browser on an iPhone).
 */

import type { Page } from '@playwright/test';
import { SONG } from './support/servers';
import {
  showAt,
  expect,
  headline,
  openSong,
  player,
  sidewaysOverflow,
  test,
} from './support/fixtures';

interface SmallControl {
  what: string;
  width: number;
  height: number;
}

/**
 * Controls on screen that a finger would miss: a tap area under 44 px in either direction.
 * The tap area is the control's own box, or the box of a wrapper that takes the tap for it
 * (a library row opens its song wherever it is touched, and shows a pointer for it).
 */
const smallControls = (page: Page): Promise<SmallControl[]> =>
  page.evaluate(() => {
    const controls = document.querySelectorAll<HTMLElement>(
      'button, a[href], input:not([type="hidden"]), select, textarea, [role="tab"], [role="switch"], [role="slider"]'
    );
    const tapArea = (control: HTMLElement): DOMRect => {
      let area = control.getBoundingClientRect();
      let wrapper = control.parentElement;
      for (let level = 0; wrapper && level < 3; level += 1, wrapper = wrapper.parentElement) {
        const takesTheTap =
          wrapper.tagName === 'LABEL' || getComputedStyle(wrapper).cursor === 'pointer';
        if (takesTheTap) area = wrapper.getBoundingClientRect();
      }
      return area;
    };
    const found: { what: string; width: number; height: number }[] = [];
    for (const control of controls) {
      const box = control.getBoundingClientRect();
      const style = getComputedStyle(control);
      const shown =
        box.width > 0 &&
        box.height > 0 &&
        style.visibility !== 'hidden' &&
        style.pointerEvents !== 'none' &&
        !control.closest('[aria-hidden="true"], [inert]');
      // A visually hidden input stands behind a label that is the real target
      const standIn = style.position === 'absolute' && (box.width <= 1 || style.opacity === '0');
      if (!shown || standIn) continue;
      const area = tapArea(control);
      if (area.width < 43.5 || area.height < 43.5) {
        const name =
          control.getAttribute('aria-label') ?? control.textContent?.trim().slice(0, 40) ?? '';
        found.push({
          what: `${control.tagName.toLowerCase()} "${name}"`,
          width: Math.round(area.width),
          height: Math.round(area.height),
        });
      }
    }
    return found;
  });

/** Text fields whose text is under 16 px: an iPhone zooms the page in when one is focused. */
const smallFields = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('input, select, textarea')]
      .filter((field) => {
        const box = field.getBoundingClientRect();
        const type = field.getAttribute('type') ?? 'text';
        const typed = !['checkbox', 'radio', 'range', 'color', 'file', 'hidden'].includes(type);
        return typed && box.width > 1 && parseFloat(getComputedStyle(field).fontSize) < 16;
      })
      .map(
        (field) => field.getAttribute('aria-label') ?? field.getAttribute('name') ?? field.tagName
      )
  );

test.describe('on a phone @phone', () => {
  test('the home screen fits the screen, with finger-sized controls', async ({ page }) => {
    await page.goto('/');
    await expect(headline(page)).toBeVisible();
    await expect(page.getByRole('button', { name: SONG.title, exact: true })).toBeVisible();

    expect(await sidewaysOverflow(page)).toBe(0);
    expect(await smallControls(page)).toEqual([]);
    expect(await smallFields(page)).toEqual([]);
  });

  test('Run a show is on the first screen, whole, for a host who came to run one', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(headline(page)).toBeVisible();

    await expect(page.getByRole('button', { name: 'Run a show' })).toBeInViewport({ ratio: 1 });
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test('the header stays at the top while the page scrolls', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: SONG.title, exact: true })).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

    const header = await page.getByRole('banner').boundingBox();
    expect(header?.y).toBeGreaterThanOrEqual(0);
    expect(header?.y).toBeLessThan(2);
  });

  test('the studio shows the stage above the player, and nothing sticks out', async ({ page }) => {
    // A first visit, with the first-song steps showing: they come after the stage on a
    // phone, so the stage of a song just opened is not pushed under the player
    await openSong(page);
    await expect(page.getByRole('region', { name: 'Your first song' })).toBeAttached();

    const viewport = page.viewportSize()!;
    const stage = (await page.getByTestId('stage-frame').boundingBox())!;
    const dock = (await page.getByTestId('transport-dock').boundingBox())!;
    // The whole stage is on screen, above the player pinned to the bottom
    expect(stage.y).toBeGreaterThanOrEqual(0);
    expect(stage.y + stage.height).toBeLessThanOrEqual(dock.y + 1);
    expect(dock.y + dock.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(stage.width).toBeLessThanOrEqual(viewport.width);
    expect(await sidewaysOverflow(page)).toBe(0);
    expect(await smallControls(page)).toEqual([]);
    expect(await smallFields(page)).toEqual([]);
  });

  test('a line on the stage that is pressed to play from it is tall enough to hit', async ({
    page,
  }) => {
    await openSong(page);
    // A moment with a line being sung and the next one under it
    await player(page).evaluate((audio: HTMLAudioElement) => {
      audio.currentTime = 8;
    });
    const line = page.getByTestId('stage-frame').locator('.ks-row-button:not([aria-hidden])');
    await expect(line.first()).toBeVisible();

    // The row itself is about 17 px tall at this width: its box is grown to a pointer's
    // least size (WCAG 2.5.8), and the words stay inside it
    const box = (await line.first().boundingBox())!;
    const words = (await line.first().locator('.ks-words').boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(24);
    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(words.y).toBeGreaterThanOrEqual(box.y);
    expect(words.y + words.height).toBeLessThanOrEqual(box.y + box.height);
  });

  test('the studio’s tabs lead to the timeline and the mix', async ({ page }) => {
    await openSong(page);
    const tabs = page.getByRole('tablist').first();

    await tabs.getByRole('tab', { name: /timeline/i }).click();
    await expect(
      page.getByRole('button', { name: /City lights.*: jump to this line/ })
    ).toBeVisible();

    await tabs.getByRole('tab', { name: /mix/i }).click();
    await expect(page.getByRole('region', { name: 'Audio mix' })).toBeVisible();
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test('a control the keyboard moves to is not left under the pinned bars or the player', async ({
    page,
  }) => {
    const capabilities = page.waitForResponse((answer) =>
      answer.url().includes('/api/capabilities')
    );
    await openSong(page);
    await page.getByRole('tablist').first().getByRole('tab', { name: /mix/i }).click();
    await expect(page.getByRole('region', { name: 'Audio mix' })).toBeVisible();
    // The panels grow when what the server can do arrives and when their pictures load. A
    // row that arrives above a control the keyboard is on pushes it down, and WebKit does
    // not hold the page still for that as Chromium does, so on a slow run the control was
    // found under the player through no fault of where the Tab had put it. The walk
    // starts once the page has stopped growing.
    await capabilities;
    await page.waitForFunction(() => [...document.images].every((picture) => picture.complete));
    await expect
      .poll(
        async () => {
          const height = () => page.evaluate(() => document.documentElement.scrollHeight);
          const before = await height();
          await page.waitForTimeout(400);
          return (await height()) === before;
        },
        { timeout: 15_000 }
      )
      .toBe(true);

    // Tab through the Mix & Look panels, which are taller than the screen. After each
    // press, what is drawn at the middle of the focused control must not be the header,
    // the tab list or the player, which are pinned over the page
    const covered: string[] = [];
    for (let press = 0; press < 45; press += 1) {
      await page.keyboard.press('Tab');
      const hidden = await page.evaluate(async () => {
        // WebKit brings the control the focus moved to into view from a timer it starts at
        // that moment, not during the key press, and Playwright's next call can reach the
        // page before that timer. On a busy runner it did, and a look option was found
        // under the player a moment before the page moved. A timer of the page's own,
        // started after WebKit's, runs after it.
        await new Promise((afterTheReveal) => setTimeout(afterTheReveal, 0));
        const pinned = 'header, [role="tablist"], [data-testid="transport-dock"]';
        const control = document.activeElement as HTMLElement | null;
        if (!control || control === document.body || control.closest(pinned)) return null;
        const box = control.getBoundingClientRect();
        // A visually hidden input stands behind a label; a panel taller than the screen
        // cannot be shown whole
        if (box.width <= 1 || box.height <= 1 || box.height > window.innerHeight / 2) return null;
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        if (!hit?.closest(pinned)) return null;
        const name =
          control.getAttribute('aria-label') ?? control.textContent?.trim().slice(0, 40) ?? '';
        return `${name} at ${Math.round(box.y)}-${Math.round(box.bottom)}`;
      });
      if (hidden) covered.push(hidden);
    }
    expect(covered).toEqual([]);
  });

  test('the host screen of a show fits a phone', async ({ page }) => {
    await page.goto(showAt());
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/host screen/i);

    expect(await sidewaysOverflow(page)).toBe(0);
    expect(await smallControls(page)).toEqual([]);
    expect(await smallFields(page)).toEqual([]);
  });
});
