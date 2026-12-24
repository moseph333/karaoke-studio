/**
 * Timeline Dialogs
 *
 * The timeline editor's tool dialogs, at most one open at a time: shift timing from a line
 * on (offset), replace or re-time the lyrics (replace), and assign duet parts (duet, or duet-voice for its By Voice tab).
 */

import React from 'react';
import type { LyricLine } from '../../types';
import type { BackgroundRealignRequest } from '../../hooks/useQualityJobs';
import type { useLyricEditorState } from '../../hooks/useLyricEditorState';
import { BatchOffsetModal } from './BatchOffsetModal';
import { LyricReplacementModal } from './LyricReplacementModal';
import { DuetAssignmentModal } from './DuetAssignmentModal';

/** `duet-voice` is the duet dialog opened on its By Voice tab. */
export type TimelineDialog = 'offset' | 'replace' | 'duet' | 'duet-voice' | null;

export interface TimelineDialogsProps {
  open: TimelineDialog;
  onClose: () => void;
  /** The editor's state and handlers (useLyricEditorState). */
  ed: ReturnType<typeof useLyricEditorState>;
  lines: LyricLine[];
  projectId: string;
  trackTitle: string;
  trackArtist: string;
  selectedLineIndex: number;
  onStartBackground?: (request: BackgroundRealignRequest) => Promise<unknown>;
  onAdoptSavedLines?: (lines: LyricLine[], lyricsRev?: number) => void;
}

export const TimelineDialogs: React.FC<TimelineDialogsProps> = ({
  open,
  onClose,
  ed,
  lines,
  projectId,
  trackTitle,
  trackArtist,
  selectedLineIndex,
  onStartBackground,
  onAdoptSavedLines,
}) => (
  <>
    <BatchOffsetModal
      isOpen={open === 'offset'}
      onClose={onClose}
      onApplyOffset={ed.handleApplyBatchOffset}
      selectedLineIndex={selectedLineIndex}
      totalLines={lines.length}
    />
    <LyricReplacementModal
      isOpen={open === 'replace'}
      onClose={onClose}
      projectId={projectId}
      trackTitle={trackTitle}
      trackArtist={trackArtist}
      onSuccess={(newLines, lyricsRev) => {
        ed.handleReplaceLyrics(newLines);
        onAdoptSavedLines?.(newLines, lyricsRev);
      }}
      currentLines={lines}
      onStartBackground={onStartBackground}
    />
    <DuetAssignmentModal
      isOpen={open === 'duet' || open === 'duet-voice'}
      opensOn={open === 'duet-voice' ? 'voice' : undefined}
      onClose={onClose}
      lines={lines}
      onApply={ed.handleBulkAssignSinger}
      selectedLineIndex={selectedLineIndex}
      projectId={projectId}
    />
  </>
);
