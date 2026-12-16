/**
 * Whose show "Run a show" opens, with two real browsers on one server: the house's
 * computer, which runs the main show, and a friend's, which has never run a show here.
 *
 * The friend used to land in the house's night. Now they are asked once, run a show of
 * their own in a room named after their nickname, and "Run a show" opens that room from
 * then on, while the house's screen is never told that another screen has its show. It
 * runs against the studio with no songs, where no other test opens the main show.
 */

import { violations } from './support/axe';
import { FRESH } from './support/servers';
import { expect, sidewaysOverflow, test } from './support/fixtures';

test('a browser new to the server is asked whose show it is, and runs one of its own', async ({
  browser,
}) => {
  // The house's computer has run the main show before
  const house = await browser.newContext({ baseURL: FRESH.url });
  await house.addInitScript(() => localStorage.setItem('karaoke-show-room', 'main'));
  const owner = await house.newPage();
  await owner.goto('/?show=1');
  await expect(owner.getByRole('heading', { name: 'Add a singer' })).toBeVisible();
  const name = owner.getByRole('textbox', { name: 'Name of the night' });
  await name.fill('Friday at Joe’s');
  await name.blur();
  await expect
    .poll(async () => (await (await house.request.get('/api/show/night')).json()).title)
    .toBe('Friday at Joe’s');

  // A friend's browser, with a nickname and nothing else
  const theirs = await browser.newContext({ baseURL: FRESH.url });
  await theirs.addInitScript(() => localStorage.setItem('karaoke_user_name', 'Dana'));
  const friend = await theirs.newPage();
  await friend.goto('/');
  await friend.getByRole('button', { name: 'Run a show' }).click();

  await expect(friend.getByRole('heading', { name: 'A show is kept here already' })).toBeVisible();
  await expect(friend.getByTestId('show-which-kept')).toContainText('Friday at Joe’s');
  await expect(friend.getByRole('heading', { name: 'Add a singer' })).toHaveCount(0);
  expect(await violations(friend)).toEqual([]);
  expect(await sidewaysOverflow(friend)).toBe(0);

  await friend.getByRole('button', { name: 'Run a show of my own' }).click();

  await expect(friend).toHaveURL(/\?show=1&room=dana$/);
  await expect(friend.getByRole('heading', { name: 'Add a singer' })).toBeVisible();
  await expect(friend.getByTestId('show-room')).toContainText('A separate show (dana)');
  // Their night is their own: the house's name for its night is not on it
  await expect(friend.getByRole('textbox', { name: 'Name of the night' })).not.toHaveValue(
    'Friday at Joe’s'
  );

  // "Run a show" opens their own show from now on, without asking
  await friend.goto('/');
  await friend.getByRole('button', { name: 'Run a show' }).click();
  await expect(friend).toHaveURL(/\?show=1&room=dana$/);
  await expect(friend.getByRole('heading', { name: 'Add a singer' })).toBeVisible();

  // The house's screen ran its show all along: nobody took it, and its night is as it was
  await owner.waitForTimeout(6_000);
  await expect(owner.getByRole('heading', { name: 'Add a singer' })).toBeVisible();
  await expect(owner.getByRole('textbox', { name: 'Name of the night' })).toHaveValue(
    'Friday at Joe’s'
  );

  await theirs.close();
  await house.close();
});
