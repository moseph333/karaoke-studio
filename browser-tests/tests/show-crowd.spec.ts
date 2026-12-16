/**
 * The room's part in a night, with real windows: a guest's phone says when its song is the
 * next one, cheers tapped on it float up the edges of the TV while somebody sings, and after
 * a song the TV's applause meter listens to the room and shows its score. Chromium stands in
 * for the microphone with a sound of its own (`--use-fake-device-for-media-stream`), so the
 * meter is tried here in Chromium only.
 */

import type { Page } from '@playwright/test';
import { violations } from './support/axe';
import { SONG } from './support/servers';
import { expect, holdSignUps, showAt, sidewaysOverflow, test } from './support/fixtures';

test.use({
  launchOptions: {
    args: [
      '--autoplay-policy=no-user-gesture-required',
      // A microphone that needs nobody to allow it and hears a sound Chromium makes
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
    ],
  },
});

const TV = { width: 1280, height: 720 };

const showTime = (page: Page): Promise<number> =>
  page.getByTestId('show-audio').evaluate((audio: HTMLAudioElement) => audio.currentTime);

async function addSinger(page: Page, singer: string, song: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Singer' }).fill(singer);
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: `Add the song ${song}` }).click();
}

/** A host screen with Dana waiting, its TV open, and songs that start without a count. */
async function openNight(host: Page): Promise<Page> {
  await host.goto(showAt());
  await addSinger(host, 'Dana', SONG.title);
  const opening = host.waitForEvent('popup');
  await host.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;
  await tv.setViewportSize(TV);
  await expect(tv.getByTestId('stage-up-next')).toContainText('Dana');
  await host.getByRole('switch', { name: 'Count singers in' }).click();
  return tv;
}

async function startSong(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'Start the song' }).click();
  await expect.poll(() => showTime(host), { timeout: 15_000 }).toBeGreaterThan(0.2);
}

test('a phone is told its turn and its cheers float up the TV', async ({ page, browser }) => {
  const tv = await openNight(page);
  await page.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  const code = page.getByTestId('show-signup-qr');
  await expect(code).toBeVisible();
  await holdSignUps(page);
  const address = (await code.getAttribute('data-qr-value')) as string;

  // Lee signs up from a phone and the host adds them behind Dana
  const pocket = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const guest = await pocket.newPage();
  await guest.goto(address);
  await guest.getByRole('textbox', { name: 'Your name' }).fill('Lee');
  await guest.getByRole('tab', { name: 'The venue’s songs' }).click();
  await guest.getByRole('textbox', { name: 'Find in the venue’s songs' }).fill('Harbor Lights');
  await guest.getByRole('button', { name: 'Pick the song Harbor Lights' }).click();
  await guest.getByRole('button', { name: 'Sign up as Lee' }).click();
  await page.getByRole('button', { name: /^Add Lee to the queue/ }).click();
  // Nobody is singing yet: nothing to cheer
  await expect(guest.getByTestId('join-cheer')).toHaveCount(0);

  await startSong(page);

  // Dana is on, so Lee is next, and the phone can cheer Dana on
  const turn = guest.getByTestId('join-your-turn');
  await expect(turn).toContainText('You are next', { timeout: 15_000 });
  await expect(turn).toContainText('Get ready: you sing after Dana.');
  const cheer = guest.getByTestId('join-cheer');
  await expect(cheer).toContainText('Cheer Dana on');
  // The bar rests on the foot of the screen, over the page and no wider than it
  const bar = (await cheer.boundingBox())!;
  expect(Math.round(bar.y + bar.height)).toBe(780);
  expect(bar.width).toBeLessThanOrEqual(390);
  expect(await sidewaysOverflow(guest)).toBe(0);
  expect(await violations(guest)).toEqual([]);

  for (const shape of ['Heart', 'Heart', 'Star', 'Fire']) {
    await cheer.getByRole('button', { name: `Send: ${shape}` }).click();
  }

  // They rise up the TV's two edges, out of the way of the lyrics
  const pieces = tv.getByTestId('stage-cheer');
  await expect(pieces.first()).toBeVisible();
  // A piece begins its rise at half size and grows as it goes, so the box it is drawn in
  // says how big it is only once it is under way: its size is the one it is laid out at
  for (const piece of await pieces.evaluateAll((all) =>
    all.map((piece) => {
      const box = piece.getBoundingClientRect();
      return { middle: box.x + box.width / 2, width: (piece as HTMLElement).offsetWidth };
    })
  )) {
    expect(piece.middle < TV.width * 0.1 || piece.middle > TV.width * 0.9).toBe(true);
    expect(piece.width).toBeGreaterThan(20);
  }
  await expect(tv.getByTestId('stage-frame')).toBeVisible();
  await expect(cheer.getByTestId('join-cheer-sent')).toHaveText('4 on the big screen');
  await expect(page.getByTestId('show-cheers-count')).toHaveText('4 cheers for Dana');
  // And they are gone once they have risen
  await expect(pieces).toHaveCount(0, { timeout: 15_000 });

  await page
    .getByRole('region', { name: 'Now singing' })
    .getByRole('button', { name: 'Song is over' })
    .click();

  // Nobody is on: the stage calls Lee, and there is nobody to cheer
  await expect(turn).toContainText('You are up', { timeout: 15_000 });
  await expect(cheer).toHaveCount(0);
  await pocket.close();
});

test('the TV asks the room to make some noise after a song and shows its score', async ({
  page,
}) => {
  const tv = await openNight(page);
  const room = page.getByRole('region', { name: 'The room' });

  // Turning the meter on opens the microphone and shows what it hears
  await room.getByRole('switch', { name: 'Applause meter' }).click();
  await expect(room.getByRole('meter', { name: 'What the microphone hears' })).toBeVisible();
  await expect(room.getByRole('slider', { name: 'Microphone sensitivity' })).toBeVisible();
  expect(await violations(page)).toEqual([]);
  expect(await sidewaysOverflow(page)).toBe(0);

  await startSong(page);
  await page
    .getByRole('region', { name: 'Now singing' })
    .getByRole('button', { name: 'Song is over' })
    .click();

  // The meter takes the TV: who it is for, the blocks, the seconds left
  const card = tv.getByTestId('stage-applause');
  await expect(card).toContainText('Make some noise for');
  await expect(card.getByRole('heading', { name: 'Dana' })).toBeVisible();
  await expect(room.getByTestId('show-applause-status')).toContainText(
    'Listening to the room for Dana'
  );
  const meter = (await tv.getByTestId('stage-meter').boundingBox())!;
  const name = (await card.getByRole('heading', { name: 'Dana' }).boundingBox())!;
  expect(meter.x).toBeGreaterThanOrEqual(0);
  expect(meter.x + meter.width).toBeLessThanOrEqual(TV.width);
  expect(meter.y).toBeGreaterThanOrEqual(name.y + name.height);
  expect(meter.y + meter.height).toBeLessThanOrEqual(TV.height);

  // Then the score, with a few words for it
  await expect(tv.getByTestId('stage-applause-score')).toHaveText(/^\d{1,3}$/, { timeout: 15_000 });
  await expect(tv.getByTestId('stage-applause-verdict')).not.toBeEmpty();
  await expect(card).toContainText('The room has spoken');
  await expect(room.getByTestId('show-applause-status')).toContainText(/Dana: \d+\./);

  // And the TV goes back to the night's own card
  await expect(tv.getByTestId('stage-show-idle')).toBeVisible({ timeout: 15_000 });
  await expect(card).toHaveCount(0);
});
