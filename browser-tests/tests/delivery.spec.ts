/**
 * How the studio is delivered: what a visit costs in bytes, what the browser may keep, and
 * that the page takes nothing from other sites. The budgets are ceilings with some room
 * above today's numbers; one that fails means a visit just got heavier, which should be a
 * decision and not an accident.
 */

import type { Page, Response } from '@playwright/test';
import { SONG } from './support/servers';
import { expect, headline, openSong, test } from './support/fixtures';

const KB = 1024;
const BUDGET = {
  // What the first screen cannot start without, as sent (compressed). Today: 141 and 25 kB
  entryScript: 165 * KB,
  styles: 32 * KB,
  // The home screen's pictures for the demo library's six covers. Today: 16 kB at 1x
  homePictures: 60 * KB,
  // The stage's backdrop for the demo song. Today: 16 kB; a real cover is 20 to 190 kB
  backdrop: 120 * KB,
};

interface Sent {
  url: string;
  type: string;
  bytes: number;
  encoding: string;
  cache: string;
}

/** Records what each response of the page cost on the wire. */
function record(page: Page): Sent[] {
  const sent: Sent[] = [];
  page.on('requestfinished', async (request) => {
    const response: Response | null = await request.response();
    if (!response) return;
    const sizes = await request.sizes().catch(() => null);
    const headers = response.headers();
    sent.push({
      url: response.url(),
      type: headers['content-type'] ?? '',
      bytes: sizes?.responseBodySize ?? 0,
      encoding: headers['content-encoding'] ?? '',
      cache: headers['cache-control'] ?? '',
    });
  });
  return sent;
}

const total = (sent: Sent[]) => sent.reduce((sum, item) => sum + item.bytes, 0);

test.describe('delivery', () => {
  test('the first screen stays within its script, style and picture budgets', async ({ page }) => {
    const sent = record(page);
    await page.goto('/');
    await expect(headline(page)).toBeVisible();
    await page.waitForLoadState('networkidle');

    const entry = sent.filter((item) => /\/assets\/index-[^/]+\.js$/.test(item.url));
    const styles = sent.filter((item) => /\/assets\/index-[^/]+\.css$/.test(item.url));
    const pictures = sent.filter((item) => item.type.startsWith('image/webp'));
    expect(entry).toHaveLength(1);
    expect(entry[0].encoding).toBe('gzip');
    expect(entry[0].bytes).toBeLessThan(BUDGET.entryScript);
    expect(total(styles)).toBeLessThan(BUDGET.styles);
    expect(pictures.length).toBeGreaterThan(0);
    expect(total(pictures)).toBeLessThan(BUDGET.homePictures);
  });

  test('scripts and styles may be kept for good, the page is asked for every time', async ({
    page,
  }) => {
    const sent = record(page);
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const assets = sent.filter((item) => /\/assets\/.+\.(js|css|woff2)$/.test(item.url));
    expect(assets.length).toBeGreaterThan(3);
    for (const asset of assets) {
      expect(asset.cache, asset.url).toBe('public, max-age=31536000, immutable');
    }
    const document = sent.find((item) => item.type.startsWith('text/html'));
    expect(document?.cache).toBe('no-cache');
    expect(document?.encoding).toBe('gzip');
  });

  test('the page takes nothing from other sites', async ({ page }) => {
    const elsewhere: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith('http') && url.hostname !== '127.0.0.1')
        elsewhere.push(request.url());
    });

    await page.goto('/');
    await expect(headline(page)).toBeVisible();
    await openSong(page);
    await page.waitForLoadState('networkidle');

    expect(elsewhere).toEqual([]);
  });

  test('the page is sent with its security headers', async ({ page }) => {
    const response = await page.goto('/');
    const headers = response!.headers();

    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toContain('microphone=(self)');
  });

  test('the stage backdrop is small and is not sent again to a browser that has it', async ({
    page,
  }) => {
    const address = `/api/project/${SONG.id}/backdrop?aspect=16:9&look=marquee`;

    const first = await page.request.get(address);
    expect(first.status()).toBe(200);
    expect(first.headers()['content-type']).toBe('image/webp');
    expect((await first.body()).length).toBeLessThan(BUDGET.backdrop);

    const again = await page.request.get(address, {
      headers: { 'If-None-Match': first.headers()['etag'] },
    });
    expect(again.status()).toBe(304);
    expect((await again.body()).length).toBe(0);
  });

  test('a song’s sound can be read from the middle, as a player seeking does', async ({ page }) => {
    const song = await (await page.request.get(`/api/project/${SONG.id}`)).json();

    const part = await page.request.get(song.master_audio_url, {
      headers: { Range: 'bytes=100000-100999' },
    });

    expect(part.status()).toBe(206);
    expect((await part.body()).length).toBe(1000);
  });
});
