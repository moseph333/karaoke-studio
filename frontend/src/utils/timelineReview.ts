/**
 * Timeline review checks
 *
 * Flags lyric lines whose timing is likely to look wrong on stage so the editor can
 * offer a "Needs review" filter: low alignment confidence, missing word timings,
 * words too short to see, and lines that run into the next line of the same voice.
 *
 * A flagged line can be marked as looking right ("Looks right" under it). The line then
 * keeps `reviewed`, a signature of its words, timing and what was flagged, and its flags stay
 * off while it still matches: change its words or timing, or let a new problem appear (the
 * next line moved into it), and the line is flagged again. The same goes for a line the
 * server wrote as heard ("Heard, check the words").
 */

import thresholds from '@shared/confidence_thresholds.json';
import { normalizeSingerRole } from '../components/stage/singers';
import { LyricLine } from '../types';
import { fnv1a32 } from './lyricsReview';
import { lineContentKey } from './manualEdits';

export type LineIssueKind = 'low_confidence' | 'no_words' | 'short_words' | 'overlap';

export interface LineIssue {
  kind: LineIssueKind;
  message: string;
}

/** Lines aligned below this confidence (0–1) are flagged for review, as in the backend's
 * sync report. */
export const LOW_CONFIDENCE_THRESHOLD = thresholds.low;
/** Words shorter than this (seconds) flash by too quickly to read. */
export const MIN_VISIBLE_WORD_SECONDS = 0.02;
/** Overlap (seconds) tolerated between consecutive lines of the same voice. */
export const OVERLAP_TOLERANCE_SECONDS = 0.05;

/** Whether two lines are sung by the same single voice ("s2" and "partner" are one voice). */
const sameVoice = (a: LyricLine, b: LyricLine): boolean => {
  const sa = normalizeSingerRole(a.singer);
  return sa === normalizeSingerRole(b.singer) && sa !== 'both';
};

export function getLineIssues(line: LyricLine, next?: LyricLine | null): LineIssue[] {
  const issues: LineIssue[] = [];
  const confidence = line.confidence;
  if (
    typeof confidence === 'number' &&
    Number.isFinite(confidence) &&
    confidence < LOW_CONFIDENCE_THRESHOLD
  ) {
    issues.push({
      kind: 'low_confidence',
      message: `Low sync confidence (${Math.round(Math.max(0, confidence) * 100)}%)`,
    });
  }

  const words = line.words ?? [];
  if (words.length === 0) {
    if (line.text.trim()) issues.push({ kind: 'no_words', message: 'No word timings' });
  } else {
    const short = words.filter((w) => w.end_time - w.start_time < MIN_VISIBLE_WORD_SECONDS).length;
    if (short > 0) {
      issues.push({
        kind: 'short_words',
        message: `${short} word${short === 1 ? '' : 's'} too short to see`,
      });
    }
  }

  if (next && sameVoice(line, next)) {
    const overlap = line.end_time - next.start_time;
    if (overlap > OVERLAP_TOLERANCE_SECONDS) {
      issues.push({
        kind: 'overlap',
        message: `Overlaps the next line by ${overlap.toFixed(2)}s`,
      });
    }
  }
  return issues;
}

/** A line the server wrote as it heard it, until somebody changes it: the timeline marks it
 * "Heard, check the words". */
export const wordsToCheck = (line: LyricLine): boolean =>
  line.added === 'heard' && line.align_method !== 'manual';

/** What a line's `reviewed` must hold for it to count as looking right: a signature of its
 * words and timing and of what was flagged on it. */
export function reviewSignature(line: LyricLine, issues: readonly LineIssue[]): string {
  const flagged: string[] = issues.map((issue) => issue.kind);
  if (wordsToCheck(line)) flagged.push('heard');
  return fnv1a32(`${lineContentKey(line)}\u0004${flagged.sort().join(',')}`);
}

/** The line marked as looking right, as it is now beside `next`. */
export function markLineReviewed(line: LyricLine, next?: LyricLine | null): LyricLine {
  return { ...line, reviewed: reviewSignature(line, getLineIssues(line, next)) };
}

/** The line with its mark taken off. */
export function unmarkLineReviewed(line: LyricLine): LyricLine {
  if (line.reviewed === undefined) return line;
  const rest = { ...line };
  delete rest.reviewed;
  return rest;
}

export interface LineReview {
  /** Issues for every flagged line not marked as looking right, keyed by line id. */
  issues: Map<number, LineIssue[]>;
  /** Lines written as heard ("Heard, check the words") not marked as looking right. */
  heard: Set<number>;
  /** Lines that were flagged and marked as looking right, and still match the mark. */
  reviewed: Set<number>;
}

/** What every line of the song is flagged for, leaving out lines marked as looking right. */
export function reviewLines(lines: LyricLine[]): LineReview {
  const review: LineReview = { issues: new Map(), heard: new Set(), reviewed: new Set() };
  lines.forEach((line, idx) => {
    const issues = getLineIssues(line, lines[idx + 1] ?? null);
    const heard = wordsToCheck(line);
    if (issues.length === 0 && !heard) return;
    if (line.reviewed && line.reviewed === reviewSignature(line, issues)) {
      review.reviewed.add(line.id);
      return;
    }
    if (issues.length > 0) review.issues.set(line.id, issues);
    if (heard) review.heard.add(line.id);
  });
  return review;
}

/** Issues for every flagged line, keyed by line id. Lines without issues, and lines marked as
 * looking right, are omitted. */
export function collectLineIssues(lines: LyricLine[]): Map<number, LineIssue[]> {
  return reviewLines(lines).issues;
}
