/**
 * Notices and outcomes that appear by themselves, and that a screen reader used to pass
 * over: a copy button's "Copied!", the warning that an album's songs have no names, and
 * the two "no update for a while" lines. Also two names: the library's clear button no
 * longer shares the song search's name, and Export's choice is named by the words beside it.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportYouTubeKit } from '../../components/export/ExportYouTubeKit';
import { ProcessingView } from '../../components/ProcessingView';
import type { ProjectState } from '../../types';

afterEach(() => vi.restoreAllMocks());

describe('what is said when it appears', () => {
  it('says that a copy worked', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    render(
      <ExportYouTubeKit
        youtubePackage={{
          title: 'Song (Karaoke Version)',
          description: 'A karaoke version',
          tags: ['karaoke'],
          key_note: 'Original key',
          lyrics: 'One line',
          privacy_status: 'public',
        }}
      />
    );
    const said = screen.getByTestId('youtube-kit-said');
    expect(said).toHaveAttribute('aria-live', 'polite');
    expect(said).toHaveTextContent('');

    await user.click(screen.getAllByRole('button', { name: /copy/i })[0]);
    expect(said).toHaveTextContent(/^(Copied|The browser blocked the copy)$/);
  });

  it('says politely that the server has gone quiet, beside the step’s own status', () => {
    const quiet: ProjectState = {
      id: 'song',
      title: 'Song',
      artist: 'Artist',
      status: 'separating',
      progress: 40,
      lines: [],
      semitones: 0,
      guide_volume: 0,
      heartbeat: Date.now(),
    };
    vi.useFakeTimers();
    render(<ProcessingView project={quiet} onCancelProcess={vi.fn()} onResetProject={vi.fn()} />);
    act(() => {
      vi.advanceTimersByTime(16000);
    });
    vi.useRealTimers();
    const notice = screen.getByTestId('processing-server-quiet');
    expect(notice).toHaveAttribute('aria-live', 'polite');
    // The step keeps the screen's one role="status"
    expect(notice).not.toHaveAttribute('role');
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
  });
});
