/**
 * The buttons that clear the library's search and filter remove themselves when pressed.
 * Focus then fell to the page, and a keyboard started again from the top. It now goes to
 * the search field. The row's button is also named by the words it shows.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';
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
      new Response(JSON.stringify({ a: song('a', 'City Lights'), b: song('b', 'Harbour') }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
  );
});
afterEach(() => vi.restoreAllMocks());

const open = async () => {
  render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />);
  await screen.findByRole('heading', { level: 4, name: 'City Lights' });
  return screen.getByRole('textbox', { name: 'Search project library' });
};

describe('clearing the library’s search and filter', () => {
  it('leaves the keyboard in the search field after the search is cleared', async () => {
    const user = userEvent.setup();
    const search = await open();
    await user.type(search, 'city');

    await user.click(screen.getByRole('button', { name: 'Clear library search' }));

    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
  });

  it('leaves it there after Clear Filters, which is named by its words', async () => {
    const user = userEvent.setup();
    const search = await open();
    const status = screen.getByRole('combobox', { name: 'Filter projects by status' });
    await user.selectOptions(status, 'ready');

    const clear = screen.getByRole('button', { name: 'Clear Filters' });
    clear.focus();
    await user.keyboard('{Enter}');

    expect(status).toHaveValue('all');
    expect(screen.queryByRole('button', { name: 'Clear Filters' })).not.toBeInTheDocument();
    expect(search).toHaveFocus();
  });

  it('leaves it there after the empty list’s own Clear Filters', async () => {
    const user = userEvent.setup();
    const search = await open();
    await user.type(search, 'zzz');

    await user.click(screen.getByRole('button', { name: 'Clear filters and restore tracks' }));

    expect(screen.getByRole('heading', { level: 4, name: 'Harbour' })).toBeInTheDocument();
    expect(search).toHaveFocus();
  });
});
