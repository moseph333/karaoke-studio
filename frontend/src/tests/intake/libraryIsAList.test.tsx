/**
 * The library's songs are a list: a screen reader says how many there are and which one it
 * is on, where a run of unrelated groups said neither.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';
import type { ProjectState } from '../../types';

const song = (id: string, title: string, created_by = 'Friend'): ProjectState => ({
  id,
  title,
  artist: 'Artist',
  status: 'ready',
  progress: 100,
  lines: [],
  semitones: 0,
  guide_volume: 0,
  created_by,
});

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          a: song('a', 'First Song'),
          b: song('b', 'Second Song'),
          c: song('c', 'Somebody Else’s', 'Guest'),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
  );
});
afterEach(() => vi.restoreAllMocks());

describe('the library’s songs', () => {
  it('are a list named for its tab, one item a song', async () => {
    const user = userEvent.setup();
    render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />);
    await screen.findByRole('heading', { level: 4, name: 'First Song' });

    const list = screen.getByRole('list', { name: 'My Songs' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    // Each song's own controls are inside its item
    expect(within(items[0]).getByRole('heading', { level: 4 })).toBeInTheDocument();
    expect(within(items[0]).getByRole('button', { name: /^Delete project/ })).toBeInTheDocument();
    // Nothing but songs is a child of the list
    expect([...list.children].every((child) => child.tagName === 'LI')).toBe(true);

    await user.click(screen.getByRole('tab', { name: /Community Library/ }));
    expect(
      within(screen.getByRole('list', { name: 'Community Library' })).getAllByRole('listitem')
    ).toHaveLength(3);
  });

  it('are no list at all when nothing matches', async () => {
    const user = userEvent.setup();
    render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />);
    await screen.findByRole('heading', { level: 4, name: 'First Song' });

    await user.type(screen.getByRole('textbox', { name: 'Search project library' }), 'zzz');

    expect(screen.queryByTestId('library-list')).toBeNull();
    expect(screen.getByText('No matching songs')).toBeInTheDocument();
  });
});
