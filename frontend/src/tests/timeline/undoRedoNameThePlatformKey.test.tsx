/**
 * The Undo and Redo buttons named "Ctrl+Z" and "Ctrl+Y" on every computer, a Mac included,
 * where the keys the timeline listens for are ⌘Z and ⌘Y (Save beside them already said ⌘).
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LyricTimelineEditor } from '../../components/LyricTimelineEditor';

const editor = (
  <LyricTimelineEditor
    lines={[{ id: 1, text: 'One line', start_time: 1, end_time: 3, words: [] }]}
    currentTime={0}
    duration={10}
    onSeek={vi.fn()}
    onSaveLines={vi.fn()}
  />
);

describe('the keys Undo and Redo name', () => {
  afterEach(() => vi.restoreAllMocks());

  it('are the Command key on a Mac', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(editor);
    expect(screen.getByTestId('undo-lyrics-btn')).toHaveAccessibleName('Undo lyric change (⌘+Z)');
    expect(screen.getByTestId('redo-lyrics-btn')).toHaveAccessibleName('Redo lyric change (⌘+Y)');
  });

  it('are Ctrl elsewhere', () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32');
    render(editor);
    expect(screen.getByTestId('undo-lyrics-btn')).toHaveAccessibleName(
      'Undo lyric change (Ctrl+Z)'
    );
    expect(screen.getByTestId('redo-lyrics-btn')).toHaveAccessibleName(
      'Redo lyric change (Ctrl+Y)'
    );
  });
});
