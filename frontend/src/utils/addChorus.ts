/**
 * A chorus the lyrics wrote once: copy the last few lines before a stretch of singing
 * that has no words, timed across that stretch.
 */

import type { LyricLine } from '../types';
import { recalculateWordTimings } from './lyrics';
import type { VocalSpan } from './uncoveredVocals';

const CHORUS_LINES = 4;

export function chorusForUncoveredSpan(lines: LyricLine[], span: VocalSpan): LyricLine[] | null {
  const before = lines.filter((line) => line.end_time <= span.start + 0.05);
  if (before.length === 0) return null;
  const source = before.slice(-Math.min(CHORUS_LINES, before.length));
  const length = Math.max(0.4, span.end - span.start);
  const slice = length / source.length;
  return source.map((line, idx) => {
    const start = span.start + idx * slice;
    const end = idx === source.length - 1 ? span.end : span.start + (idx + 1) * slice;
    return {
      id: 0,
      text: line.text,
      start_time: start,
      end_time: end,
      words: recalculateWordTimings(line.text, start, end),
      singer: line.singer,
    };
  });
}

export function insertChorusAtSpan(lines: LyricLine[], span: VocalSpan): LyricLine[] | null {
  const chorus = chorusForUncoveredSpan(lines, span);
  if (!chorus) return null;
  const at = lines.findIndex((line) => line.start_time >= span.start);
  const next = [...lines];
  next.splice(at < 0 ? lines.length : at, 0, ...chorus);
  return next.map((line, idx) => ({ ...line, id: idx + 1 }));
}
