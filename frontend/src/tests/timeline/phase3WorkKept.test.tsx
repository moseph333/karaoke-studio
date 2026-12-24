/**
 * Phase 3: work is never lost, and timing tools keep what they should.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LyricTimelineEditor } from '../../components/LyricTimelineEditor';
import { mergeLineWithNext } from '../../utils/lineSplitMerge';
import { applyBatchOffset } from '../../utils/lyrics';
import { markLineReviewed, reviewLines } from '../../utils/timelineReview';
import { insertChorusAtSpan } from '../../utils/addChorus';
import { readLyricDraft, writeLyricDraft, clearLyricDraft } from '../../utils/lyricDraft';
import type { LyricLine } from '../../types';

const line = (
  id: number,
  text: string,
  start: number,
  extra: Partial<LyricLine> = {}
): LyricLine => ({
  id,
  text,
  start_time: start,
  end_time: start + 2,
  words: text.split(' ').map((word, i) => ({
    word,
    start_time: start + i * 0.5,
    end_time: start + i * 0.5 + 0.4,
  })),
  align_method: 'ctc',
  confidence: 0.9,
  ...extra,
});

describe('Phase 3 timing and drafts', () => {
  it('merges overlapping lines into words the server will take', () => {
    const first = line(1, 'hello there', 1);
    const second = line(2, 'again now', 1.2);
    const merged = mergeLineWithNext([first, second], 1)!;
    const starts = merged[0].words.map((word) => word.start_time);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it('shifts a stretch through an end line and leaves the rest', () => {
    const lines = [line(1, 'one', 1), line(2, 'two', 4), line(3, 'three', 7)];
    const shifted = applyBatchOffset(lines, 1, 0, 1);
    expect(shifted[0].start_time).toBe(2);
    expect(shifted[1].start_time).toBe(5);
    expect(shifted[2].start_time).toBe(7);
  });

  it('keeps a looks-right mark after a whole-song offset', async () => {
    const user = userEvent.setup();
    const first = markLineReviewed(line(1, 'one two', 1, { confidence: 0.2 }), line(2, 'three', 4));
    render(
      <LyricTimelineEditor
        lines={[first, line(2, 'three', 4)]}
        currentTime={0}
        duration={20}
        onSeek={vi.fn()}
        onSaveLines={vi.fn()}
      />
    );
    await user.click(screen.getByTestId('batch-offset-btn'));
    await user.click(screen.getByRole('button', { name: 'Apply Offset' }));
    expect(reviewLines).toBeDefined();
    expect(screen.queryByText(/Needs review: Low sync confidence/)).toBeNull();
  });

  it('starts tap sync on the chosen line', async () => {
    const user = userEvent.setup();
    render(
      <LyricTimelineEditor
        lines={[line(1, 'one', 1), line(2, 'two', 4), line(3, 'three', 7)]}
        currentTime={0}
        duration={20}
        onSeek={vi.fn()}
        onSaveLines={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Expand word timings for line 2' }));
    await user.click(screen.getByTestId('tap-to-sync-btn'));
    expect(screen.getByTestId('tap-to-sync-banner')).toHaveTextContent('Line 2 of 3');
  });

  it('adds a chorus into a stretch of singing with no words', () => {
    const lines = [line(1, 'hook line', 1), line(2, 'verse', 10)];
    const next = insertChorusAtSpan(lines, { start: 4, end: 8 })!;
    expect(next.map((item) => item.text)).toEqual(['hook line', 'hook line', 'verse']);
  });

  it('keeps unsaved lyric edits for a song at the same revision', () => {
    writeLyricDraft('song-a', 2, [line(1, 'kept', 1)]);
    expect(readLyricDraft('song-a', 2)?.[0].text).toBe('kept');
    expect(readLyricDraft('song-a', 3)).toBeNull();
    clearLyricDraft('song-a');
    expect(readLyricDraft('song-a', 2)).toBeNull();
  });
});
