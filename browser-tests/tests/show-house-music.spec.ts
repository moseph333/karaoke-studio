/**
 * A show's house music: what the room hears while nobody is singing. The host screen plays
 * it from a real `<audio>` element, and what matters cannot be seen in jsdom: that the
 * sound comes up, makes way for a singer, and picks up where it left off after them.
 *
 * A singer's walk-up song is played the same way, in place of the house music, when the
 * host calls them up.
 *
 * The list is the server's, and adding to it fetches a recording from YouTube, which no
 * test does. The tests answer for the list instead and point its one song at a file the
 * demo library really has, so the player plays real sound.
 */

import type { Page } from '@playwright/test';
import { violations } from './support/axe';
import { SONG } from './support/servers';
import { expect, openFold, showAt, sidewaysOverflow, test } from './support/fixtures';

const DREAMS = { id: 'aaa111', title: 'Dreams', artist: 'Fleetwood Mac', duration: 62 };
const JOLENE = { id: 'bbb222', title: 'Jolene', artist: 'Dolly Parton', duration: 162 };
// The song Dana comes up to the microphone to
const TIGER = { id: 'ccc333', title: 'Eye of the Tiger', artist: 'Survivor', duration: 62 };

// The page is answered for here, so no service worker may answer first (WebKit would let it)
test.use({ serviceWorkers: 'block' });

/** The room's list as the server would give it: one song that plays, one being fetched,
 *  and the walk-up song of a singer called Dana. */
async function withHouseMusic(page: Page): Promise<void> {
  const song = await page.request.get(`/api/project/${SONG.id}`);
  const { master_audio_url: url } = (await song.json()) as { master_audio_url: string };
  const ready = { status: 'ready', progress: 100, error: null, url };
  const fetching = { status: 'fetching', progress: 40, error: null, url: null };
  await page.route(
    (address) => address.pathname === '/api/show/music',
    (route) =>
      route.fulfill({
        json: {
          tracks: [
            { ...DREAMS, ...ready },
            { ...JOLENE, ...fetching },
          ],
          closing: null,
          walkups: [{ ...TIGER, ...ready, singer: 'Dana' }],
          limit: 200,
          downloads: true,
        },
      })
  );
}

const PLAYLIST = 'https://open.spotify.com/playlist/37i9dQZF1DX4UtSsGT1Sbe?si=0123456789abcdef';

/** A pasted playlist as the server would answer it (reading one asks Spotify, which no test
 *  does): ten songs, the first of them on the list already. */
async function lookUpPlaylist(page: Page): Promise<void> {
  const songs = Array.from({ length: 10 }, (_, n) => ({
    title: n === 0 ? DREAMS.title : `A song with quite a long name, number ${n}`,
    artist: n === 0 ? DREAMS.artist : 'Some Band or Other',
    album: '',
    year: null,
    duration: 200 + n,
    explicit: false,
    listed: n === 0,
  }));
  await page.route(
    (address) => address.pathname === '/api/show/music/search',
    (route) =>
      route.fulfill({
        json: {
          query: PLAYLIST,
          sources: ['spotify'],
          playlist: { name: 'Between singers at the bar', more: true },
          results: songs,
        },
      })
  );
  await page.getByRole('textbox', { name: 'Song for the house music' }).fill(PLAYLIST);
  await page.getByRole('button', { name: 'Look up', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add all 9 songs' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Songs found' }).getByRole('listitem')).toHaveCount(
    8
  );
}

/** How far a panel's controls reach past the right edge of the window, in pixels. */
const pastTheEdge = (page: Page, panel: string) =>
  page.getByTestId(panel).evaluate((section) => {
    const edge = document.documentElement.clientWidth;
    const reach = [...section.querySelectorAll('button, input, [role="switch"]')].map(
      (control) => control.getBoundingClientRect().right
    );
    return Math.max(0, Math.ceil(Math.max(...reach) - edge));
  });

const music = (page: Page) => page.getByTestId('show-house-music-audio');
const heard = (page: Page) =>
  music(page).evaluate((audio: HTMLAudioElement) => ({
    paused: audio.paused,
    volume: audio.volume,
    time: audio.currentTime,
  }));

test('house music plays while nobody sings, makes way for a singer and picks up after', async ({
  page,
}) => {
  await withHouseMusic(page);
  await page.goto(showAt());
  // A browser starts no sound in a window nobody has pressed anything in
  await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
  const state = page.getByTestId('show-house-music-state');

  await expect(state).toHaveText('Playing Dreams by Fleetwood Mac.');
  // It comes up to the host's volume, and time passes in it
  await expect.poll(async () => (await heard(page)).volume, { timeout: 10_000 }).toBe(0.5);
  await expect.poll(async () => (await heard(page)).time).toBeGreaterThan(1);
  expect((await heard(page)).paused).toBe(false);

  // A singer starts: the music goes down and is paused, and their song has the room
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: `Add the song ${SONG.title}` }).click();
  await page.getByRole('button', { name: 'Start the song' }).click();
  await expect.poll(async () => (await heard(page)).paused).toBe(true);
  const left = await heard(page);
  expect(left.volume).toBe(0);
  await expect
    .poll(() => page.getByTestId('show-audio').evaluate((a: HTMLAudioElement) => a.currentTime))
    .toBeGreaterThan(0.5);
  await expect(state).toHaveText('It comes back when the song on stage is over.');

  // The song is over: after the applause the music is back, from where it was
  await page
    .getByRole('region', { name: 'Now singing' })
    .getByRole('button', { name: 'Song is over' })
    .click();
  await expect.poll(async () => (await heard(page)).paused, { timeout: 10_000 }).toBe(false);
  await expect(state).toHaveText('Playing Dreams by Fleetwood Mac.');
  expect((await heard(page)).time).toBeGreaterThanOrEqual(left.time);
  await expect.poll(async () => (await heard(page)).volume, { timeout: 10_000 }).toBe(0.5);
});

test('a singer is called up to their walk-up song, which makes way for their song', async ({
  page,
}) => {
  await withHouseMusic(page);
  await page.goto(showAt());
  await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: `Add the song ${SONG.title}` }).click();
  await expect.poll(async () => (await heard(page)).paused).toBe(false);
  const walkUp = page.getByTestId('show-walk-up-audio');
  const walking = () =>
    walkUp.evaluate((audio: HTMLAudioElement) => ({
      paused: audio.paused,
      volume: audio.volume,
      time: audio.currentTime,
    }));
  await expect(page.getByTestId('show-walk-up')).toHaveText(
    'Walks up to Eye of the Tiger by Survivor.'
  );
  await expect(page.getByTestId('queue-walk-up')).toHaveText('Walks up to Eye of the Tiger');

  // Called up: their song has the room, and the house music is paused where it was
  await page.getByRole('button', { name: 'Call up Dana' }).click();
  await expect.poll(async () => (await walking()).volume).toBe(0.5);
  await expect.poll(async () => (await walking()).time).toBeGreaterThan(0.5);
  await expect.poll(async () => (await heard(page)).paused).toBe(true);
  await expect(page.getByTestId('show-walk-up')).toContainText('Dana is walking up to');

  // Their song starts: the walk-up song is gone, and the house music stays down
  await page.getByRole('button', { name: 'Start the song' }).click();
  await expect(walkUp).toHaveCount(0, { timeout: 10_000 });
  await expect
    .poll(() => page.getByTestId('show-audio').evaluate((a: HTMLAudioElement) => a.currentTime))
    .toBeGreaterThan(0.5);
  expect((await heard(page)).paused).toBe(true);
});

test('the host switches the house music off, and it stays off', async ({ page }) => {
  await withHouseMusic(page);
  await page.goto(showAt());
  await page.getByRole('textbox', { name: 'Singer' }).fill('Dana');
  await expect.poll(async () => (await heard(page)).paused).toBe(false);

  await page.getByRole('switch', { name: 'Play house music' }).click();

  await expect(page.getByTestId('show-house-music-state')).toHaveText('The music is off.');
  await expect.poll(async () => (await heard(page)).paused).toBe(true);
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Play house music' })).not.toBeChecked();
  await expect(page.getByTestId('show-house-music-state')).toHaveText('The music is off.');
});

test('the house music list passes the accessibility checks', async ({ page }) => {
  await withHouseMusic(page);
  await page.goto(showAt());
  await openFold(page, /^The list/);
  await openFold(page, /^Walk-up songs/);
  const list = page.getByRole('list', { name: 'House music' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByRole('listitem').nth(1)).toContainText('Getting it, 40%');
  await lookUpPlaylist(page);
  await expect(page.getByRole('list', { name: 'Walk-up songs' }).getByRole('listitem')).toHaveCount(
    1
  );

  expect(await violations(page)).toEqual([]);
});

test('the house music list fits a phone @phone', async ({ page }) => {
  await withHouseMusic(page);
  await page.goto(showAt());
  await openFold(page, /^The list/);
  await openFold(page, /^Walk-up songs/);
  await expect(page.getByRole('list', { name: 'House music' }).getByRole('listitem')).toHaveCount(
    2
  );
  await lookUpPlaylist(page);

  expect(await sidewaysOverflow(page)).toBe(0);
  // A row's controls wrap; none is cut off by the edge of the screen
  expect(await pastTheEdge(page, 'show-house-music')).toBe(0);
  expect(await pastTheEdge(page, 'show-walk-ups')).toBe(0);
  expect(await violations(page)).toEqual([]);
});
