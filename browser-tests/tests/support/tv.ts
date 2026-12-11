/**
 * A stage window by itself, for tests about what the TV draws: a scene is sent to it as a
 * show's host screen sends one, over the stage link, without a host screen or a night.
 */

import type { Page } from '@playwright/test';

/** A scene of the stage link (`frontend/src/utils/stageLink.ts`), as plain data. A time
 *  the host would read off its clock is given as `{ in: seconds }` from now. */
export type Scene = Record<string, unknown>;

/** Opens a stage window of the size given and waits for it to be there. */
export async function openTv(page: Page, size = { width: 1280, height: 720 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto('/?stage=1');
  await page.getByTestId('stage-window').waitFor();
}

/** Sends the stage window a scene. A second channel of the same page reaches the window's
 *  own, as a host screen's would. */
export async function showOnTv(tv: Page, scene: Scene): Promise<void> {
  await tv.evaluate((sent) => {
    const now = Date.now();
    const timed = Object.fromEntries(
      Object.entries(sent).map(([key, value]) => {
        const later = (value as { in?: number } | null)?.in;
        return [key, typeof later === 'number' ? now + later * 1000 : value];
      })
    );
    const channel = new BroadcastChannel('karaoke-stage');
    channel.postMessage({ type: 'scene', from: 'a-test-host', scene: timed });
    channel.close();
  }, scene);
  await tv.locator(`[data-testid="stage-window"][data-scene="${String(scene.kind)}"]`).waitFor();
}

export interface CardWords {
  /** Words that reach past an edge of the screen. */
  offScreen: string[];
  /** Words that lie under the sign-up code. */
  underCode: string[];
  /** Each line of text on the card with the size it is drawn at, in px. */
  sizes: Record<string, number>;
}

/** Where every piece of text on the card is, measured as the browser laid it out. */
export function cardWords(tv: Page): Promise<CardWords> {
  return tv.evaluate(() => {
    const main = document.querySelector('[data-testid="stage-window"]')!;
    const code = main.querySelector('[data-testid="stage-sign-up"]');
    const codeBox = code?.getBoundingClientRect();
    const found: CardWords = { offScreen: [], underCode: [], sizes: {} };
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const element = node.parentElement;
      if (!text || !element || seen.has(element)) continue;
      seen.add(element);
      // The fill-the-screen prompt is the window's, not the card's, and words for a screen
      // reader take no room
      if (element.closest('button, .sr-only')) continue;
      // What of it can be seen: a line that is cut short is drawn only as far as the
      // element that cuts it, though its own box runs on
      const whole = element.getBoundingClientRect();
      const box = { left: whole.left, right: whole.right, top: whole.top, bottom: whole.bottom };
      for (let cut = element.parentElement; cut && cut !== main; cut = cut.parentElement) {
        if (getComputedStyle(cut).overflow === 'visible') continue;
        const within = cut.getBoundingClientRect();
        box.left = Math.max(box.left, within.left);
        box.right = Math.min(box.right, within.right);
        box.top = Math.max(box.top, within.top);
        box.bottom = Math.min(box.bottom, within.bottom);
      }
      if (box.right <= box.left || box.bottom <= box.top) continue;
      const said = text.slice(0, 40);
      found.sizes[said] = Math.round(parseFloat(getComputedStyle(element).fontSize) * 10) / 10;
      if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) {
        found.offScreen.push(said);
      }
      if (codeBox && !code!.contains(element)) {
        const apart =
          box.right <= codeBox.left ||
          box.left >= codeBox.right ||
          box.bottom <= codeBox.top ||
          box.top >= codeBox.bottom;
        if (!apart) found.underCode.push(said);
      }
    }
    return found;
  });
}
