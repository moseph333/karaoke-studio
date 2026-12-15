/**
 * A failed song's screen gives its reason in a sentence or two. Help's "Fix a problem" tab
 * has the fuller list of problems and what to do about each, but nothing on the failed
 * screen led there: the Help button opened on keyboard shortcuts.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProcessingView } from '../../components/ProcessingView';
import type { ProjectState } from '../../types';

const song = (status: ProjectState['status']): ProjectState => ({
  id: 'song',
  title: 'Failing Song',
  artist: 'Nobody',
  status,
  progress: 20,
  lines: [],
  semitones: 0,
  guide_volume: 0,
  error: 'ERROR: [youtube] abc: Video unavailable',
});

const view = (project: ProjectState, onOpenHelpFix?: () => void) => (
  <ProcessingView
    project={project}
    onCancelProcess={vi.fn()}
    onResetProject={vi.fn()}
    onOpenHelpFix={onOpenHelpFix}
  />
);

describe('from a failed song to Help’s list of fixes', () => {
  it('offers the list of fixes on the failed screen', async () => {
    const user = userEvent.setup();
    const onOpenHelpFix = vi.fn();
    render(view(song('error'), onOpenHelpFix));

    await user.click(screen.getByRole('button', { name: 'Fix a problem: open Help' }));
    expect(onOpenHelpFix).toHaveBeenCalledTimes(1);
  });

  it('does not offer it while the song is being made, or without a Help to open', () => {
    const { rerender } = render(view(song('separating'), vi.fn()));
    expect(screen.queryByRole('button', { name: /Fix a problem/ })).toBeNull();

    rerender(view(song('error')));
    expect(screen.queryByRole('button', { name: /Fix a problem/ })).toBeNull();
  });
});
