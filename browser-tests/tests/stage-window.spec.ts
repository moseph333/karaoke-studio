/**
 * The stage window: a second real window (the TV) that draws what the studio's stage
 * sends it. Two windows talking is the thing a one-document test cannot show.
 */

import { SONG } from './support/servers';
import { expect, openSong, songTime, test } from './support/fixtures';

test('a stage window opened by itself waits for a song, and says where it must be opened @everywhere', async ({
  page,
}) => {
  await page.goto('/?stage=1');

  await expect(page.getByTestId('stage-idle')).toContainText(/open a song in the studio/i);
  // Nothing answers it: after a moment it says so, in words to be read off a TV
  const alone = page.getByTestId('stage-alone');
  await expect(alone).toContainText('open in this same browser on this computer', {
    timeout: 10_000,
  });
  await expect(alone).toContainText('opened on another device, this page stays empty');
  await expect(alone).toBeInViewport({ ratio: 1 });
});

test('the studio opens a stage window that follows the song', async ({ page }) => {
  await openSong(page);

  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open the stage window' }).click();
  const tv = await opening;
  await expect(tv).toHaveURL(/[?&]stage=1\b/);
  await expect(tv.getByTestId('stage-frame')).toBeVisible();

  // The studio moves to the first line and plays: the TV sings that line
  await page
    .getByRole('button', { name: new RegExp(`${SONG.firstLine}: jump to this line`) })
    .click();
  await page.getByRole('button', { name: 'Start playback' }).click();
  await expect.poll(() => songTime(page)).toBeGreaterThan(SONG.firstLineAt + 0.5);
  await expect(tv.getByTestId('stage-frame')).toContainText(/city/i);
  await expect(tv.getByTestId('stage-frame').locator('.ks-word-sung').first()).toBeAttached();

  // The TV has no player of its own: the room's sound is the studio's
  await expect(tv.locator('audio, video')).toHaveCount(0);

  // The studio leaves the song: the TV goes back to waiting
  await page.getByRole('button', { name: 'Pause playback' }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(tv.getByTestId('stage-idle')).toBeVisible();
  // A window the studio has spoken to is not by itself, and does not say it is
  await expect(tv.getByTestId('stage-alone')).toHaveCount(0);
});
