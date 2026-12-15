/**
 * The Export dialog's video section swaps its buttons with the render's state. A press that
 * starts or cancels a render, "Try again" and a render that ends each take away the control
 * the keyboard was on; the focus then goes to the section's heading, which names the new
 * state, and never to the page.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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

const modal = (project: ProjectState) => (
  <ExportModal project={project} isOpen onClose={vi.fn()} onStartRender={vi.fn()} />
);
const heading = () => document.getElementById('export-video-heading');

describe('focus in the Export dialog as a render moves on', () => {
  it('goes to the heading when the pressed button leaves with the idle state', () => {
    const { rerender } = render(modal(song));
    const start = screen.getByRole('button', { name: /render .*video/i });
    start.focus();

    rerender(modal({ ...song, render_status: 'rendering', render_progress: 1 }));

    expect(start).not.toBeInTheDocument();
    expect(heading()).toHaveFocus();
    expect(heading()).toHaveTextContent('Rendering the video');
  });

  it('goes to the heading when a render ends under the Cancel button', () => {
    const { rerender } = render(
      modal({ ...song, render_status: 'rendering', render_progress: 40 })
    );
    const cancel = screen.getByRole('button', { name: /cancel/i });
    cancel.focus();

    rerender(modal({ ...song, render_status: 'completed', video_url: '/static/output/song.mp4' }));

    expect(heading()).toHaveFocus();
    expect(heading()).toHaveTextContent('Your video is ready');
  });

  it('leaves the focus alone when it is on a control that stayed', () => {
    const { rerender } = render(modal(song));
    const close = screen.getByRole('button', { name: /close/i });
    close.focus();

    rerender(modal({ ...song, render_status: 'rendering', render_progress: 1 }));

    expect(close).toHaveFocus();
  });
});
