/** Lyric Timeline Editor: Line/word timing, editing, duet parts, undo/redo, tap sync */

import React, { useMemo, useState } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { LyricLine, WordTiming, StudioWorkspaceTab, SyncJob, SyncReport } from '../types';
import { LyricDisplay, LyricDisplayProps } from './LyricDisplay';
import {
  recalculateWordTimings,
  activeWordKeyAt,
  findLeadInLineIndex,
  wordLocationFromKey,
} from '../utils/lyrics';
import { countHandTimedLines } from '../utils/manualEdits';
import { usePlaybackClock, usePlaybackValue } from '../hooks/usePlaybackClock';
import {
  STAGE_SCROLL_MARGIN,
  useWorkspaceTabs,
  workspacePanelProps,
} from './studio/workspacePanels';
import { useTimelineAutoScroll } from '../hooks/useTimelineAutoScroll';
import { TIMELINE_KEYS_HINT_ID, useTimelineRoving } from '../hooks/useTimelineRoving';
import { useLyricEditorState } from '../hooks/useLyricEditorState';
import { useTimelineFilter } from '../hooks/useTimelineFilter';
import { useStableHandlers } from '../hooks/useStableHandlers';
import { useTimelineCommands } from '../hooks/useTimelineCommands';
import { useLineRealign } from '../hooks/useLineRealign';
import { useSyncJobResult } from '../hooks/useSyncJobResult';
import { useToast } from '../hooks/useToast';
import type { BackgroundRealignRequest } from '../hooks/useQualityJobs';
import { TimelineLineCard } from './timeline/TimelineLineCard';
import { TimelineToolbar } from './timeline/TimelineToolbar';
import { TimelineModals } from './timeline/TimelineModals';
import { TapToSyncBanner } from './timeline/TapToSyncBanner';
import { SyncJobBanner } from './timeline/SyncJobBanner';
import { UncoveredVocalsNotice } from './timeline/UncoveredVocalsNotice';
import { uncoveredVocals } from '../utils/uncoveredVocals';
import { TimelineDialogs, type TimelineDialog } from './timeline/TimelineDialogs';
import { TimelineEmptyState } from './timeline/TimelineEmptyState';
import { Button } from './ui/Button';
import { S_ADD_LINE_BTN, S_RESUME_PILL, S_SCROLL_AREA } from './timeline/timelineStyles';

export { recalculateWordTimings };

const panelCls = (a?: StudioWorkspaceTab, t?: StudioWorkspaceTab) =>
  !a || a === t ? 'block' : 'hidden md:block';

export interface LyricTimelineEditorProps extends LyricDisplayProps {
  duration: number;
  onSeek: (time: number) => void;
  onSaveLines: (updatedLines: LyricLine[]) => Promise<void | boolean> | void;
  onDirtyChange?: (isDirty: boolean) => void;
  projectId?: string;
  activeWorkspaceTab?: StudioWorkspaceTab;
  /** Live playback clock, more precise than `currentTime`, for taps and playhead snaps. */
  getCurrentTime?: () => number;
  /** Background lyric re-alignment: its state, and starting or cancelling one. */
  syncJob?: SyncJob | null;
  onStartBackgroundRealign?: (request: BackgroundRealignRequest) => Promise<unknown>;
  onCancelRealign?: () => void;
  /** The last alignment's report: its vocal regions show singing that has no line. */
  syncReport?: SyncReport | null;
  /** Practice: shown in place of the timeline, which stays mounted with its unsaved edits. */
  practicePanel?: React.ReactNode;
}

/** The stage's own props: passing the editor's too would defeat LyricDisplay's memo. */
function stagePropsOf({
  onSaveLines: _onSaveLines,
  onDirtyChange: _onDirtyChange,
  projectId: _projectId,
  activeWorkspaceTab: _activeWorkspaceTab,
  getCurrentTime: _getCurrentTime,
  syncJob: _syncJob,
  onStartBackgroundRealign: _onStartBackgroundRealign,
  onCancelRealign: _onCancelRealign,
  syncReport: _syncReport,
  practicePanel: _practicePanel,
  ...stage
}: LyricTimelineEditorProps): LyricDisplayProps {
  return stage;
}

export const LyricTimelineEditor: React.FC<LyricTimelineEditorProps> = (props) => {
  const {
    currentTime,
    isPlaying = false,
    onSeek,
    projectId,
    trackTitle = 'Track',
    trackArtist = 'Artist',
    activeWorkspaceTab,
    getCurrentTime,
    syncJob,
    onStartBackgroundRealign,
    onCancelRealign,
    practicePanel,
  } = props;
  const { toast } = useToast();
  const clock = usePlaybackClock();
  // One stable reader of the live position (taps, snaps, new lines)
  const { readTime } = useStableHandlers({
    readTime: (): number => getCurrentTime?.() ?? currentTime ?? clock?.now() ?? 0,
  });
  const [dialog, setDialog] = useState<TimelineDialog>(null);
  const ed = useLyricEditorState({ ...props, getCurrentTime: readTime });
  const review = useTimelineFilter(ed.editableLines);
  const effectiveProjectId =
    projectId || new URLSearchParams(window.location.search).get('project') || '';
  const realign = useLineRealign({
    projectId: effectiveProjectId,
    lines: ed.editableLines,
    onApply: ed.applyRealignedLine,
  });
  const syncResult = useSyncJobResult({
    syncJob,
    lines: props.lines,
    hasUnsavedChanges: ed.hasUnsavedChanges,
    onAdopt: ed.adoptServerLines,
  });
  const isRealignRunning = syncJob?.status === 'queued' || syncJob?.status === 'running';
  const realignAll = async () => {
    if (!onStartBackgroundRealign) return;
    if (ed.hasUnsavedChanges) {
      toast.warning('Save your lyric edits first, then re-align');
      return;
    }
    try {
      await onStartBackgroundRealign({ lines: ed.editableLines, keep_manual: true });
      const kept = countHandTimedLines(ed.editableLines);
      toast.info(
        kept > 0
          ? `Re-aligning in the background, keeping ${kept} hand-timed ${kept === 1 ? 'line' : 'lines'}`
          : 'Re-aligning every line in the background'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start the re-alignment');
    }
  };
  // The active line and word come from the playback clock (or the `currentTime` prop) as
  // primitives, so the editor re-renders at word boundaries rather than on every timeupdate
  const activeLineIndex = usePlaybackValue(
    (t) => findLeadInLineIndex(ed.editableLines, t),
    currentTime
  );
  const activeWordKey = usePlaybackValue((t) => activeWordKeyAt(ed.editableLines, t), currentTime);
  const currentLine = activeLineIndex >= 0 ? ed.editableLines[activeLineIndex] : null;
  const activeWordLoc = useMemo(
    () => wordLocationFromKey(ed.editableLines, activeWordKey),
    [ed.editableLines, activeWordKey]
  );
  const activeKey = activeWordLoc
    ? activeWordKey
    : activeLineIndex >= 0
      ? `line-${ed.editableLines[activeLineIndex].id}`
      : null;

  const {
    containerRef,
    isUserScrolling,
    resumeAutoScroll,
    handleScroll,
    handleUserScrollInteraction,
  } = useTimelineAutoScroll({
    currentTime,
    isPlaying,
    editableLines: ed.editableLines,
    activeLineIndex,
    activeKey,
    selectedLineId: ed.selectedLineId,
  });

  // Stable identities let memoized rows skip re-rendering on every playback tick.
  const rowHandlers = useStableHandlers({
    onLineClick: (line: LyricLine, isExpanded: boolean) => {
      resumeAutoScroll();
      onSeek(line.start_time);
      ed.setSelectedLineId(isExpanded ? null : line.id);
    },
    onWordClick: (w: WordTiming) => {
      resumeAutoScroll();
      onSeek(w.start_time);
    },
    onStartEditing: ed.handleStartEditing,
    onCommitEditing: ed.handleCommitEditing,
    onCancelEditing: ed.handleCancelEditing,
    onSetEditingText: ed.setEditingText,
    onNudgeLine: ed.nudgeLine,
    onInsertLineAbove: ed.handleInsertLineAbove,
    onInsertLineBelow: ed.handleInsertLineBelow,
    onDeleteLine: ed.setLineToDelete,
    onToggleExpand: (id: number) => ed.setSelectedLineId((cur) => (cur === id ? null : id)),
    onNudgeWord: ed.nudgeWord,
    onNudgeWordBoundary: ed.nudgeWordBoundary,
    onUpdateWordTiming: ed.updateWordTiming,
    onCycleSinger: ed.handleCycleLineSinger,
    onSetSinger: ed.handleSetLineSinger,
    onSetReviewed: ed.handleSetLineReviewed,
    onRealignLine: realign.realignLine,
    onSplitAfterWord: ed.handleSplitLineAfterWord,
    onMergeWithNext: ed.handleMergeWithNext,
    getCurrentTime: readTime,
  });

  // One stop for Tab in the list; the arrow keys move between its rows and their controls
  const roving = useTimelineRoving({
    containerRef,
    rows: review.rows,
    homeLineId: currentLine?.id,
    onUserScroll: handleUserScrollInteraction,
  });

  const toggleTapToSync = () => {
    ed.setIsTapToSyncActive(!ed.isTapToSyncActive);
    ed.setTapTargetIndex(0);
    ed.setTapTargetWordIndex(0);
  };
  useTimelineCommands({
    lines: ed.editableLines,
    hasUnsavedChanges: ed.hasUnsavedChanges,
    canUndo: ed.canUndo,
    canRedo: ed.canRedo,
    isTapToSyncActive: ed.isTapToSyncActive,
    reviewCount: review.reviewCount,
    filter: review.filter,
    onSave: ed.handleSave,
    onDiscard: () => ed.setShowDiscardModal(true),
    onUndo: ed.handleUndo,
    onRedo: ed.handleRedo,
    onOpenOffset: () => setDialog('offset'),
    onOpenDuet: (tab) => setDialog(tab ? 'duet-voice' : 'duet'),
    onAssignSingers: ed.handleBulkAssignSinger,
    onOpenReplace: () => setDialog('replace'),
    onToggleTapToSync: toggleTapToSync,
    onFilterChange: review.setFilter,
    onAddLine: ed.handleInsertLineAtEnd,
    onGoToLine: (line) => rowHandlers.onLineClick(line, false),
    onRealignSelected:
      effectiveProjectId && ed.selectedLineId !== null
        ? () => void realign.realignLine(ed.selectedLineId as number)
        : undefined,
    onRealignAll:
      onStartBackgroundRealign && ed.editableLines.length > 0 ? () => void realignAll() : undefined,
    isRealignRunning,
    onCancelRealign,
  });

  const selectedIndex = ed.editableLines.findIndex((l) => l.id === ed.selectedLineId);
  const activeLineIdx = selectedIndex >= 0 ? selectedIndex : 0;
  const isEmpty = ed.editableLines.length === 0;
  const asTabs = useWorkspaceTabs();
  return (
    <div className="flex flex-col gap-4 studio:h-full studio:min-h-0 studio:gap-3">
      <div
        id="workspace-panel-stage"
        {...workspacePanelProps('stage', asTabs)}
        data-testid="studio-panel-stage"
        className={`${panelCls(activeWorkspaceTab, 'stage')} ${STAGE_SCROLL_MARGIN} studio:shrink-0`}
      >
        <LyricDisplay {...stagePropsOf(props)} lines={ed.editableLines} />
      </div>
      {practicePanel}

      <div
        id="workspace-panel-timeline"
        {...workspacePanelProps('timeline', asTabs)}
        data-testid="studio-panel-timeline"
        data-guide="timeline"
        hidden={Boolean(practicePanel)}
        className={`${practicePanel ? 'hidden' : panelCls(activeWorkspaceTab, 'timeline')} studio:min-h-0 studio:flex-1`}
      >
        <div className="@container relative flex flex-col gap-2 border-t-2 border-theme-border pt-2.5 studio:h-full studio:min-h-0">
          <TimelineToolbar
            lineCount={ed.editableLines.length}
            hasUnsavedChanges={ed.hasUnsavedChanges}
            isSaving={ed.isSaving}
            canUndo={ed.canUndo}
            canRedo={ed.canRedo}
            onUndo={ed.handleUndo}
            onRedo={ed.handleRedo}
            onOpenOffset={() => setDialog('offset')}
            onOpenDuet={() => setDialog('duet')}
            onOpenReplace={() => setDialog('replace')}
            isTapToSyncActive={ed.isTapToSyncActive}
            onToggleTapToSync={toggleTapToSync}
            onDiscard={() => ed.setShowDiscardModal(true)}
            onSave={ed.handleSave}
            filter={review.filter}
            onFilterChange={review.setFilter}
            reviewCount={review.reviewCount}
          />
          <p className="text-xs text-theme-text-muted studio:hidden">
            Click any line to jump audio. Nudge words or lines to fine-tune sync with the beat.
          </p>

          <SyncJobBanner
            job={syncJob}
            onCancel={onCancelRealign}
            hasReadyResult={syncResult.hasReadyResult}
            onLoadResult={syncResult.loadResult}
            onKeepEdits={syncResult.keepEdits}
          />

          <UncoveredVocalsNotice
            spans={uncoveredVocals(props.syncReport?.vocal_regions, ed.editableLines)}
            onSeek={onSeek}
          />

          <TapToSyncBanner
            isActive={ed.isTapToSyncActive}
            syncMode={ed.tapSyncMode}
            onModeChange={ed.setTapSyncMode}
            targetLine={ed.editableLines[ed.tapTargetIndex] ?? null}
            targetIndex={ed.tapTargetIndex}
            targetWordIndex={ed.tapTargetWordIndex}
            totalLines={ed.editableLines.length}
            onTap={ed.handleTriggerTap}
            onExit={() => ed.setIsTapToSyncActive(false)}
          />

          <div
            ref={containerRef}
            data-testid="timeline-scroll-container"
            data-guide="timeline-list"
            onScroll={handleScroll}
            onWheel={handleUserScrollInteraction}
            onTouchMove={handleUserScrollInteraction}
            {...roving.listProps}
            className={S_SCROLL_AREA}
          >
            <p id={TIMELINE_KEYS_HINT_ID} className="sr-only">
              The arrow keys move between the lines and their controls.
            </p>
            <p aria-live="polite" className="sr-only">
              {ed.said}
            </p>
            {isEmpty ? (
              <TimelineEmptyState
                onFindLyrics={() => setDialog('replace')}
                onAddLine={ed.handleInsertLineAtEnd}
              />
            ) : review.rows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
                <CheckCircle2 className="h-6 w-6 text-theme-success" aria-hidden="true" />
                <p className="text-sm text-theme-text">No lines need review.</p>
                <Button variant="ghost" size="sm" onClick={() => review.setFilter('all')}>
                  Show all lines
                </Button>
              </div>
            ) : (
              <>
                {review.rows.map(({ line, index }) => {
                  const isActive = currentLine?.id === line.id;
                  const isExpanded = ed.selectedLineId === line.id;
                  const hasActiveWord = activeWordLoc?.lineId === line.id;
                  const isEditing = ed.editingLineId === line.id;
                  return (
                    <TimelineLineCard
                      key={line.id}
                      line={line}
                      idx={index}
                      tabStop={roving.stopFor(line.id)}
                      isCurrentlyActive={isActive}
                      isExpanded={isExpanded}
                      editingLineId={isEditing ? line.id : null}
                      editingText={isEditing ? ed.editingText : ''}
                      activeWordLoc={hasActiveWord ? activeWordLoc : null}
                      currentTime={isExpanded ? currentTime : undefined}
                      showWords={isActive || isExpanded || hasActiveWord}
                      issues={review.issuesById.get(line.id)}
                      wordsToCheck={review.heardIds.has(line.id)}
                      reviewed={review.reviewedIds.has(line.id)}
                      editInputRef={ed.editInputRef}
                      {...rowHandlers}
                      onRealignLine={effectiveProjectId ? rowHandlers.onRealignLine : undefined}
                      isRealigning={realign.realigningLineId === line.id}
                    />
                  );
                })}
                {review.filter === 'all' && (
                  <div className="pt-1.5">
                    <button
                      type="button"
                      onClick={ed.handleInsertLineAtEnd}
                      data-testid="add-line-btn"
                      className={S_ADD_LINE_BTN}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" /> Add Lyric Line
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {isUserScrolling && (
            <button
              type="button"
              onClick={resumeAutoScroll}
              title="Auto-scroll is paused. Click to resume."
              className={S_RESUME_PILL}
            >
              Auto-scroll paused
              <span className="text-theme-text-muted">· Resume</span>
            </button>
          )}
        </div>
      </div>
      <TimelineModals
        showDiscardModal={ed.showDiscardModal}
        onCloseDiscard={() => ed.setShowDiscardModal(false)}
        onConfirmDiscard={ed.handleConfirmDiscard}
        lineToDelete={ed.lineToDelete}
        onCloseDelete={() => ed.setLineToDelete(null)}
        onConfirmDelete={ed.handleConfirmDeleteLine}
      />
      <TimelineDialogs
        open={dialog}
        onClose={() => setDialog(null)}
        ed={ed}
        lines={ed.editableLines}
        projectId={effectiveProjectId}
        trackTitle={trackTitle}
        trackArtist={trackArtist}
        selectedLineIndex={activeLineIdx}
        onStartBackground={onStartBackgroundRealign}
      />
    </div>
  );
};
