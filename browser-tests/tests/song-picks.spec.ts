/**
 * "What should I sing?" on the home screen: the songs to start with, as a browser lays them
 * out. The lists are answered here (the server would ask Deezer for them), with a song of
 * the demo library among those that are ready, so its cover is the studio's own.
 */

import { violations } from './support/axe';
import { SONG } from './support/servers';
import { brokenPictures, expect, sidewaysOverflow, test } from './support/fixtures';

// WebKit does not intercept a request on a page the service worker controls
test.use({ serviceWorkers: 'block' });

const standard = (id: number, title: string, artist: string, more: object = {}) => ({
  id: `deezer-${id}`,
  track_ids: [`deezer-${id}`],
  url: `https://www.deezer.com/track/${id}`,
  title,
  artist,
  album: title,
  year: null,
  duration: 200,
  thumbnail: null,
  preview: null,
  explicit: false,
  versions: [],
  duet: false,
  project_id: null,
  project_status: null,
  ...more,
});

const LISTS = {
  ready: [
    {
      id: SONG.id,
      title: SONG.title,
      artist: SONG.artist,
      duration: SONG.seconds,
      thumbnail_url: `/static/downloads/${SONG.id}.jpg`,
      created_by: 'Friend',
      project_id: SONG.id,
      project_status: 'ready',
    },
  ],
  standards: [
    standard(1, 'Jolene', 'Dolly Parton'),
    standard(2, 'Summer Nights (From “Grease”)', 'John Travolta', { duet: true }),
    standard(3, 'I Wanna Dance with Somebody (Who Loves Me)', 'Whitney Houston'),
    { ...standard(4, 'Africa', 'Toto'), id: 'standard-africa-toto', url: '', album: '' },
  ],
  page: 0,
  pages: 20,
  popular: [standard(9, 'Number One', 'A Star', { explicit: true })],
};

test.describe('songs to start with @everywhere', () => {
  test('are asked for only when the button is pressed, and listed under the search box', async ({
    page,
  }) => {
    const asked: string[] = [];
    await page.route('**/api/search/picks*', (route) => {
      asked.push(new URL(route.request().url()).search);
      return route.fulfill({ json: LISTS });
    });
    await page.goto('/');
    const ask = page.getByRole('button', { name: 'What should I sing?' });
    await expect(ask).toBeVisible();
    await expect(page.getByRole('tab', { name: /my songs/i })).toBeVisible();
    expect(asked).toEqual([]);

    await ask.click();

    const lists = page.getByRole('region', { name: 'Songs to start with' });
    await expect(lists.getByRole('list', { name: 'Ready to sing' })).toBeVisible();
    await expect(
      lists.getByRole('list', { name: 'Songs everybody knows' }).getByRole('listitem')
    ).toHaveCount(4);
    await expect(lists.getByRole('list', { name: 'Popular now' })).toBeVisible();
    expect(asked).toHaveLength(1);
    await expect(lists.getByRole('button', { name: 'Find it: Africa – Toto' })).toBeVisible();

    // The song made here shows the studio's own small cover. Read with `evaluate`, not
    // `toHaveJSProperty`, and with no axe run here: both look from the page's own world,
    // and Playwright's Firefox crashes a page whose `aria-labelledby` names were read from
    // there after a locator read them (README.md, "Writing one")
    const cover = lists.getByRole('list', { name: 'Ready to sing' }).locator('img');
    await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.complete)).toBe(true);
    expect(await brokenPictures(page)).toEqual([]);
    expect(await sidewaysOverflow(page)).toBe(0);
  });

  test('open a song that is ready here, and search for one known by name alone', async ({
    page,
  }) => {
    await page.route('**/api/search/picks*', (route) => route.fulfill({ json: LISTS }));
    await page.route('**/api/search/songs', (route) =>
      route.fulfill({ json: { query: 'Africa Toto', corrected: null, sources: [], results: [] } })
    );
    await page.goto('/');
    await page.getByRole('button', { name: 'What should I sing?' }).click();
    const lists = page.getByRole('region', { name: 'Songs to start with' });

    await lists.getByRole('button', { name: 'Find it: Africa – Toto' }).click();
    await expect(page.getByRole('textbox', { name: /search for a song or artist/i })).toHaveValue(
      'Africa Toto'
    );
    await expect(lists).toBeHidden();

    await page.getByRole('button', { name: 'Clear search query' }).click();
    await page.getByRole('button', { name: 'What should I sing?' }).click();
    await lists.getByRole('button', { name: `Open: ${SONG.title} – ${SONG.artist}` }).click();

    await expect(page.getByTestId('stage-frame')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`project=${SONG.id}`));
  });
});

test('the songs to start with pass the accessibility checks', async ({ page }) => {
  await page.route('**/api/search/picks*', (route) => route.fulfill({ json: LISTS }));
  await page.goto('/');
  await page.getByRole('button', { name: 'What should I sing?' }).click();
  const lists = page.getByRole('region', { name: 'Songs to start with' });
  await expect(lists.getByRole('list', { name: 'Popular now' })).toBeVisible();

  expect(await violations(page)).toEqual([]);
});

test.describe('songs to start with, on a phone @phone', () => {
  test('fit the screen, with every button a finger wide', async ({ page }) => {
    await page.route('**/api/search/picks*', (route) => route.fulfill({ json: LISTS }));
    await page.goto('/');
    await page.getByRole('button', { name: 'What should I sing?' }).click();
    const lists = page.getByRole('region', { name: 'Songs to start with' });
    await expect(lists.getByRole('list', { name: 'Popular now' })).toBeVisible();

    expect(await sidewaysOverflow(page)).toBe(0);
    // The buttons that make, open or find a song, and the one that turns the page
    const small = await lists.evaluate((element) =>
      [...element.querySelectorAll('[data-result-primary], button[aria-label^="Show others"]')]
        .map((control) => ({ control, box: control.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 44 || box.height < 44)
        .map(({ control, box }) => `${control.textContent}: ${box.width}x${box.height}`)
    );
    expect(small).toEqual([]);
    expect(await violations(page)).toEqual([]);
  });
});
