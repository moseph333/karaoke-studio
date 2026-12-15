/**
 * Filtering the library says what it left: a search or a status filter changes the rows
 * without moving focus, so a screen reader heard nothing. A live region that is always there now
 * says how many songs are shown, and anybody can read it while a filter is on.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';
import type { ProjectState } from '../../types';

const song = (id: string, title: string, status: ProjectState['status'] = 'ready') =>
  ({
    id,
    title,
    artist: 'Artist',
    status,
    progress: 100,
    lines: [],
    semitones: 0,
    guide_volume: 0,
    created_by: 'Friend',
  }) as ProjectState;

let library: Record<string, ProjectState>;

beforeEach(() => {
  library = {
    a: song('a', 'City Lights'),
    b: song('b', 'City Rain'),
    c: song('c', 'Harbour', 'error'),
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(JSON.stringify(library), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
  );
});
afterEach(() => vi.restoreAllMocks());

const open = async () => {
  render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />);
  await screen.findByRole('heading', { level: 4, name: 'City Lights' });
  return screen.getByTestId('library-shown');
};

describe('filtering the library', () => {
  it('says nothing while no filter has been used', async () => {
    const shown = await open();

    expect(shown).toHaveAttribute('aria-live', 'polite');
    expect(shown).toBeEmptyDOMElement();
  });

  it('says how many songs a search left, where everybody can read it', async () => {
    const user = userEvent.setup();
    const shown = await open();

    await user.type(screen.getByRole('textbox', { name: 'Search project library' }), 'city');

    expect(shown).toHaveTextContent('Showing 2 of 3 songs');
    expect(shown).not.toHaveClass('sr-only');
  });

  it('says how many songs a status filter left', async () => {
    const user = userEvent.setup();
    const shown = await open();

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Filter projects by status' }),
      'in_progress_error'
    );

    expect(shown).toHaveTextContent('Showing 1 of 3 songs');
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();
    const shown = await open();

    await user.type(screen.getByRole('textbox', { name: 'Search project library' }), 'zzz');

    expect(shown).toHaveTextContent('Showing 0 of 3 songs');
    expect(screen.getByText('No matching songs')).toBeInTheDocument();
  });

  it('says that every song is back once the filter is cleared, to a screen reader alone', async () => {
    const user = userEvent.setup();
    const shown = await open();
    await user.type(screen.getByRole('textbox', { name: 'Search project library' }), 'city');

    await user.click(screen.getByRole('button', { name: 'Clear library search' }));

    expect(shown).toHaveTextContent('Showing all 3 songs');
    expect(shown).toHaveClass('sr-only');
  });

  it('counts one song as one song', async () => {
    library = { a: song('a', 'City Lights') };
    const user = userEvent.setup();
    const shown = await open();

    await user.type(screen.getByRole('textbox', { name: 'Search project library' }), 'city');

    expect(shown).toHaveTextContent('Showing 1 of 1 song');
    expect(shown.textContent).not.toMatch(/songs/);
  });
});
