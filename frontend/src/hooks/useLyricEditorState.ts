/**
 * Lyric Editor State Hook
 *
 * Manages mutable lyric lines, line/word nudging, inline text editing,
 * insertion, deletion, dirty state tracking, multi-step undo/redo history,
 * batch offset timestamp shifting, and live tap-to-sync mode.
 *
 * Hand edits go through `setEditableLines`, which marks the lines they change as timed by
 * hand (see utils/manualEdits); aligner results, undo/redo and server updates set the lines
 * as they are.
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { LyricLine, WordTiming, SingerRole, BulkAssignOptions } from '../types';
import { useToast } from './useToast';
import { useLyricHistory } from './useLyricHistory';
import { useSaveShortcut } from './useSaveShortcut';
import {
  recalculateWordTimings,
  calculateLineInsertTimes,
  sanitizeTimestamp,
  applyBatchOffset,
} from '../utils/lyrics';
import { useTapCursorHistory } from './useTapCursorHistory';
import { markManualEdits, wordsSpreadEvenly } from '../utils/manualEdits';
import { markLineReviewed, unmarkLineReviewed } from '../utils/timelineReview';
import { mergeLineWithNext, splitLineAfterWord } from '../utils/lineSplitMerge';
import { leaveIsAgreed } from '../utils/agreedLeave';
import { clearLyricDraft, readLyricDraft, writeLyricDraft } from '../utils/lyricDraft';
import { getLineIssues, reviewSignature } from '../utils/timelineReview';
import { insertChorusAtSpan } from '../utils/addChorus';
import type { VocalSpan } from '../utils/uncoveredVocals';

export interface UseLyricEditorStateOptions {
  lines: LyricLine[];
  currentTime?: number;
  /** Live playback clock used for taps and new-line placement. */
  getCurrentTime?: () => number;
  duration: number;
  onSaveLines: (updatedLines: LyricLine[]) => Promise<void | boolean> | void;
  onDirtyChange?: (isDirty: boolean) => void;
  projectId?: string;
  lyricsRev?: number;
}

export function useLyricEditorState({
  lines,
  currentTime,
  getCurrentTime,
  duration,
  onSaveLines,
  onDirtyChange,
  projectId,
  lyricsRev = 0,
}: UseLyricEditorStateOptions) {
  const { toast } = useToast();
  const restored = projectId ? readLyricDraft(projectId, lyricsRev) : null;
  const [editableLines, setRawLines] = useState<LyricLine[]>(restored ?? lines);
  const [initialLines, setInitialLines] = useState<LyricLine[]>(lines);
  const initialLinesRef = useRef(initialLines);
  initialLinesRef.current = initialLines;

  const setEditableLines: React.Dispatch<React.SetStateAction<LyricLine[]>> = useCallback(
    (update) =>
      setRawLines((prev) =>
        markManualEdits(
          prev,
          typeof update === 'function' ? update(prev) : update,
          initialLinesRef.current
        )
      ),
    []
  );
  const [selectedLineId, setSelectedLineId] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const [editingLineId, setEditingLineId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState<string>('');
  const [lineToDelete, setLineToDelete] = useState<LyricLine | null>(null);
  /** What an edit did, for somebody who cannot see the row's times change. */
  const [said, setSaid] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);

  const recordTapCursorSnapshotRef = useRef<() => void>(() => {});
  const restoreTapCursorSnapshotRef = useRef<(direction?: 'undo' | 'redo') => number | null>(
    () => null
  );
  const restoredTapCursorActive = useRef<{ current: boolean }>({ current: false });

  const handleApplySnapshot = useCallback((restored: LyricLine[], direction?: 'undo' | 'redo') => {
    setRawLines(restored);
    const restoredTargetIndex = restoreTapCursorSnapshotRef.current(direction);
    // Outside tap-to-sync the tap cursor sits on line 1: following it would collapse the
    // line being edited and open the first one on every undo
    if (restoredTargetIndex !== null && restoredTapCursorActive.current.current) {
      setSelectedLineId(restored[restoredTargetIndex]?.id ?? null);
    }
  }, []);

  // Multi-step Undo / Redo history stack hook
  const {
    canUndo,
    canRedo,
    pushSnapshot: pushRawSnapshot,
    handleUndo,
    handleRedo,
    clearHistory: clearRawHistory,
  } = useLyricHistory({
    currentLines: editableLines,
    onApplySnapshot: handleApplySnapshot,
  });

  const pushSnapshot = useCallback(
    (linesToSave: LyricLine[]) => {
      recordTapCursorSnapshotRef.current();
      pushRawSnapshot(linesToSave);
    },
    [pushRawSnapshot]
  );

  const {
    isTapToSyncActive,
    setIsTapToSyncActive,
    tapSyncMode,
    setTapSyncMode,
    tapTargetIndex,
    setTapTargetIndex,
    tapTargetWordIndex,
    setTapTargetWordIndex,
    handleTriggerTap,
    recordTapCursorSnapshot,
    restoreTapCursorSnapshot,
    restoredTapCursorActiveRef,
    clearTapCursorHistory,
  } = useTapCursorHistory({
    editableLines,
    currentTime,
    getCurrentTime,
    duration,
    pushSnapshot,
    setEditableLines,
    setSelectedLineId,
    toast,
  });

  recordTapCursorSnapshotRef.current = recordTapCursorSnapshot;
  restoreTapCursorSnapshotRef.current = restoreTapCursorSnapshot;
  restoredTapCursorActive.current = restoredTapCursorActiveRef;

  const clearHistory = useCallback(() => {
    clearRawHistory();
    clearTapCursorHistory();
  }, [clearRawHistory, clearTapCursorHistory]);

  useEffect(() => {
    if (editingLineId !== null && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingLineId]);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(editableLines) !== JSON.stringify(initialLines),
    [editableLines, initialLines]
  );

  const prevLinesRef = useRef(lines);
  useEffect(() => {
    if (prevLinesRef.current !== lines) {
      prevLinesRef.current = lines;
      if (hasUnsavedChanges) {
        // The server's lines are what is saved, edits in progress or not: Discard goes back
        // to them, and an unsaved edit never makes an older timing look saved. A new array
        // with the same contents changes nothing (and must not re-render).
        setInitialLines((prev) => (JSON.stringify(prev) === JSON.stringify(lines) ? prev : lines));
      } else {
        setInitialLines(lines);
        setRawLines(lines);
        clearHistory();
      }
    }
  }, [lines, hasUnsavedChanges, clearHistory]);

  useEffect(() => {
    onDirtyChange?.(hasUnsavedChanges);
  }, [hasUnsavedChanges, onDirtyChange]);

  useEffect(() => {
    if (!projectId) return;
    if (hasUnsavedChanges) writeLyricDraft(projectId, lyricsRev, editableLines);
    else clearLyricDraft(projectId);
  }, [projectId, lyricsRev, hasUnsavedChanges, editableLines]);

  useEffect(() => {
    if (!projectId || !hasUnsavedChanges) return;
    const keep = () => writeLyricDraft(projectId, lyricsRev, editableLines);
    window.addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', keep);
    return () => {
      window.removeEventListener('pagehide', keep);
      document.removeEventListener('visibilitychange', keep);
    };
  }, [projectId, lyricsRev, hasUnsavedChanges, editableLines]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // A command that already asked about these edits is leaving: one question is enough
      if (leaveIsAgreed()) return undefined;
      e.preventDefault();
      e.returnValue = 'You have unsaved lyric timing changes. Are you sure you want to leave?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const clampWordBoundary = (
    words: WordTiming[],
    wordIndex: number,
    field: 'start_time' | 'end_time',
    value: number
  ) => {
    const targetWord = words[wordIndex];
    if (!targetWord) return;
    if (field === 'start_time') {
      const prevEnd = wordIndex > 0 ? words[wordIndex - 1].end_time : 0;
      const nextStart = wordIndex < words.length - 1 ? words[wordIndex + 1].start_time : Infinity;
      targetWord.start_time = sanitizeTimestamp(
        Math.min(targetWord.end_time, nextStart, Math.max(prevEnd, value))
      );
    } else {
      const prevStart = targetWord.start_time;
      const nextStart = wordIndex < words.length - 1 ? words[wordIndex + 1].start_time : Infinity;
      targetWord.end_time = sanitizeTimestamp(Math.min(nextStart, Math.max(prevStart, value)));
    }
  };

  const nudgeLine = (lineId: number, offset: number) => {
    pushSnapshot(editableLines);
    setEditableLines(
      editableLines.map((l) => {
        if (l.id !== lineId) return l;
        const minStart = Math.min(l.start_time, ...l.words.map((w) => w.start_time));
        const eff = offset < 0 ? Math.max(offset, -minStart) : offset;
        const start = sanitizeTimestamp(l.start_time + eff);
        // The row shows its new times; a screen reader on the nudge button hears them here
        setSaid(`Line ${lineId} now starts at ${start.toFixed(2)} seconds`);
        const end = Math.max(start, sanitizeTimestamp(l.end_time + eff));
        const words = l.words.map((w) => ({
          ...w,
          start_time: sanitizeTimestamp(w.start_time + eff),
          end_time: Math.max(
            sanitizeTimestamp(w.start_time + eff),
            sanitizeTimestamp(w.end_time + eff)
          ),
        }));
        return { ...l, start_time: start, end_time: end, words };
      })
    );
  };

  const nudgeWordBoundary = (
    lineId: number,
    wordIndex: number,
    field: 'start_time' | 'end_time',
    delta: number
  ) => {
    pushSnapshot(editableLines);
    setEditableLines(
      editableLines.map((l) => {
        if (l.id !== lineId) return l;
        const words = l.words.map((w) => ({ ...w }));
        clampWordBoundary(words, wordIndex, field, (words[wordIndex]?.[field] ?? 0) + delta);
        return {
          ...l,
          start_time: Math.min(...words.map((w) => w.start_time)),
          end_time: Math.max(...words.map((w) => w.end_time)),
          words,
        };
      })
    );
  };

  const nudgeWord = (lineId: number, wordIndex: number, delta: number) => {
    pushSnapshot(editableLines);
    setEditableLines(
      editableLines.map((l) => {
        if (l.id !== lineId) return l;
        const words = l.words.map((w) => ({ ...w }));
        const target = words[wordIndex];
        if (!target) return l;
        const dur = sanitizeTimestamp(target.end_time - target.start_time);
        const prevStart = wordIndex > 0 ? words[wordIndex - 1].start_time : 0;
        const nextStart = wordIndex < words.length - 1 ? words[wordIndex + 1].start_time : Infinity;
        const clampedStart = sanitizeTimestamp(
          Math.min(nextStart, Math.max(prevStart, target.start_time + delta))
        );
        target.start_time = clampedStart;
        target.end_time = sanitizeTimestamp(clampedStart + dur);
        return {
          ...l,
          start_time: Math.min(...words.map((w) => w.start_time)),
          end_time: Math.max(...words.map((w) => w.end_time)),
          words,
        };
      })
    );
  };

  const updateWordTiming = (
    lineId: number,
    wordIndex: number,
    field: 'start_time' | 'end_time',
    value: number
  ) => {
    pushSnapshot(editableLines);
    setEditableLines(
      editableLines.map((l) => {
        if (l.id !== lineId) return l;
        const words = l.words.map((w) => ({ ...w }));
        clampWordBoundary(words, wordIndex, field, value);
        return {
          ...l,
          start_time: Math.min(...words.map((w) => w.start_time)),
          end_time: Math.max(...words.map((w) => w.end_time)),
          words,
        };
      })
    );
  };

  const handleApplyBatchOffset = (
    deltaSeconds: number,
    fromLineIndex: number = 0,
    toLineIndex: number = editableLines.length - 1
  ) => {
    pushSnapshot(editableLines);
    const shifted = applyBatchOffset(editableLines, deltaSeconds, fromLineIndex, toLineIndex);
    // A whole-song shift is the same timing moved: keep how each line was timed, and
    // rewrite a "looks right" mark so it still matches the line it was given for
    const withMarks = shifted.map((line, idx) => {
      if (!editableLines[idx]?.reviewed) return line;
      return { ...line, reviewed: reviewSignature(line, getLineIssues(line, shifted[idx + 1])) };
    });
    setRawLines(withMarks);
    toast.success('Batch offset applied');
  };

  const handleReplaceLyrics = (newLines: LyricLine[]) => {
    // The server already saved a quick re-import: the studio's copy is what is saved
    setRawLines(newLines);
    setInitialLines(newLines);
    clearHistory();
    setSelectedLineId(newLines.length > 0 ? newLines[0].id : null);
    setTapTargetIndex(0);
    setTapTargetWordIndex(0);
  };

  const handleAddChorus = (span: VocalSpan) => {
    const next = insertChorusAtSpan(editableLines, span);
    if (!next) return;
    pushSnapshot(editableLines);
    setEditableLines(next);
    toast.success('Chorus added');
  };

  const handleSave = async () => {
    if (!hasUnsavedChanges || isSaving) return;
    setIsSaving(true);
    try {
      await onSaveLines(editableLines);
      setInitialLines(editableLines);
      clearHistory();
      if (projectId) clearLyricDraft(projectId);
      toast.success('Lyric changes saved');
    } catch (err) {
      console.error('Failed to save lyric timings:', err);
      const reason = err instanceof Error && err.message ? `: ${err.message}` : '';
      toast.error(`Failed to save lyric timings${reason}`);
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  useSaveShortcut(() => void handleSave().catch(() => undefined));

  /** Puts a line re-timed by the aligner in place (an undoable edit, not a hand edit). */
  const applyRealignedLine = (lineId: number, line: LyricLine) => {
    if (!editableLines.some((l) => l.id === lineId)) return;
    pushSnapshot(editableLines);
    setRawLines(editableLines.map((l) => (l.id === lineId ? { ...line, id: lineId } : l)));
  };

  /** Adopts lines timed by the server (e.g. a finished background re-alignment) as saved. */
  const adoptServerLines = (serverLines: LyricLine[]) => {
    setRawLines(serverLines);
    setInitialLines(serverLines);
    clearHistory();
  };

  const handleConfirmDiscard = () => {
    setRawLines(initialLines);
    setEditingLineId(null);
    setEditingText('');
    setLineToDelete(null);
    setShowDiscardModal(false);
    clearHistory();
    if (projectId) clearLyricDraft(projectId);
    toast.info('Lyric edits discarded');
  };

  const handleStartEditing = (line: LyricLine) => {
    setEditingLineId(line.id);
    setEditingText(line.text);
  };

  const handleCommitEditing = (lineId: number, newText: string) => {
    const trimmed = newText.trim();
    const target = editableLines.find((l) => l.id === lineId);
    if (!target) {
      setEditingLineId(null);
      return;
    }
    if (trimmed && trimmed !== target.text) {
      pushSnapshot(editableLines);
      const newTokens = trimmed.split(/\s+/).filter(Boolean);
      const existingWords = target.words || [];
      // Words the editor only spread evenly are spread again for the new text, so the line
      // still reads as having no word timing set by hand (see utils/manualEdits)
      const canPreserveTimings =
        existingWords.length > 0 &&
        existingWords.length === newTokens.length &&
        !wordsSpreadEvenly(target);

      const words = canPreserveTimings
        ? existingWords.map((w, idx) => ({
            ...w,
            word: newTokens[idx],
          }))
        : recalculateWordTimings(trimmed, target.start_time, target.end_time);

      setEditableLines(
        editableLines.map((l) =>
          l.id === lineId
            ? {
                ...l,
                text: trimmed,
                words,
              }
            : l
        )
      );
    }
    setEditingLineId(null);
  };

  const insertLineHelper = (insertIdx: number, afterIdx: number) => {
    pushSnapshot(editableLines);
    const live = getCurrentTime?.();
    const { start_time, end_time } = calculateLineInsertTimes(
      editableLines,
      afterIdx,
      typeof live === 'number' && Number.isFinite(live) ? live : (currentTime ?? 0),
      duration
    );
    const text = 'New lyric line';
    const newLine: LyricLine = {
      id: 0,
      text,
      start_time,
      end_time,
      words: recalculateWordTimings(text, start_time, end_time),
    };
    const newLines = [...editableLines];
    newLines.splice(insertIdx, 0, newLine);
    const reindexed = newLines.map((l, idx) => ({ ...l, id: idx + 1 }));
    setEditableLines(reindexed);
    setSelectedLineId(insertIdx + 1);
    handleStartEditing(reindexed[insertIdx]);
  };

  const handleConfirmDeleteLine = (lineId: number) => {
    pushSnapshot(editableLines);
    setEditableLines(
      editableLines.filter((l) => l.id !== lineId).map((l, idx) => ({ ...l, id: idx + 1 }))
    );
    if (selectedLineId === lineId) setSelectedLineId(null);
    if (editingLineId === lineId) setEditingLineId(null);
    setLineToDelete(null);
    toast.info('Lyric line deleted');
  };

  const handleSplitLineAfterWord = (lineId: number, wordIndex: number) => {
    const split = splitLineAfterWord(editableLines, lineId, wordIndex);
    if (!split) return;
    pushSnapshot(editableLines);
    setEditableLines(split);
    toast.info('Line split in two');
  };

  const handleMergeWithNext = (lineId: number) => {
    const merged = mergeLineWithNext(editableLines, lineId);
    if (!merged) {
      toast.info('There is no next line to merge with');
      return;
    }
    pushSnapshot(editableLines);
    setEditableLines(merged);
    if (selectedLineId !== null && selectedLineId > lineId) setSelectedLineId(lineId);
    toast.info('Lines merged');
  };

  const handleCycleLineSinger = useCallback(
    (lineId: number) => {
      pushSnapshot(editableLines);
      setEditableLines((prev) =>
        prev.map((line) => {
          if (line.id !== lineId) return line;
          const current: SingerRole = line.singer ?? 'singer1';
          const next: SingerRole =
            current === 'singer1' ? 'singer2' : current === 'singer2' ? 'both' : 'singer1';
          return { ...line, singer: next };
        })
      );
    },
    [editableLines, pushSnapshot, setEditableLines]
  );

  const handleSetLineSinger = useCallback(
    (lineId: number, singer: SingerRole) => {
      pushSnapshot(editableLines);
      setEditableLines((prev) =>
        prev.map((line) => (line.id === lineId ? { ...line, singer } : line))
      );
    },
    [editableLines, pushSnapshot, setEditableLines]
  );

  /** Marks a flagged line as looking right, or takes the mark off: an edit like any other,
   * kept by Save and taken back by Undo (see utils/timelineReview). */
  const handleSetLineReviewed = useCallback(
    (lineId: number, reviewed: boolean) => {
      pushSnapshot(editableLines);
      setEditableLines((prev) =>
        prev.map((line, idx) => {
          if (line.id !== lineId) return line;
          return reviewed ? markLineReviewed(line, prev[idx + 1]) : unmarkLineReviewed(line);
        })
      );
    },
    [editableLines, pushSnapshot, setEditableLines]
  );

  const handleBulkAssignSinger = useCallback(
    (options: BulkAssignOptions) => {
      pushSnapshot(editableLines);
      const total = editableLines.length;
      if (total === 0) return;

      let updated: LyricLine[] = [];

      if (options.mode === 'range') {
        const start = Math.max(0, Math.min(total - 1, options.startLineIndex ?? 0));
        const end = Math.max(start, Math.min(total - 1, options.endLineIndex ?? total - 1));
        const targetSinger = options.singer ?? 'singer1';

        updated = editableLines.map((line, idx) => {
          if (idx >= start && idx <= end) {
            return { ...line, singer: targetSinger };
          }
          return line;
        });
      } else if (options.mode === 'alternating') {
        const pattern = options.pattern ?? '1x1';
        const s1 = options.startSinger ?? 'singer1';
        const s2: SingerRole = s1 === 'singer1' ? 'singer2' : 'singer1';

        updated = editableLines.map((line, idx) => {
          let assigned: SingerRole;
          if (pattern === '1x1') {
            assigned = idx % 2 === 0 ? s1 : s2;
          } else {
            const block = Math.floor(idx / 2);
            assigned = block % 2 === 0 ? s1 : s2;
          }
          return { ...line, singer: assigned };
        });
      } else if (options.mode === 'auto') {
        const threshold = options.pauseThreshold ?? 2.5;
        let currentSinger: SingerRole = options.startSinger ?? 'singer1';
        const otherSinger: SingerRole = currentSinger === 'singer1' ? 'singer2' : 'singer1';

        updated = editableLines.map((line, idx) => {
          if (idx === 0) {
            return { ...line, singer: currentSinger };
          }
          const prev = editableLines[idx - 1];
          const gap = line.start_time - prev.end_time;
          if (gap < -0.1) {
            return { ...line, singer: 'both' };
          }
          if (gap >= threshold) {
            currentSinger = currentSinger === 'singer1' ? otherSinger : 'singer1';
          }
          return { ...line, singer: currentSinger };
        });
      } else if (options.mode === 'voice') {
        const parts = options.parts ?? {};
        updated = editableLines.map((line) =>
          parts[line.id] ? { ...line, singer: parts[line.id] } : line
        );
      }

      setEditableLines(updated);
      const oneSinger = updated.every((line) => (line.singer ?? 'singer1') === 'singer1');
      toast.success(oneSinger ? 'Every line is Singer 1 again' : 'Duet parts assigned');
    },
    [editableLines, pushSnapshot, setEditableLines, toast]
  );

  return {
    editableLines,
    selectedLineId,
    setSelectedLineId,
    isSaving,
    showDiscardModal,
    setShowDiscardModal,
    editingLineId,
    editingText,
    setEditingText,
    lineToDelete,
    setLineToDelete,
    editInputRef,
    hasUnsavedChanges,
    canUndo,
    canRedo,
    handleUndo,
    handleRedo,
    nudgeLine,
    said,
    nudgeWordBoundary,
    nudgeWord,
    updateWordTiming,
    handleApplyBatchOffset,
    handleReplaceLyrics,
    handleAddChorus,
    applyRealignedLine,
    adoptServerLines,
    handleCycleLineSinger,
    handleSetLineSinger,
    handleSetLineReviewed,
    handleBulkAssignSinger,
    handleSplitLineAfterWord,
    handleMergeWithNext,
    isTapToSyncActive,
    setIsTapToSyncActive,
    tapSyncMode,
    setTapSyncMode,
    tapTargetIndex,
    setTapTargetIndex,
    tapTargetWordIndex,
    setTapTargetWordIndex,
    handleTriggerTap,
    handleSave,
    handleConfirmDiscard,
    handleStartEditing,
    handleCancelEditing: () => {
      setEditingLineId(null);
      setEditingText('');
    },
    handleCommitEditing,
    handleInsertLineAbove: (idx: number) => insertLineHelper(idx, idx - 1),
    handleInsertLineBelow: (idx: number) => insertLineHelper(idx + 1, idx),
    handleInsertLineAtEnd: () => insertLineHelper(editableLines.length, editableLines.length - 1),
    handleConfirmDeleteLine,
  };
}
