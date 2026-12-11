/**
 * Ctrl/⌘+S saves the lyric edits, with what is being typed in a line kept first.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LyricTimelineEditor } from '../../components/LyricTimelineEditor';
import { recalculateWordTimings } from '../../utils/lyrics';
import type { LyricLine } from '../../types';

const lines: LyricLine[] = [
  {
    id: 1,
    text: 'City lights',
    start_time: 2,
    end_time: 5,
    words: recalculateWordTimings('City lights', 2, 5),
  },
  {
    id: 2,
    text: 'All night long',
    start_time: 7,
    end_time: 10,
    words: recalculateWordTimings('All night long', 7, 10),
  },
];

function renderEditor(onSaveLines = vi.fn().mockResolvedValue(undefined)) {
  render(
    <LyricTimelineEditor
      lines={lines}
      currentTime={0}
      duration={60}
      onSeek={vi.fn()}
      onSaveLines={onSaveLines}
    />
  );
  return onSaveLines;
}

/** Presses the key on whatever has focus; says whether the browser's own save was stopped. */
function pressSave(init: KeyboardEventInit = { ctrlKey: true }): boolean {
  const target = document.activeElement ?? document.body;
  return !fireEvent.keyDown(target, { key: 's', ...init });
}

afterEach(() => {
  document.querySelectorAll('[data-test-dialog]').forEach((el) => el.remove());
});

describe('saving lyric edits from the keyboard', () => {
  it('saves the edits on Ctrl+S and on ⌘+S', async () => {
    const user = userEvent.setup();
    const onSaveLines = renderEditor();

    await user.click(screen.getByRole('button', { name: 'Nudge line 1 0.2s later' }));
    expect(pressSave()).toBe(true);
    await waitFor(() => expect(onSaveLines).toHaveBeenCalledTimes(1));
    expect(onSaveLines.mock.calls[0][0][0].start_time).toBeCloseTo(2.2);
    await waitFor(() => expect(screen.queryByTestId('save-lyrics-btn')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Nudge line 2 0.2s later' }));
    expect(pressSave({ metaKey: true })).toBe(true);
    await waitFor(() => expect(onSaveLines).toHaveBeenCalledTimes(2));
  });

  it('keeps the browser from saving the page even with nothing to save', async () => {
    const onSaveLines = renderEditor();

    expect(pressSave()).toBe(true);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(onSaveLines).not.toHaveBeenCalled();
  });

  it('keeps the words being typed in a line, saves them and returns focus to the row', async () => {
    const user = userEvent.setup();
    const onSaveLines = renderEditor();

    await user.click(screen.getByTestId('edit-line-text-1'));
    const field = screen.getByTestId('line-text-input-1');
    await user.clear(field);
    await user.type(field, 'City nights');
    expect(pressSave()).toBe(true);

    await waitFor(() => expect(onSaveLines).toHaveBeenCalledTimes(1));
    expect(onSaveLines.mock.calls[0][0][0].text).toBe('City nights');
    expect(screen.queryByTestId('line-text-input-1')).toBeNull();
    expect(screen.getByTestId('edit-line-text-1')).toHaveFocus();
  });

  it('leaves other chords of S alone', async () => {
    const user = userEvent.setup();
    const onSaveLines = renderEditor();
    await user.click(screen.getByRole('button', { name: 'Nudge line 1 0.2s later' }));

    expect(pressSave({ ctrlKey: true, shiftKey: true })).toBe(false);
    expect(pressSave({ ctrlKey: true, altKey: true })).toBe(false);
    expect(pressSave({})).toBe(false);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(onSaveLines).not.toHaveBeenCalled();
  });

  it('saves nothing under a dialog', async () => {
    const user = userEvent.setup();
    const onSaveLines = renderEditor();
    await user.click(screen.getByRole('button', { name: 'Nudge line 1 0.2s later' }));

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('data-test-dialog', '');
    document.body.appendChild(dialog);

    expect(pressSave()).toBe(true);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(onSaveLines).not.toHaveBeenCalled();
  });

  it('says the key on the Save button', async () => {
    const user = userEvent.setup();
    renderEditor();
    await user.click(screen.getByRole('button', { name: 'Nudge line 1 0.2s later' }));

    await user.hover(screen.getByTestId('save-lyrics-btn'));
    expect(await screen.findByText('Ctrl+S')).toBeInTheDocument();
  });
});
