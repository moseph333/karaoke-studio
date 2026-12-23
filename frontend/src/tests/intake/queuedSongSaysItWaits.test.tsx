/**
 * A song waiting behind other songs says so. Its screen said "Waiting to start / Working on
 * the song." and nothing more, and its library row printed the raw status, "queued 0%".
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProcessingView } from '../../components/ProcessingView';
import { ProjectLibrary } from '../../components/track-search/ProjectLibrary';
import type { ProjectState } from '../../types';

const queued = (fields: Partial<ProjectState> = {}): ProjectState =>
  ({
    id: 'song',
    title: 'Paper Lanterns',
    artist: 'The Harbour',
    status: 'queued',
    progress: 0,
    lines: [],
    semitones: 0,
    guide_volume: 0,
    created_by: 'Friend',
    created_at: 1700000000,
    ...fields,
  }) as ProjectState;

describe('the waiting screen of a queued song', () => {
  const show = (project: ProjectState) =>
    render(<ProcessingView project={project} onCancelProcess={vi.fn()} onResetProject={vi.fn()} />);

  it('says what the server says of the line, and the whole time left', () => {
    show(
      queued({
        status_detail: 'Waiting behind 2 other songs. About 6 minutes until this song starts.',
        eta_seconds: 500,
        heartbeat: Date.now(),
      })
    );

    expect(screen.getByRole('heading', { name: 'Waiting to start' })).toBeInTheDocument();
    expect(
      screen.getByText('Waiting behind 2 other songs. About 6 minutes until this song starts.')
    ).toBeInTheDocument();
    expect(screen.getByText(/About 8:15 left/)).toBeInTheDocument();
  });

  it('does not say "Working on the song" of a song nobody is working on yet', () => {
    show(queued());

    expect(screen.getByText('Starting in a moment.')).toBeInTheDocument();
    expect(screen.queryByText('Working on the song.')).toBeNull();
  });
});

describe('the library row of a queued song', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
      const body = url.toString().includes('/api/projects')
        ? { song: queued(), other: queued({ id: 'other', status: 'separating', progress: 48 }) }
        : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  });

  it('says it is waiting to start, not "queued 0%"', async () => {
    render(<ProjectLibrary onOpenProject={vi.fn()} />);

    expect(await screen.findByText('Waiting to start')).toBeInTheDocument();
    expect(screen.queryByText(/queued/)).toBeNull();
    // A song that is being made still says how far it is
    expect(screen.getByText('separating 48%')).toBeInTheDocument();
  });
});
