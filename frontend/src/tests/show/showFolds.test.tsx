/**
 * The host screen's side column: what is pressed during a song stays open, and the lists a
 * venue sets up once fold to their headings until the host opens them. Which are open is
 * kept in the browser. On a narrow screen a row at the top goes to the three parts a host
 * moves between.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { ToastProvider } from '../../hooks/useToast';
import { SHOW_FOLDS, SHOW_FOLDS_KEY, loadShowFolds } from '../../hooks/useShowFolds';
import { SHOW_QUEUE_STORAGE_KEY } from '../../utils/showQueue';
import { SHOW_FOLDS_OPEN_FOR_TESTS } from '../setup';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  // As a venue's screen is on its first night: nothing has been opened yet
  localStorage.removeItem(SHOW_FOLDS_KEY);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({}))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>
  );
  return within(view.container);
}

type Host = ReturnType<typeof openHost>;
const fold = (host: Host, name: string | RegExp) => host.getByRole('button', { name });

describe('the host screen’s folding sections', () => {
  it('opens on the set-up lists folded, with what is used during a song in reach', () => {
    const host = openHost();

    expect(fold(host, /^Walk-up songs/)).toHaveAttribute('aria-expanded', 'false');
    expect(fold(host, /^Do not play/)).toHaveAttribute('aria-expanded', 'false');
    // Folded is out of reach of the keyboard and a screen reader, not only out of sight
    expect(host.queryByRole('textbox', { name: /not to play/ })).toBeNull();
    expect(within(host.getByTestId('show-walk-ups')).queryAllByRole('textbox')).toHaveLength(0);

    // The music's switch and volume are there; its list of songs is what folds
    const music = within(host.getByTestId('show-house-music'));
    expect(music.getByRole('switch', { name: 'Play house music' })).toBeVisible();
    expect(music.getByRole('slider', { name: 'House music volume' })).toBeVisible();
    expect(music.getByRole('button', { name: /^The list/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(music.queryByRole('textbox', { name: 'Song for the house music' })).toBeNull();
    expect(host.getByRole('heading', { name: 'Add a singer' })).toBeVisible();
    expect(host.getByRole('heading', { name: 'Shout-out' })).toBeVisible();
  });

  it('opens a section from its heading, and opens it again on the next visit', () => {
    const first = render(
      <ToastProvider>
        <ShowScreen />
      </ToastProvider>
    );
    const host = within(first.container);

    fireEvent.click(fold(host, /^Walk-up songs/));

    const heading = fold(host, /^Walk-up songs/);
    expect(heading).toHaveAttribute('aria-expanded', 'true');
    const body = document.getElementById(heading.getAttribute('aria-controls') ?? '');
    expect(body).not.toHaveAttribute('hidden');
    expect(
      within(host.getByTestId('show-walk-ups')).getAllByRole('textbox').length
    ).toBeGreaterThan(0);
    expect(loadShowFolds()).toEqual({ 'walk-ups': true });

    first.unmount();
    const again = openHost();
    expect(fold(again, /^Walk-up songs/)).toHaveAttribute('aria-expanded', 'true');
    expect(fold(again, /^Do not play/)).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(fold(again, /^Walk-up songs/));
    expect(fold(again, /^Walk-up songs/)).toHaveAttribute('aria-expanded', 'false');
    expect(loadShowFolds()).toEqual({});
  });

  it('reads nothing it does not know from what the browser kept', () => {
    localStorage.setItem(SHOW_FOLDS_KEY, JSON.stringify({ 'walk-ups': 'yes', other: true }));
    expect(loadShowFolds()).toEqual({});
    localStorage.setItem(SHOW_FOLDS_KEY, 'not json');
    expect(loadShowFolds()).toEqual({});
  });

  it('are all open in every other test, by the list in the test setup', () => {
    expect(Object.keys(SHOW_FOLDS_OPEN_FOR_TESTS).sort()).toEqual([...SHOW_FOLDS].sort());
    expect(Object.values(SHOW_FOLDS_OPEN_FOR_TESTS).every((open) => open === true)).toBe(true);
  });
});

describe('the row at the top of a narrow host screen', () => {
  it('goes to who is on, the queue and Add a singer, and takes the keyboard along', () => {
    localStorage.setItem(
      SHOW_QUEUE_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'e1',
          singer: 'Alex',
          status: 'waiting',
          source: { kind: 'youtube', videoId: 'a3vO3thiYV4', title: 'Dancing Queen' },
        },
      ])
    );
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    const host = openHost();
    const row = within(host.getByRole('navigation', { name: 'Parts of this screen' }));

    fireEvent.click(row.getByRole('button', { name: 'Go to Add singer' }));
    expect(document.activeElement).toBe(host.getByRole('heading', { name: 'Add a singer' }));
    expect(scrollTo).toHaveBeenCalledTimes(1);

    fireEvent.click(row.getByRole('button', { name: 'Go to The queue' }));
    expect(document.activeElement).toBe(document.getElementById('show-queue-heading'));

    fireEvent.click(row.getByRole('button', { name: 'Go to On stage' }));
    expect(document.activeElement).toBe(document.getElementById('show-now-heading'));
    // Side by side from the `lg` width, where the row is not shown
    expect(host.getByTestId('show-jump')).toHaveClass('lg:hidden');
  });
});
