/**
 * The time left on the processing screen: counted down between the server's updates,
 * started again from each new figure, and "Almost done" once nothing is left to count.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { ProcessingView } from '../../components/ProcessingView';
import type { ProjectState } from '../../types';

const song: ProjectState = {
  id: 'p',
  status: 'aligning',
  progress: 82,
  lines: [],
  semitones: 0,
  guide_volume: 0,
  heartbeat: 1_000,
  elapsed_seconds: 65,
  eta_seconds: 90,
};

const view = (project: ProjectState) => (
  <ProcessingView project={project} onCancelProcess={vi.fn()} onResetProject={vi.fn()} />
);

const pass = (seconds: number) =>
  act(() => {
    vi.advanceTimersByTime(seconds * 1000);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T20:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the time left of a song being made', () => {
  it('shows the server’s figure rounded', () => {
    render(view({ ...song, eta_seconds: 42 }));

    expect(screen.getByText('About 0:40 left')).toBeInTheDocument();
  });

  it('counts down while the server sends nothing new', () => {
    render(view(song));
    expect(screen.getByText('About 1:30 left')).toBeInTheDocument();

    pass(20);
    expect(screen.getByText('About 1:15 left')).toBeInTheDocument();

    pass(40);
    expect(screen.getByText('About 0:30 left')).toBeInTheDocument();
  });

  it('counts the time so far on with it', () => {
    render(view(song));
    expect(screen.getByText('1:05 so far')).toBeInTheDocument();

    pass(20);

    expect(screen.getByText('1:25 so far')).toBeInTheDocument();
  });

  it('starts again from each figure the server sends', () => {
    const { rerender } = render(view(song));
    pass(40);
    expect(screen.getByText('About 0:50 left')).toBeInTheDocument();

    // The next step began: a new figure, at the time the server gave it
    rerender(view({ ...song, heartbeat: 41_000, elapsed_seconds: 105, eta_seconds: 120 }));

    expect(screen.getByText('About 2:00 left')).toBeInTheDocument();
    expect(screen.getByText('1:45 so far')).toBeInTheDocument();
    pass(30);
    expect(screen.getByText('About 1:30 left')).toBeInTheDocument();
  });

  it('keeps counting when a poll brings the figure it already has', () => {
    const { rerender } = render(view(song));
    pass(30);

    rerender(view({ ...song }));
    pass(15);

    expect(screen.getByText('About 0:45 left')).toBeInTheDocument();
  });

  it('says almost done in place of 0:00, however long the last step takes', () => {
    render(view({ ...song, eta_seconds: 10 }));

    pass(12);
    expect(screen.getByText('Almost done')).toBeInTheDocument();

    pass(120);
    expect(screen.getByText('Almost done')).toBeInTheDocument();
    expect(screen.queryByText(/About .* left/)).toBeNull();
  });

  it('says almost done when the server’s own figure is zero', () => {
    render(view({ ...song, eta_seconds: 0 }));

    expect(screen.getByText('Almost done')).toBeInTheDocument();
  });

  it('says it is working the time out until the server sends one', () => {
    render(view({ ...song, status: 'queued', eta_seconds: undefined }));

    expect(screen.getByText('Working out the time left')).toBeInTheDocument();
    pass(30);
    expect(screen.getByText('Working out the time left')).toBeInTheDocument();
  });

  it('does not flip between two figures when the estimate wavers', () => {
    const { rerender } = render(view({ ...song, eta_seconds: 67 }));
    expect(screen.getByText('About 1:00 left')).toBeInTheDocument();

    rerender(view({ ...song, heartbeat: 2_000, eta_seconds: 68 }));
    expect(screen.getByText('About 1:00 left')).toBeInTheDocument();

    rerender(view({ ...song, heartbeat: 3_000, eta_seconds: 66 }));
    expect(screen.getByText('About 1:00 left')).toBeInTheDocument();
  });
});
