/**
 * The fullscreen stage covers the page, but the page behind it stayed in Tab's reach and
 * in a screen reader's reading order. It is now set aside (inert) while the stage is
 * fullscreen, and given back when it is not. The stage's volume is said as a percentage.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LyricDisplay } from '../../components/LyricDisplay';
import type { LyricLine } from '../../types';

const lines: LyricLine[] = [
  { id: 1, text: 'Every song has a stage', start_time: 1, end_time: 4, words: [] },
];

const Page = () => (
  <div>
    <header data-testid="page-header">
      <button type="button">Library</button>
    </header>
    <main>
      <section data-testid="other-panel">
        <button type="button">Save</button>
      </section>
      <div data-testid="stage-column">
        <LyricDisplay
          lines={lines}
          currentTime={0}
          duration={10}
          isPlaying={false}
          onSeek={vi.fn()}
        />
      </div>
    </main>
    <section aria-label="Notifications" data-testid="notices" />
    <div data-testid="already-inert" {...{ inert: '' }} />
  </div>
);

describe('the page behind a fullscreen stage', () => {
  it('is set aside while the stage is fullscreen and given back afterwards', () => {
    render(<Page />);
    const aside = () =>
      ['page-header', 'other-panel', 'stage-column', 'notices', 'already-inert'].map((id) =>
        screen.getByTestId(id).hasAttribute('inert')
      );
    expect(aside()).toEqual([false, false, false, false, true]);

    fireEvent.click(screen.getByTestId('stage-fullscreen-toggle'));
    // Everything beside the stage, but neither the stage's own column nor the notices
    expect(aside()).toEqual([true, true, false, false, true]);
    expect(screen.getByTestId('lyric-display-stage').closest('[inert]')).toBeNull();

    fireEvent.click(screen.getByTestId('stage-fullscreen-toggle'));
    // What was inert before the stage went fullscreen is left as it was
    expect(aside()).toEqual([false, false, false, false, true]);
  });

  it('says the stage volume as a percentage', () => {
    render(<Page />);
    fireEvent.click(screen.getByTestId('stage-fullscreen-toggle'));
    const volume = screen.getByTestId('stage-volume-slider');
    expect(volume.getAttribute('aria-valuetext')).toMatch(/^\d+%$/);
  });
});
