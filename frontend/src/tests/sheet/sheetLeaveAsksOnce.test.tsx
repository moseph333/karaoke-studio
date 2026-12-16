/**
 * Leaving the studio for the sheet with unsaved lyric edits asks once. The command asks in
 * its own words; the editor's guard, which has the browser ask "Leave site?" on any other
 * way out, stands down for a leave the user has just agreed to.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { LyricTimelineEditor } from '../../components/LyricTimelineEditor';
import type { LyricLine } from '../../types';
import { AGREED_LEAVE_MS, agreeToLeave } from '../../utils/agreedLeave';

const lines: LyricLine[] = [
  {
    id: 1,
    text: 'City lights',
    start_time: 5,
    end_time: 8,
    words: [
      { word: 'City', start_time: 5, end_time: 6 },
      { word: 'lights', start_time: 6, end_time: 8 },
    ],
  },
];

/** Whether the browser would ask "Leave site?" if the page were left now. */
function browserWouldAsk(): boolean {
  const leaving = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
}

function editorWithUnsavedEdits() {
  render(
    <LyricTimelineEditor
      lines={lines}
      currentTime={0}
      duration={60}
      onSeek={vi.fn()}
      onSaveLines={vi.fn()}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: /nudge line 1 0.2s later/i }));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('leaving with unsaved lyric edits', () => {
  it('has the browser ask on a way out nobody was asked about', () => {
    editorWithUnsavedEdits();

    expect(browserWouldAsk()).toBe(true);
  });

  it('does not ask a second time once the user has agreed to leave', () => {
    editorWithUnsavedEdits();

    agreeToLeave();

    expect(browserWouldAsk()).toBe(false);
  });

  it('asks again when that leave did not happen', () => {
    vi.useFakeTimers();
    editorWithUnsavedEdits();
    agreeToLeave();

    act(() => {
      vi.advanceTimersByTime(AGREED_LEAVE_MS + 1);
    });

    expect(browserWouldAsk()).toBe(true);
  });
});
