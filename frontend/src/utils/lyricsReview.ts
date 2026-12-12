/**
 * Lyrics somebody marked as right.
 *
 * The lyric check can doubt a song's lyrics (another song's, or another version's) and is
 * sometimes wrong. Somebody who has listened marks them as right in the song check-up: the
 * server keeps a fingerprint of the saved words as `lyrics_reviewed`, and the check's warning
 * stays off while the words are the same. Other words, a retyped, added or deleted line,
 * change the fingerprint and bring the warning back; re-timing does not.
 *
 * The backend computes the same fingerprint (`services/lyrics_review.py`); the cases in
 * `@shared/lyrics_fingerprint_cases.json` pin both sides to it.
 */

import { apiFetch, readApiError } from '../api';
import type { RequestBody } from '../apiSchema';
import type { LyricLine, ProjectState } from '../types';

// What separates words: the same characters as the backend (JavaScript's \s and Python's
// differ at the edges, so neither is used)
const SPACE = /[ \t\n\r\f\v\u00a0\u3000]+/g;

/** The 32-bit FNV-1a hash of `text`'s UTF-8 bytes, as 8 hex digits. */
export function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** The fingerprint of the words of `lines`: each line's text with its spacing collapsed,
 * empty lines and lines the server added left out, one line to a row. */
export function lyricsFingerprint(lines: ReadonlyArray<Pick<LyricLine, 'text' | 'added'>>): string {
  const rows = lines
    .filter((line) => !line.added)
    .map((line) => (line.text ?? '').replace(SPACE, ' ').trim())
    .filter(Boolean);
  return fnv1a32(rows.join('\n'));
}

/** Whether somebody marked the song's lyrics as right, and they are still the same. */
export function lyricsMarkedRight(
  project: Pick<ProjectState, 'lines' | 'lyrics_reviewed'>
): boolean {
  const stored = project.lyrics_reviewed;
  return typeof stored === 'string' && stored === lyricsFingerprint(project.lines ?? []);
}

/** Marks the song's saved lyrics as right, or takes the mark off. Answers the fingerprint the
 * server kept, or null; throws the server's reason when it refuses. */
export async function saveLyricsReviewed(
  projectId: string,
  reviewed: boolean
): Promise<string | null> {
  const res = await apiFetch(`/api/project/${projectId}/lyrics-reviewed`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reviewed } satisfies RequestBody<
      '/api/project/{project_id}/lyrics-reviewed',
      'put'
    >),
  });
  if (!res.ok) throw new Error(await readApiError(res, 'Could not save that'));
  const saved: { lyrics_reviewed?: unknown } | null = await res.json().catch(() => null);
  return typeof saved?.lyrics_reviewed === 'string' ? saved.lyrics_reviewed : null;
}
