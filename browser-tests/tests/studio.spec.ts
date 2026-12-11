/**
 * The studio with a real player: the song plays, the stage follows it, and a line of the
 * timeline moves the song.
 */

import { SONG } from './support/servers';
import { expect, openSong, player, songTime, test } from './support/fixtures';

test.describe('the studio @everywhere', () => {
  test('opens a song from its address with its stage, timeline and mix', async ({ page }) => {
    await openSong(page);

    await expect(page.getByRole('heading', { level: 1, name: SONG.title })).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(SONG.firstLine) })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Audio mix' })).toBeVisible();
    // The stage draws the song's cover art the way the video will
    await expect(page.getByTestId('stage-album-art')).toHaveCSS(
      'background-image',
      /\/api\/project\/demo\/backdrop/
    );
  });

  test('the song has sound to play', async ({ page }) => {
    await openSong(page);

    // The player has read enough of the file to know its length: the address is right,
    // the server sends it in a form this browser plays, and the sign-in lets it through
    await expect
      .poll(() => player(page).evaluate((audio: HTMLAudioElement) => audio.duration))
      .toBeCloseTo(SONG.seconds, 0);
  });
});

test.describe('playing a song', () => {
  test('Start plays it, the stage sings the line, Pause stops it', async ({ page }) => {
    await openSong(page);

    // A line of the timeline moves the song to that line
    await page
      .getByRole('button', { name: new RegExp(`${SONG.firstLine}: jump to this line`) })
      .click();
    await expect.poll(() => songTime(page)).toBeCloseTo(SONG.firstLineAt, 0);

    await page.getByRole('button', { name: 'Start playback' }).click();
    await expect(page.getByRole('button', { name: 'Pause playback' })).toBeVisible();
    await expect.poll(() => songTime(page)).toBeGreaterThan(SONG.firstLineAt + 1);

    // The stage shows the line being sung, with words lit as the song passes them
    const stage = page.getByTestId('stage-frame');
    await expect(stage).toContainText(/city/i);
    await expect(stage.locator('.ks-word-sung').first()).toBeAttached();

    await page.getByRole('button', { name: 'Pause playback' }).click();
    await expect(page.getByRole('button', { name: 'Start playback' })).toBeVisible();
    const stoppedAt = await songTime(page);
    await page.waitForTimeout(600);
    expect(await songTime(page)).toBe(stoppedAt);
  });

  test('Space plays and pauses', async ({ page }) => {
    await openSong(page);

    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Pause playback' })).toBeVisible();
    await expect.poll(() => songTime(page)).toBeGreaterThan(0.3);

    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Start playback' })).toBeVisible();
  });
});

test.describe('the timeline by keyboard', () => {
  test('the line list is one stop for Tab, and the arrows move in it, not the song', async ({
    page,
  }) => {
    await openSong(page);
    const list = page.getByRole('group', { name: 'Lyric lines' });
    const rows = list.locator('[data-roving-row]');
    const firstLine = page.getByRole('button', {
      name: new RegExp(`${SONG.firstLine}: jump to this line`),
    });
    await expect(firstLine).toBeVisible();

    // A dozen controls a row, and one of them all is in Tab's way
    expect(await list.locator('[data-row-item]').count()).toBeGreaterThan(100);
    await expect(list.locator('[data-row-item][tabindex="0"]')).toHaveCount(1);

    // Tab leaves the rows for what follows them, and comes back to the same line
    await firstLine.focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Add Lyric Line' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(firstLine).toBeFocused();

    // The arrows go from line to line and through a line's controls
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1).locator('[data-row-item="line"]')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(rows.nth(1).locator('[data-row-item="edit"]')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(rows.first().locator('[data-row-item="singer"]')).toBeFocused();
    // Left and Right seek everywhere else in the studio: here they left the song alone
    expect(await songTime(page)).toBe(0);

    // On a line that was clicked, they seek as they always did
    await firstLine.click();
    await expect.poll(() => songTime(page)).toBeCloseTo(SONG.firstLineAt, 0);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => songTime(page)).toBeCloseTo(SONG.firstLineAt + 5, 0);
    await expect(firstLine).toBeFocused();
  });
});
