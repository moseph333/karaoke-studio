/**
 * A song a karaoke request started is labelled in the library, so it is clear it did not
 * come from the intake box.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TrackSearch } from '../../components/TrackSearch';
import type { ProjectState } from '../../types';

const song = (over: Partial<ProjectState> & { id: string; title: string }): ProjectState => ({
  artist: 'Artist',
  status: 'ready',
  progress: 100,
  lines: [],
  semitones: 0,
  guide_volume: 0,
  created_by: 'Friend',
  ...over,
});

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          a: song({ id: 'a', title: 'Studio Song' }),
          b: song({ id: 'b', title: 'Voice Song', created_via: 'api' }),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
  );
});
afterEach(() => vi.restoreAllMocks());

describe('a song started by a karaoke request', () => {
  it('is labelled Requested in the library', async () => {
    render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />);
    await screen.findByRole('heading', { level: 4, name: 'Voice Song' });
    expect(screen.getByText('Requested')).toBeVisible();
    expect(screen.getByRole('heading', { level: 4, name: 'Studio Song' })).toBeInTheDocument();
  });
});
