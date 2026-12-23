/**
 * "No update from the server for a while" was decided by taking the server's heartbeat, a
 * time of the server's clock, from the browser's own clock. A phone a minute ahead of the
 * server warned through every healthy song; one a minute behind never warned at all. The
 * page now counts, on its own clock, how long it has held the same heartbeat.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { ProcessingView } from '../../components/ProcessingView';
import type { ProjectState } from '../../types';

const MINUTE = 60_000;

const song = (heartbeat: number): ProjectState =>
  ({
    id: 'song',
    title: 'Song',
    artist: 'Artist',
    status: 'separating',
    progress: 40,
    lines: [],
    semitones: 0,
    guide_volume: 0,
    heartbeat,
  }) as ProjectState;

const view = (project: ProjectState) => (
  <ProcessingView project={project} onCancelProcess={vi.fn()} onResetProject={vi.fn()} />
);

const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

const quiet = () => screen.queryByTestId('processing-server-quiet');

describe('the quiet-server notice', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('says nothing for a healthy song when the browser’s clock is ahead of the server’s', () => {
    // The server's clock is five minutes behind this browser's
    let heartbeat = Date.now() - 5 * MINUTE;
    const { rerender } = render(view(song(heartbeat)));
    expect(quiet()).toBeNull();

    // A new heartbeat with every poll, each still "five minutes old"
    for (let poll = 0; poll < 10; poll += 1) {
      pass(3000);
      heartbeat += 3000;
      rerender(view(song(heartbeat)));
      expect(quiet()).toBeNull();
    }
  });

  it('warns when the heartbeat stops though the browser’s clock is behind the server’s', () => {
    // The server's clock is five minutes ahead: its heartbeat is in this browser's future
    const heartbeat = Date.now() + 5 * MINUTE;
    const { rerender } = render(view(song(heartbeat)));

    pass(14000);
    rerender(view(song(heartbeat)));
    expect(quiet()).toBeNull();

    pass(2000);
    expect(quiet()).toHaveTextContent('No update from the server for a while');
  });

  it('takes the warning back when the server speaks again', () => {
    const heartbeat = Date.now();
    const { rerender } = render(view(song(heartbeat)));
    pass(16000);
    expect(quiet()).not.toBeNull();

    rerender(view(song(heartbeat + 16000)));

    expect(quiet()).toBeNull();
  });

  it('says nothing about a song the server has not started', () => {
    render(view({ ...song(0), heartbeat: undefined, status: 'queued' }));
    pass(60000);

    expect(quiet()).toBeNull();
  });
});
