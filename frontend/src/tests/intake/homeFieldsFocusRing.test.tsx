/**
 * Every field of the home screen shows keyboard focus with the app's focus ring. A border
 * that only turns from off-white to yellow, which is what they had, is too small a change
 * to find the focus by.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';
import type { ProjectState } from '../../types';

const song = (id: string, title: string): ProjectState => ({
  id,
  title,
  artist: 'Artist',
  status: 'ready',
  progress: 100,
  lines: [],
  semitones: 0,
  guide_volume: 0,
  created_by: 'Friend',
});

const RING = /(^|\s)focus-visible:ring-2(\s|$)/;
const RING_COLOUR = /(^|\s)focus-visible:ring-theme-focus(\s|$)/;

/** The fields somebody types or chooses in: not the hidden file input, not a checkbox. */
const fields = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('input, textarea, select')].filter(
    (el) => !['file', 'checkbox', 'radio', 'hidden'].includes(el.getAttribute('type') ?? '')
  );

function expectRinged(field: HTMLElement) {
  const name = field.getAttribute('aria-label') ?? field.id;
  // The song search sits in one box with its buttons: the ring goes round the box
  const box = field.closest('form[role="search"]');
  if (box) {
    expect(box.className, name).toContain('has-[input:focus-visible]:ring-2');
    expect(box.className, name).toContain('has-[input:focus-visible]:ring-theme-focus');
    return;
  }
  expect(field.className, name).toMatch(RING);
  expect(field.className, name).toMatch(RING_COLOUR);
}

describe('focus on the home screen’s fields', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ a: song('a', 'First Song'), b: song('b', 'Second Song') }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('rings the song search, the pasted lyrics and the library’s search, filter and sort', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />
    );
    await screen.findByRole('heading', { level: 4, name: 'First Song' });
    await user.click(screen.getByRole('button', { name: /Advanced options/ }));

    const found = fields(container);
    expect(found.map((el) => el.getAttribute('aria-label') ?? el.id)).toEqual(
      expect.arrayContaining([
        'Search for a song or artist, or paste a song link',
        'Custom lyrics (optional): custom plain lyrics text',
        'Search project library',
        'Filter projects by status',
        'Sort projects',
      ])
    );
    found.forEach(expectRinged);
  });

  it('rings the fields of an upload', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />
    );
    await user.click(document.getElementById('toggle-local-mode') as HTMLElement);

    const found = fields(container.querySelector('#panel-local') as HTMLElement);
    expect(found.length).toBeGreaterThanOrEqual(2);
    found.forEach(expectRinged);
  });
});
