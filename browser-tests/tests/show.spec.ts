/**
 * A karaoke night: the host screen runs the queue and the stage window is the room's TV.
 * This is the path a venue depends on, with two real windows.
 */

import type { Page } from '@playwright/test';
import { violations } from './support/axe';
import { SONG } from './support/servers';
import { expect, holdSignUps, openFold, showAt, sidewaysOverflow, test } from './support/fixtures';

const showTime = (page: Page): Promise<number> =>
  page.getByTestId('show-audio').evaluate((audio: HTMLAudioElement) => audio.currentTime);

async function addSinger(page: Page, singer: string, song: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Singer' }).fill(singer);
  await page.getByRole('tab', { name: 'Library' }).click();
  await page.getByRole('button', { name: `Add the song ${song}` }).click();
}

test('the host screen opens with an empty night @everywhere', async ({ page }) => {
  await page.goto(showAt());

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/host screen/i);
  await expect(page.getByRole('region', { name: 'Nobody is on' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'No stage window yet' })).toBeVisible();
});

test('singers queue by turns and the queue survives a reload @everywhere', async ({ page }) => {
  await page.goto(showAt());

  await addSinger(page, 'Dana', SONG.title);
  await addSinger(page, 'Lee', 'Harbor Lights');
  await addSinger(page, 'Dana', 'Ember Hour');

  const queue = page.getByRole('region', { name: /^Queue/ });
  await expect(queue.getByRole('listitem')).toHaveCount(3);
  await expect(queue.getByRole('listitem').nth(0)).toContainText('Dana');
  await expect(queue.getByRole('listitem').nth(1)).toContainText('Lee');
  await expect(queue.getByRole('listitem').nth(2)).toContainText('Ember Hour');

  await page.reload();

  await expect(page.getByRole('region', { name: /^Queue/ }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Dana');
});

test('a night: add a singer, open the TV, start the song, end it', async ({ page }) => {
  await page.goto(showAt());
  await addSinger(page, 'Dana', SONG.title);
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Dana');

  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;
  await expect(
    page.getByRole('status').filter({ hasText: 'The stage window is open' })
  ).toBeVisible();
  // Before the song starts the TV says who is up
  await expect(tv.getByTestId('stage-up-next')).toContainText('Dana');

  await page.getByRole('button', { name: 'Start the song' }).click();

  // The TV counts Dana in, and the host screen says so
  const walkOn = tv.getByTestId('stage-walk-on');
  await expect(walkOn).toContainText('Dana');
  await expect(tv.getByTestId('stage-count')).toHaveText(/^[123]$/);
  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  await expect(nowSinging).toContainText('Dana');
  await expect(nowSinging).toContainText('The stage window is counting Dana in.');
  // The song starts with the end of the count
  await expect.poll(() => showTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
  await expect(walkOn).toBeHidden();
  // The TV draws the song's stage, and sings the line the host jumps to
  await expect(tv.getByTestId('stage-frame')).toBeVisible();
  await nowSinging.getByRole('slider', { name: 'Song position' }).fill('7');
  await expect.poll(() => showTime(page)).toBeGreaterThan(SONG.firstLineAt + 1);
  await expect(tv.getByTestId('stage-frame')).toContainText(/city/i);
  // The room hears the host's window only
  await expect(tv.locator('audio')).toHaveCount(0);

  await nowSinging.getByRole('button', { name: 'Song is over' }).click();

  await expect(page.getByRole('region', { name: 'Nobody is on' })).toBeVisible();
  await expect(tv.getByTestId('stage-show-idle')).toBeVisible();
  await expect(page.getByText('Sung tonight')).toBeVisible();

  // The room's stats count the song now that its singer has finished it
  await page.getByRole('button', { name: 'Stats' }).click();
  const stats = page.getByRole('dialog', { name: 'Show stats' });
  await expect(stats.getByRole('list', { name: 'The singers who sang most' })).toContainText(
    'Dana'
  );
  await expect(stats.getByRole('list', { name: 'The songs sung most' })).toContainText(SONG.title);
  await expect(stats.getByTestId('show-stats-figures')).toContainText('Songs sung1');
});

test('a shout-out heads the TV’s cards and the credits end the night', async ({ page }) => {
  await page.goto(showAt());
  await addSinger(page, 'Dana', SONG.title);
  await addSinger(page, 'Lee', 'Harbor Lights');
  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open stage window' }).click();
  const tv = await opening;
  await tv.setViewportSize({ width: 1280, height: 720 });
  await expect(tv.getByTestId('stage-up-next')).toContainText('Dana');

  // A shout-out, with confetti, over the singer the card calls and never across the name
  const shout = page.getByRole('region', { name: 'Shout-out' });
  await shout.getByLabel('What it says').fill('Happy birthday Sam!');
  await shout.getByRole('checkbox', { name: 'With confetti' }).check();
  await shout.getByRole('button', { name: 'Put it up' }).click();
  await expect(tv.getByTestId('stage-shout')).toHaveText('Happy birthday Sam!');
  await expect(tv.getByTestId('stage-confetti')).toBeVisible();
  const line = await tv.getByTestId('stage-shout').boundingBox();
  const name = await tv.getByRole('heading', { name: 'Dana' }).boundingBox();
  expect(line!.y).toBeGreaterThanOrEqual(0);
  expect(line!.y + line!.height).toBeLessThanOrEqual(name!.y);
  expect(await violations(page)).toEqual([]);

  // Two songs sung, started at once: the count is the host's to turn off
  await page.getByRole('switch', { name: 'Count singers in' }).click();
  for (const singer of ['Dana', 'Lee']) {
    await page.getByRole('button', { name: 'Start the song' }).click();
    const nowSinging = page.getByRole('region', { name: 'Now singing' });
    await expect(nowSinging).toContainText(singer);
    await expect(tv.getByTestId('stage-walk-on')).toHaveCount(0);
    await expect.poll(() => showTime(page)).toBeGreaterThan(0.2);
    await nowSinging.getByRole('button', { name: 'Song is over' }).click();
    await expect(tv.getByTestId('stage-shout')).toBeVisible();
  }
  await shout.getByRole('button', { name: 'Take the shout-out down' }).click();
  await expect(tv.getByTestId('stage-shout')).toHaveCount(0);

  // The credits: everybody who sang, rolling, each row as tall as the roll's length takes
  // it to be
  const credits = page.getByRole('region', { name: 'Credits' });
  await credits.getByRole('button', { name: 'Roll the credits' }).click();
  const roll = tv.getByTestId('stage-credits-roll');
  await expect(roll).toContainText('Dana');
  await expect(roll).toContainText('Harbor Lights');
  await expect(roll).toContainText('2 songs · 2 singers');
  await expect(roll).toContainText('Opened the night');
  const sizes = await roll.evaluate((element: HTMLElement) => {
    const rows = [...element.querySelectorAll<HTMLElement>('[style*="height"]')];
    return {
      roll: element.getBoundingClientRect().height,
      rows: rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0),
      wide: rows.some((row) => row.scrollWidth > row.clientWidth),
    };
  });
  expect(Math.abs(sizes.roll - sizes.rows)).toBeLessThan(2);
  expect(sizes.wide).toBe(false);
  const from = (await roll.boundingBox())!.y;
  await expect.poll(async () => (await roll.boundingBox())!.y).toBeLessThan(from - 20);
  await expect(credits).toContainText('The credits are on the stage window.');
  expect(await violations(page)).toEqual([]);

  await credits.getByRole('button', { name: 'Take the credits down' }).click();
  await expect(tv.getByTestId('stage-show-idle')).toBeVisible();

  // On a screen as narrow as a phone nothing of the host's side runs off it
  await page.setViewportSize({ width: 390, height: 780 });
  expect(await sidewaysOverflow(page)).toBe(0);
});

test('what was sung outlasts the night, and a regular’s song is one press away', async ({
  page,
}) => {
  await page.goto(showAt());
  await addSinger(page, 'Dana', 'Harbor Lights');
  await page.getByRole('button', { name: 'Start the song' }).click();
  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  await expect(nowSinging).toContainText('Dana');
  await expect.poll(() => showTime(page)).toBeGreaterThan(0.2);
  await nowSinging.getByRole('button', { name: 'Song is over' }).click();

  // The night joins the list once its first song has ended, and opens on who sang what
  const past = page.getByRole('region', { name: /^Past nights/ });
  const night = past.getByRole('button', { name: /1 song, 1 singer$/ });
  await openFold(page, /^Past nights/);
  await expect(night).toBeVisible();
  await night.click();
  const songs = page.getByTestId('show-past-night-songs');
  await expect(songs.getByRole('listitem')).toHaveCount(1);
  await expect(songs).toContainText('Dana');
  await expect(songs).toContainText('Harbor Lights');
  expect(await violations(page)).toEqual([]);

  // A new night empties the queue and leaves the history
  await page.getByRole('button', { name: 'Start a new night' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Clear the queue' }).click();
  await expect(page.getByText('Sung tonight')).toBeHidden();
  await expect(past.getByRole('button', { name: /1 song, 1 singer$/ })).toBeVisible();

  // Dana is back another night: her name is known, and her song is there to add again
  const singer = page.getByLabel('Singer', { exact: true });
  await expect(page.getByTestId('show-singer-names').locator('option')).toHaveCount(1);
  await singer.fill('dana');
  const before = page.getByTestId('show-sung-before');
  await expect(before).toContainText('Dana has sung here before');
  await expect(before).toContainText('Harbor Lights');
  expect(await violations(page)).toEqual([]);

  // On a screen as narrow as a phone nothing of it runs off the side
  await page.setViewportSize({ width: 390, height: 780 });
  expect(await sidewaysOverflow(page)).toBe(0);

  await before.getByRole('button', { name: 'Add again: Harbor Lights' }).click();
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('dana');
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Harbor Lights');
  await expect(singer).toHaveValue('');
});

test('the songs a room sings again and again are counted as its most sung', async ({ page }) => {
  await page.goto(showAt());
  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  const mostSung = page.getByRole('region', { name: 'Most sung' });
  const sing = async (singer: string) => {
    // By its label: the field offers the names of those who have sung once there are some
    await page.getByLabel('Singer', { exact: true }).fill(singer);
    await page.getByRole('tab', { name: 'Library' }).click();
    await page.getByRole('button', { name: 'Add the song Harbor Lights' }).click();
    await page.getByRole('button', { name: 'Start the song' }).click();
    await expect(nowSinging).toContainText(singer);
    await nowSinging.getByRole('button', { name: 'Song is over' }).click();
    await expect(page.getByRole('region', { name: 'Nobody is on' })).toBeVisible();
  };

  // A song sung once is not yet one the room sings again and again
  await sing('Dana');
  await expect(page.getByRole('region', { name: /^Past nights/ })).toBeVisible();
  await expect(mostSung).toBeHidden();

  await sing('Lee');
  await openFold(page, 'Most sung');
  await expect(mostSung.getByRole('listitem')).toHaveCount(1);
  await expect(mostSung.getByRole('listitem')).toContainText('Harbor Lights');
  await expect(mostSung.getByRole('listitem')).toContainText('Sung twice by 2 singers');
  expect(await violations(page)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 780 });
  expect(await sidewaysOverflow(page)).toBe(0);
});

test('a slip of the hand does not reach the room’s song, and a wrong press is taken back', async ({
  page,
}) => {
  await page.goto(showAt());
  await addSinger(page, 'Dana', SONG.title);
  await addSinger(page, 'Lee', 'Harbor Lights');

  // Who joined last is said under Add a singer's heading, on a line that was there before:
  // no notice floats over the queue's names, and the lists did not move when it spoke
  const notices = page.getByRole('region', { name: 'Notifications' }).locator('[data-toast-type]');
  await expect(page.getByTestId('show-add-joined')).toHaveText('Lee is in the queue');
  await expect(notices).toHaveCount(0);
  const adding = (await page.getByRole('heading', { name: 'Add a singer' }).boundingBox())!;
  const singerField = page.getByRole('textbox', { name: 'Singer' });
  const fieldAt = (await singerField.boundingBox())!.y;
  await singerField.fill('M');
  await expect(page.getByTestId('show-add-joined')).toBeEmpty();
  expect((await singerField.boundingBox())!.y).toBe(fieldAt);
  await singerField.fill('');

  await page.getByRole('button', { name: 'Start the song' }).click();
  await expect.poll(() => showTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  const paused = (): Promise<boolean> =>
    page.getByTestId('show-audio').evaluate((audio: HTMLAudioElement) => audio.paused);

  // Space is the song's key, but not from under the stats
  await page.getByRole('button', { name: 'Stats' }).click();
  await expect(page.getByRole('dialog', { name: 'Show stats' })).toBeVisible();
  await page.keyboard.press('Space');
  expect(await paused()).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The lyrics on the host screen are to watch: a click on a word moves nothing
  await nowSinging.getByRole('slider', { name: 'Song position' }).fill('7');
  await nowSinging.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(paused).toBe(true);
  const lyrics = nowSinging.getByTestId('stage-screen');
  await expect(lyrics.locator('.ks-word').first()).toBeVisible();
  const before = await showTime(page);
  const words = await lyrics.locator('.ks-word').evaluateAll((all) =>
    all.map((word) => {
      const box = word.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })
  );
  expect(words.length).toBeGreaterThan(1);
  for (const word of words) await page.mouse.click(word.x, word.y);
  expect(await showTime(page)).toBe(before);
  // Nor are they a hundred buttons to tab through: none of them takes the focus
  const focused = await lyrics.locator('.ks-word').evaluateAll((all) =>
    all.filter((word) => {
      (word as HTMLElement).focus();
      return document.activeElement === word;
    })
  );
  expect(focused).toHaveLength(0);

  // Ending the song by mistake: taken back from under Now singing, by the keys
  await nowSinging.getByRole('button', { name: 'Song is over' }).click();
  const undo = page.getByTestId('show-undo');
  await expect(undo).toContainText('Dana’s song is over.');
  await expect(undo.getByRole('button', { name: 'Put Dana back', exact: true })).toBeVisible();
  // Its notice comes up at the lower left, clear of the lists singers are added from
  await expect(notices).toHaveCount(1);
  const notice = (await notices.boundingBox())!;
  expect(notice.x + notice.width).toBeLessThan(adding.x);
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('Dana');
  await expect(undo.getByRole('status')).toHaveText('Dana is back, and is called next.');

  expect(await violations(page)).toEqual([]);
});

test('on a laptop the queue stays in sight while a song plays, and what is set up once is folded', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(showAt());
  await addSinger(page, 'Dana', SONG.title);
  await addSinger(page, 'Lee', 'Harbor Lights');
  await addSinger(page, 'Sam', 'Ember Hour');

  // Set up once, opened when wanted, and kept as it was left
  const doNotPlay = page.getByTestId('show-do-not-play');
  const fold = doNotPlay.getByRole('button', { name: 'Do not play' });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(doNotPlay.getByRole('radio', { name: 'Artist' })).toBeHidden();
  await openFold(page, 'Do not play');
  await expect(doNotPlay.getByRole('radio', { name: 'Artist' })).toBeVisible();
  await page.reload();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await fold.click();
  await expect(doNotPlay.getByRole('radio', { name: 'Artist' })).toBeHidden();

  // With sign-up open its list keeps a place above the queue, and each count is a full target
  await page.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  // Where the host adds each singer, which is the screen at its fullest
  await holdSignUps(page);
  await expect(page.getByTestId('show-signups')).toContainText('Nobody is waiting.');
  const counts = page
    .getByRole('radiogroup', { name: 'Songs one phone can have waiting' })
    .getByRole('radio');
  await expect(counts.first()).toBeVisible();
  expect(await counts.count()).toBeGreaterThan(2);
  for (const box of await counts.evaluateAll((all) =>
    all.map((one) => one.getBoundingClientRect().width)
  )) {
    expect(box).toBeGreaterThanOrEqual(32);
  }

  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open stage window' }).click();
  await opening;
  await page.getByRole('switch', { name: 'Count singers in' }).click();
  await page.evaluate(() => window.scrollTo(0, 0));

  // Started from the keyboard: the focus stays on what the press was about
  await page.getByRole('button', { name: 'Start the song' }).focus();
  await page.keyboard.press('Enter');
  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  await expect(nowSinging.getByRole('button', { name: 'Song is over' })).toBeVisible();
  await expect.poll(() => showTime(page), { timeout: 15_000 }).toBeGreaterThan(0.2);
  await expect(page.getByRole('heading', { name: 'Now singing' })).toBeFocused();

  // The host's picture of the song is beside the controls, and the next singers under them
  await expect(nowSinging.getByTestId('show-song-stage')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const next = page.getByTestId('show-queue').getByRole('listitem').first();
  await expect(next).toContainText('Lee');
  await expect(next).toBeInViewport({ ratio: 1 });

  await nowSinging.getByRole('button', { name: 'Song is over' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Up next' })).toBeFocused();
  expect(await violations(page)).toEqual([]);
});

test('on a 1280 by 720 screen the host still reads who is next while a song plays', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(showAt());
  await addSinger(page, 'Dana', SONG.title);
  await addSinger(page, 'Lee', 'Harbor Lights');
  await addSinger(page, 'Sam', 'Ember Hour');

  // Everything that stands above the queue: the sign-ups' place and the picture of the song
  await page.getByRole('switch', { name: 'Take sign-ups by phone' }).click();
  // Where the host adds each singer, which is the screen at its fullest
  await holdSignUps(page);
  await expect(page.getByTestId('show-signups')).toContainText('Nobody is waiting.');
  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open stage window' }).click();
  await opening;
  await page.getByRole('switch', { name: 'Count singers in' }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: 'Start the song' }).click();
  const nowSinging = page.getByRole('region', { name: 'Now singing' });
  await expect(nowSinging.getByTestId('show-song-stage')).toBeVisible();
  await expect.poll(() => showTime(page), { timeout: 15_000 }).toBeGreaterThan(0.2);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // The slider that moves the song is under its picture, not one more row of the controls
  const picture = await nowSinging.getByTestId('show-song-stage').boundingBox();
  const slider = await nowSinging.getByRole('slider', { name: 'Song position' }).boundingBox();
  const over = await nowSinging.getByRole('button', { name: 'Song is over' }).boundingBox();
  expect(slider!.x).toBeGreaterThan(over!.x + over!.width);
  expect(slider!.y + slider!.height).toBeLessThanOrEqual(picture!.y + picture!.height + 1);

  // Right under the queue's heading is the next singer, and what is set once a night after them
  const queue = page.getByTestId('show-queue');
  const next = queue.getByRole('listitem').first();
  await expect(next.getByText('Lee', { exact: true })).toBeInViewport({ ratio: 1 });
  const heading = await page.getByRole('heading', { name: /^Queue/ }).boundingBox();
  const first = await next.boundingBox();
  expect(first!.y - (heading!.y + heading!.height)).toBeLessThan(12);
  const list = await queue.boundingBox();
  const turns = await page.getByRole('switch', { name: /Take turns/ }).boundingBox();
  expect(turns!.y).toBeGreaterThanOrEqual(list!.y + list!.height);
});

test('a waiting singer’s row keeps every button on a phone, on a first-timers night @phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(showAt());
  await addSinger(page, 'Dana', 'Neon Skyline');
  await expect(page.getByTestId('show-queue').getByRole('listitem')).toContainText('Dana');
  await page.getByRole('switch', { name: /First-timers night/ }).click();

  // Nobody is on stage, so Start is shown as well: the row has all of its buttons
  await expect(page.getByRole('button', { name: 'Start Dana' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename Dana' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Take Dana off the queue' })).toBeInViewport({
    ratio: 1,
  });
  expect(await sidewaysOverflow(page)).toBe(0);

  // Renaming opens a form in the row's place: a field with room to type and both buttons
  await page.getByRole('button', { name: 'Rename Dana' }).click();
  const field = page.getByRole('textbox', { name: 'New name for Dana' });
  expect((await field.boundingBox())!.width).toBeGreaterThanOrEqual(160);
  await expect(page.getByRole('button', { name: 'Save name' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Keep the old name' })).toBeInViewport({
    ratio: 1,
  });
  expect(await sidewaysOverflow(page)).toBe(0);
});
