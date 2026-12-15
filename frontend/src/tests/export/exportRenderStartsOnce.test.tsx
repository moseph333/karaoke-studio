/**
 * The render button stayed live until the server answered that the render had started. On a
 * slow connection a second press asked for a second render, which was answered with an
 * error about a render that was running fine.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportModal } from '../../components/ExportModal';
import type { ProjectState } from '../../types';

const song: ProjectState = {
  id: 'song',
  title: 'Song',
  artist: 'Artist',
  status: 'ready',
  progress: 100,
  lines: [],
  semitones: 0,
  guide_volume: 0,
};

describe('starting a render', () => {
  it('asks once, however often the button is pressed while the start is on its way', async () => {
    const user = userEvent.setup();
    let started: () => void = () => {};
    const onStartRender = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          started = resolve;
        })
    );
    render(<ExportModal project={song} isOpen onClose={vi.fn()} onStartRender={onStartRender} />);

    const button = screen.getByRole('button', { name: /render .*video/i });
    await user.click(button);
    await user.click(button);
    await user.click(button);

    expect(onStartRender).toHaveBeenCalledTimes(1);
    expect(button).toHaveTextContent('Starting…');

    // The server refused it: the button is live again for another try
    await act(async () => started());
    expect(screen.getByRole('button', { name: /render .*video/i })).toHaveTextContent(
      'Render 1080p Video'
    );
    await user.click(screen.getByRole('button', { name: /render .*video/i }));
    expect(onStartRender).toHaveBeenCalledTimes(2);
  });
});
