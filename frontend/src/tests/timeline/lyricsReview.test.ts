/**
 * Lyrics marked as right: the fingerprint of their words must be the backend's
 * (services/lyrics_review.py), so the check-up and the host screen agree on whether the mark
 * still holds.
 */

import { describe, expect, it } from 'vitest';
import cases from '@shared/lyrics_fingerprint_cases.json';
import { fnv1a32, lyricsFingerprint, lyricsMarkedRight } from '../../utils/lyricsReview';
import type { LyricLine } from '../../types';

describe('the lyrics fingerprint', () => {
  it.each(cases.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(lyricsFingerprint(c.lines as Pick<LyricLine, 'text' | 'added'>[])).toBe(c.fingerprint);
  });

  it('is FNV-1a as published', () => {
    expect(fnv1a32('')).toBe('811c9dc5');
    expect(fnv1a32('a')).toBe('e40c292c');
    expect(fnv1a32('foobar')).toBe('bf9cf968');
  });
});

describe('whether the mark still holds', () => {
  const lines: LyricLine[] = [
    { id: 1, text: 'City lights are calling', start_time: 1, end_time: 3, words: [] },
    { id: 2, text: 'We run until the morning', start_time: 3.5, end_time: 6, words: [] },
  ];
  const marked = { lines, lyrics_reviewed: lyricsFingerprint(lines) };

  it('holds while the words are the same, however they are timed', () => {
    expect(lyricsMarkedRight(marked)).toBe(true);
    const moved = lines.map((l) => ({ ...l, start_time: l.start_time + 2 }));
    expect(lyricsMarkedRight({ ...marked, lines: moved })).toBe(true);
  });

  it('ends when the words change, and is nothing without a fingerprint', () => {
    const retyped = [lines[0], { ...lines[1], text: 'We ran until the evening' }];
    expect(lyricsMarkedRight({ ...marked, lines: retyped })).toBe(false);
    expect(lyricsMarkedRight({ ...marked, lines: lines.slice(1) })).toBe(false);
    expect(lyricsMarkedRight({ lines })).toBe(false);
    expect(lyricsMarkedRight({ lines, lyrics_reviewed: null })).toBe(false);
  });
});
