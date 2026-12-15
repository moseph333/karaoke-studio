/**
 * Two things the timeline showed only to the eye. A nudge changes the times printed on the
 * row, and somebody on the nudge button with a screen reader heard nothing; the line being
 * sung is lit in yellow, and nothing else said which one it was.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LyricTimelineEditor } from '../../components/LyricTimelineEditor';
import type { LyricLine } from '../../types';

const line = (id: number, text: string, start: number): LyricLine => ({
  id,
  text,
  start_time: start,
  end_time: start + 3,
  words: text.split(' ').map((word, n) => ({
    word,
    start_time: start + n * 0.5,
    end_time: start + n * 0.5 + 0.5,
  })),
});
const LINES = [line(1, 'Is this the real life', 5), line(2, 'Is this just fantasy', 9)];

const editor = (currentTime: number) => (
  <LyricTimelineEditor
    lines={LINES}
    currentTime={currentTime}
    duration={60}
    onSeek={vi.fn()}
    onSaveLines={vi.fn()}
  />
);

describe('what the timeline says without being seen', () => {
  it('says a line’s new start after a nudge, politely', async () => {
    const user = userEvent.setup();
    const { container } = render(editor(0));
    const said = container.querySelector('p[aria-live="polite"].sr-only') as HTMLElement;
    expect(said).toHaveTextContent('');

    await user.click(screen.getByRole('button', { name: /nudge line 1 0.2s later/i }));
    expect(said).toHaveTextContent('Line 1 now starts at 5.20 seconds');

    await user.click(screen.getByRole('button', { name: /nudge line 2 0.2s earlier/i }));
    expect(said).toHaveTextContent('Line 2 now starts at 8.80 seconds');
  });

  it('marks the line being sung as the current one', () => {
    const { rerender } = render(editor(5.6));
    const first = screen.getByRole('button', { name: /Is this the real life: jump to this line/ });
    const second = screen.getByRole('button', { name: /Is this just fantasy: jump to this line/ });
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(second).not.toHaveAttribute('aria-current');

    rerender(editor(9.6));
    expect(first).not.toHaveAttribute('aria-current');
    expect(second).toHaveAttribute('aria-current', 'true');
  });
});
