/**
 * "Run a show" from the studio with unsaved lyric edits asks once. The command asks in its
 * own words and then leaves the page; the editor's guard, which has the browser ask "Leave
 * site?" on any other way out, stands down for a leave the user has just agreed to.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LyricTimelineEditor } from '../../components/LyricTimelineEditor';
import type { LyricLine } from '../../types';
import { openShow } from '../../utils/stageWindowOpen';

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

describe('opening the show with unsaved lyric edits', () => {
  // In this order: an agreed leave holds for two seconds, which the next test would be inside
  it('still has the browser ask where nobody was asked (the home screen row)', () => {
    editorWithUnsavedEdits();

    openShow();

    expect(browserWouldAsk()).toBe(true);
  });

  it('does not have the browser ask again once the command was told to go', () => {
    editorWithUnsavedEdits();

    openShow({ agreed: true });

    expect(browserWouldAsk()).toBe(false);
  });
});
