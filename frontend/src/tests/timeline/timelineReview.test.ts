import { describe, it, expect } from 'vitest';
import {
  collectLineIssues,
  getLineIssues,
  LOW_CONFIDENCE_THRESHOLD,
  markLineReviewed,
  reviewLines,
  unmarkLineReviewed,
  wordsToCheck,
} from '../../utils/timelineReview';
import { LyricLine } from '../../types';

const line = (overrides: Partial<LyricLine> = {}): LyricLine => ({
  id: 1,
  text: 'Hello world',
  start_time: 1,
  end_time: 3,
  words: [
    { word: 'Hello', start_time: 1, end_time: 2 },
    { word: 'world', start_time: 2, end_time: 3 },
  ],
  ...overrides,
});

describe('timeline review checks', () => {
  it('reports nothing for a well-timed line', () => {
    expect(getLineIssues(line(), line({ id: 2, start_time: 3.5, end_time: 5 }))).toEqual([]);
  });

  it('flags low alignment confidence but not confident or unmeasured lines', () => {
    expect(getLineIssues(line({ confidence: 0.42 }))).toEqual([
      { kind: 'low_confidence', message: 'Low sync confidence (42%)' },
    ]);
    expect(getLineIssues(line({ confidence: LOW_CONFIDENCE_THRESHOLD }))).toEqual([]);
    expect(getLineIssues(line({ confidence: undefined }))).toEqual([]);
    expect(getLineIssues(line({ confidence: Number.NaN }))).toEqual([]);
  });

  it('flags lines with text but no word timings, ignoring blank lines', () => {
    expect(getLineIssues(line({ words: [] })).map((i) => i.kind)).toEqual(['no_words']);
    expect(getLineIssues(line({ text: '   ', words: [] }))).toEqual([]);
  });

  it('counts words too short to see', () => {
    const issues = getLineIssues(
      line({
        words: [
          { word: 'a', start_time: 1, end_time: 1 },
          { word: 'b', start_time: 1, end_time: 1.01 },
          { word: 'c', start_time: 1.01, end_time: 2 },
        ],
      })
    );
    expect(issues).toEqual([{ kind: 'short_words', message: '2 words too short to see' }]);
  });

  it('flags overlaps with the next line of the same voice only', () => {
    const next = line({ id: 2, start_time: 2.5, end_time: 4 });
    expect(getLineIssues(line(), next)).toEqual([
      { kind: 'overlap', message: 'Overlaps the next line by 0.50s' },
    ]);
    // Duet partners and unison lines may legitimately overlap
    expect(getLineIssues(line(), { ...next, singer: 'singer2' })).toEqual([]);
    expect(getLineIssues(line({ singer: 'both' }), { ...next, singer: 'both' })).toEqual([]);
    // Tiny overlaps from rounding are tolerated
    expect(getLineIssues(line(), { ...next, start_time: 2.97 })).toEqual([]);
  });

  it('collects issues by line id and omits clean lines', () => {
    const lines = [
      line({ id: 1 }),
      line({ id: 2, start_time: 4, end_time: 6, words: [] }),
      line({ id: 3, start_time: 7, end_time: 9, confidence: 0.2 }),
    ];
    const issues = collectLineIssues(lines);
    expect([...issues.keys()]).toEqual([2, 3]);
    expect(issues.get(3)?.[0].kind).toBe('low_confidence');
  });
});

describe('lines marked as looking right', () => {
  const unsure = line({ confidence: 0.3, align_method: 'ctc' });
  const next = line({ id: 2, start_time: 3.5, end_time: 5 });

  it('are left out of the flagged lines while they match the mark', () => {
    const marked = markLineReviewed(unsure, next);
    const review = reviewLines([marked, next]);
    expect(review.issues.size).toBe(0);
    expect([...review.reviewed]).toEqual([1]);
    expect(collectLineIssues([marked, next]).size).toBe(0);
  });

  it('are flagged again when their words or timing change', () => {
    const marked = markLineReviewed(unsure, next);
    const retyped = { ...marked, text: 'Hello there' };
    const moved = {
      ...marked,
      start_time: 1.2,
      words: marked.words.map((w) => ({ ...w, start_time: w.start_time + 0.2 })),
    };
    expect(collectLineIssues([retyped, next]).has(1)).toBe(true);
    expect(collectLineIssues([moved, next]).has(1)).toBe(true);
  });

  it('are flagged again when a new problem appears, like the next line moving into them', () => {
    const marked = markLineReviewed(unsure, next);
    const overlapping = { ...next, start_time: 2 };
    expect(
      collectLineIssues([marked, overlapping])
        .get(1)
        ?.map((i) => i.kind)
    ).toEqual(['low_confidence', 'overlap']);
  });

  it('can have the mark taken off', () => {
    const marked = markLineReviewed(unsure, next);
    const unmarked = unmarkLineReviewed(marked);
    expect(unmarked).not.toHaveProperty('reviewed');
    expect(collectLineIssues([unmarked, next]).has(1)).toBe(true);
    expect(unmarkLineReviewed(unsure)).toBe(unsure);
  });

  it('cover a line written as heard until somebody changes it', () => {
    const heard = line({ added: 'heard', align_method: 'ctc', confidence: 0.9 });
    expect(wordsToCheck(heard)).toBe(true);
    expect([...reviewLines([heard]).heard]).toEqual([1]);

    const marked = markLineReviewed(heard);
    expect(reviewLines([marked]).heard.size).toBe(0);
    expect([...reviewLines([marked]).reviewed]).toEqual([1]);
    expect(wordsToCheck({ ...heard, align_method: 'manual' })).toBe(false);
  });

  it('do not count a line that was never flagged as reviewed', () => {
    expect(reviewLines([markLineReviewed(line(), next)]).reviewed.size).toBe(0);
  });
});
