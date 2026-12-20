/**
 * A song the owner puts back from the bin (the Server stats page, opened over the library)
 * shows in the library behind it without a reload: the page says the library changed and
 * the list asks again.
 */
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { TrackSearch } from '../../components/TrackSearch';
import { ToastProvider } from '../../hooks/useToast';
import { LIBRARY_CHANGED_EVENT } from '../../utils/songBin';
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
    created_by: 'Miho',
  }) as ProjectState;

let library: Record<string, ProjectState>;

beforeEach(() => {
  library = { a: song('a', 'City Lights') };
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: RequestInfo | URL) =>
        new Response(JSON.stringify(String(url).includes('/api/projects') ? library : []), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    )
  );
});
afterEach(() => vi.unstubAllGlobals());

it('lists a restored song as soon as the bin says the library changed', async () => {
  render(
    <ToastProvider>
      <TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Miho" />
    </ToastProvider>
  );
  await screen.findByRole('heading', { level: 4, name: 'City Lights' });
  expect(screen.queryByRole('heading', { level: 4, name: 'Harbour' })).toBeNull();

  library = { ...library, b: song('b', 'Harbour') };
  act(() => {
    window.dispatchEvent(new Event(LIBRARY_CHANGED_EVENT));
  });

  expect(await screen.findByRole('heading', { level: 4, name: 'Harbour' })).toBeInTheDocument();
});
