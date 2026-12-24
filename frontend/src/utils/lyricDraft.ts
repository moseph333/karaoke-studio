/**
 * Unsaved lyric edits kept in this browser, so a phone that drops the tab does not lose
 * them. A draft is for one song and one saved revision: a newer save elsewhere wins.
 */

import type { LyricLine } from '../types';

const keyFor = (projectId: string) => `karaoke_lyric_draft_${projectId}`;

export interface LyricDraft {
  lyricsRev: number;
  lines: LyricLine[];
}

export function readLyricDraft(projectId: string, lyricsRev: number): LyricLine[] | null {
  try {
    const raw = localStorage.getItem(keyFor(projectId));
    if (!raw) return null;
    const draft = JSON.parse(raw) as LyricDraft;
    if (!draft || !Array.isArray(draft.lines) || draft.lyricsRev !== lyricsRev) return null;
    return draft.lines;
  } catch {
    return null;
  }
}

export function writeLyricDraft(projectId: string, lyricsRev: number, lines: LyricLine[]): void {
  try {
    localStorage.setItem(
      keyFor(projectId),
      JSON.stringify({ lyricsRev, lines } satisfies LyricDraft)
    );
  } catch {
    // Storage full or blocked: the in-memory edits are still there while the tab lives
  }
}

export function clearLyricDraft(projectId: string): void {
  try {
    localStorage.removeItem(keyFor(projectId));
  } catch {
    // ignore
  }
}
