/**
 * Deleting a song from the library keeps the keyboard's place. The song's row leaves with
 * the button that opened the question, and the focus used to go to the page's heading, with
 * the page scrolled to the top and nothing said. It now goes to the song that takes the
 * deleted one's place, and a notice names what was deleted.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';
import { ToastProvider } from '../../hooks/useToast';
import type { ProjectState } from '../../types';

const song = (id: string, title: string) =>
  ({
    id,
    title,
    artist: 'Artist',
    status: 'ready',
    progress: 100,
    lines: [],
    semitones: 0,
    guide_volume: 0,
    created_by: 'Friend',
  }) as ProjectState;

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          a: song('a', 'City Lights'),
          b: song('b', 'Harbour'),
          c: song('c', 'Night Bus'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
  );
});
afterEach(() => vi.restoreAllMocks());

const open = async () => {
  render(
    <ToastProvider>
      <TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />
    </ToastProvider>
  );
  await screen.findByRole('heading', { level: 4, name: 'City Lights' });
  return [...document.querySelectorAll<HTMLElement>('[data-song-row] h4')].map(
    (heading) => heading.textContent
  );
};

async function remove(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(screen.getByRole('button', { name: new RegExp(`^Delete project.*${title}`) }));
  const dialog = await screen.findByRole('dialog');
  const confirm = [...dialog.querySelectorAll('button')].find((button) =>
    /^delete/i.test(button.textContent ?? '')
  );
  await user.click(confirm as HTMLButtonElement);
  await waitFor(() =>
    expect(screen.queryByRole('heading', { level: 4, name: title })).not.toBeInTheDocument()
  );
}

describe('deleting a song from the library', () => {
  it('puts the keyboard on the song that takes its place and says what was deleted', async () => {
    const user = userEvent.setup();
    const titles = await open();
    const [first, second] = titles as string[];

    await remove(user, first);

    await waitFor(() => expect(screen.getByRole('button', { name: second })).toHaveFocus());
    expect(screen.getByText(`Deleted ${first}`)).toBeInTheDocument();
  });

  it('goes to the song before when the last one of the list is deleted', async () => {
    const user = userEvent.setup();
    const titles = (await open()) as string[];
    const last = titles[titles.length - 1];
    const before = titles[titles.length - 2];

    await remove(user, last);

    await waitFor(() => expect(screen.getByRole('button', { name: before })).toHaveFocus());
  });
});
