/**
 * Timeline Line Card Component
 *
 * One lyric line in the timeline: duet part chip, confidence dot, time range and text (click
 * to seek, double-click to edit), line nudges, insert/delete, a More menu (with "Re-align
 * this line") and the expandable word timing editor. Secondary controls fade on hover-capable screens until the row is
 * hovered, focused, active or expanded; touch screens always show them at full strength.
 */

import React, { useRef } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  FastForward,
  Loader2,
  Merge,
  MoreHorizontal,
  Pencil,
  Plus,
  Rewind,
  Trash2,
  X,
  Timer,
} from 'lucide-react';
import { LyricLine, SingerRole, WordTiming } from '../../types';
import { formatLineTime } from '../../utils/lyrics';
import { wordsToCheck as wordsToCheckOf, type LineIssue } from '../../utils/timelineReview';
import { confidenceLevel, confidenceText, type ConfidenceLevel } from '../../utils/lineRealign';
import { cn } from '../../utils/cn';
import { isImeKeyEvent } from '../../utils/imeComposition';
import { ExpandedWordEditor, type ActiveWordLocation } from './ExpandedWordEditor';
import { Tooltip } from '../Tooltip';
import { Menu } from '../ui/Menu';
import { focusRing } from '../ui/variants';
import { focusQuietly } from '../../utils/focusIntent';
import { SINGER_CONFIG, normalizeSingerRole, singerChipName } from '../stage/singers';

export type { ActiveWordLocation };

export interface TimelineLineCardProps {
  line: LyricLine;
  idx: number;
  /**
   * The timeline's list is one stop for Tab (`useTimelineRoving`): the name of the control in
   * this row that Tab stops on ("line", or "2.seek" for a control of its third word), or null
   * when the stop is in another row. Left out, every control is a stop of its own.
   */
  tabStop?: string | null;
  isCurrentlyActive: boolean;
  isExpanded: boolean;
  editingLineId: number | null;
  editingText: string;
  activeWordLoc: ActiveWordLocation | null;
  editInputRef: React.RefObject<HTMLInputElement>;
  onLineClick: (line: LyricLine, isExpanded: boolean) => void;
  onWordClick: (w: WordTiming) => void;
  onStartEditing: (line: LyricLine) => void;
  onCommitEditing: (lineId: number, newText: string) => void;
  onCancelEditing: () => void;
  onSetEditingText: (text: string) => void;
  onNudgeLine: (lineId: number, offset: number) => void;
  onInsertLineAbove: (index: number) => void;
  onInsertLineBelow: (index: number) => void;
  onDeleteLine: (line: LyricLine) => void;
  onToggleExpand: (lineId: number) => void;
  onNudgeWord: (lineId: number, wordIndex: number, delta: number) => void;
  onNudgeWordBoundary: (
    lineId: number,
    wordIndex: number,
    field: 'start_time' | 'end_time',
    delta: number
  ) => void;
  onUpdateWordTiming: (
    lineId: number,
    wordIndex: number,
    field: 'start_time' | 'end_time',
    value: number
  ) => void;
  onCycleSinger?: (lineId: number) => void;
  /** Assigns a duet part directly (row More menu). */
  onSetSinger?: (lineId: number, singer: SingerRole) => void;
  currentTime?: number;
  /** Live playback clock for snapping word boundaries to the playhead. */
  getCurrentTime?: () => number;
  /** Timing problems found by the review checks (none for a line marked as looking right). */
  issues?: LineIssue[];
  /** Written as heard and not marked as looking right: "Heard, check the words". Worked out
   * from the line when left out. */
  wordsToCheck?: boolean;
  /** Flagged once, and marked as looking right since. */
  reviewed?: boolean;
  /** Marks a flagged line as looking right, or takes the mark off. */
  onSetReviewed?: (lineId: number, reviewed: boolean) => void;
  /** Show the word chips row (the editor shows it for the active and selected lines). */
  showWords?: boolean;
  /** Re-time this line against the vocals (row More menu). */
  onRealignLine?: (lineId: number) => void;
  isRealigning?: boolean;
  /** Split the line after a word (expanded word editor) and join it with the next line. */
  onSplitAfterWord?: (lineId: number, wordIndex: number) => void;
  onMergeWithNext?: (lineId: number) => void;
}

// A line that is fine shows no mark. The other two levels get a shape as well as a colour,
// so the level reads without colour vision: a filled diamond, a hollow square
const CONFIDENCE_DOT: Record<ConfidenceLevel, string> = {
  high: 'hidden',
  medium: 'h-1.5 w-1.5 rotate-45 bg-theme-warning',
  low: 'h-2 w-2 border-2 border-theme-danger',
};

const NEXT_SINGER: Record<SingerRole, SingerRole> = {
  singer1: 'singer2',
  singer2: 'both',
  both: 'singer1',
};

/** Text inside the playing line's yellow block is black. */
const onLit = 'group-data-[active-line=true]/line:text-theme-accent-text';

// Line controls keep a 44px touch target and tighten on desktop. Class strings are kept
// literal (not merged) so both the touch and compact sizes stay on the element.
const rowControl = cn(
  'flex min-h-[44px] min-w-[44px] items-center justify-center text-theme-text-muted transition-colors hover:text-theme-text mouse:min-h-[30px] mouse:min-w-[30px]',
  focusRing
);
const nudgeControl = cn(rowControl, 'px-2 text-xs font-semibold tabular-nums mouse:px-1.5');

export const TimelineLineCard = React.memo(function TimelineLineCard({
  line,
  idx,
  tabStop,
  isCurrentlyActive,
  isExpanded,
  editingLineId,
  editingText,
  activeWordLoc,
  currentTime,
  getCurrentTime,
  editInputRef,
  onLineClick,
  onWordClick,
  onStartEditing,
  onCommitEditing,
  onCancelEditing,
  onSetEditingText,
  onNudgeLine,
  onInsertLineAbove,
  onInsertLineBelow,
  onDeleteLine,
  onToggleExpand,
  onNudgeWord,
  onNudgeWordBoundary,
  onUpdateWordTiming,
  onCycleSinger,
  onSetSinger,
  issues,
  wordsToCheck,
  reviewed = false,
  onSetReviewed,
  showWords = true,
  onRealignLine,
  onSplitAfterWord,
  onMergeWithNext,
  isRealigning = false,
}: TimelineLineCardProps) {
  const singerRole = normalizeSingerRole(line.singer);
  const singer = SINGER_CONFIG[singerRole];
  const nextSinger = SINGER_CONFIG[NEXT_SINGER[singerRole]];
  const SingerIcon = singer.Icon;
  const timeRange = `${formatLineTime(line.start_time)}s - ${formatLineTime(line.end_time)}s`;
  const isEditing = editingLineId === line.id;
  const emphasized = isCurrentlyActive || isExpanded;
  // Idle rows recede their icon-only tools where hover exists; hover or focus inside the row
  // restores them. 70% keeps icons above 3:1; text never fades (at 60% it fell below 4.5:1).
  const calm = emphasized
    ? ''
    : 'transition-opacity [@media(hover:hover)]:opacity-70 group-hover/line:opacity-100 group-focus-within/line:opacity-100';
  const issueMessages = issues && issues.length > 0 ? issues.map((i) => i.message) : null;
  const heardToCheck = wordsToCheck ?? (wordsToCheckOf(line) && !reviewed);
  // A flagged line can be marked as looking right; an opened line says it was, with a way back
  const canMarkReviewed = Boolean(onSetReviewed) && (Boolean(issueMessages) || heardToCheck);
  const showReviewedNote = Boolean(onSetReviewed) && reviewed && isExpanded;
  const confidence = confidenceLevel(line.confidence);
  const confidenceDescription = confidenceText(line);
  const confidenceDescriptionId = `line-confidence-desc-${line.id}`;
  const reviewNoteId = `line-review-note-${line.id}`;
  // What the row's marks mean, in words under it: a flagged line always says why, and an
  // opened line says what its confidence mark stands for. A tooltip alone is out of reach
  // of a finger and of the keyboard.
  const marked = confidence === 'medium' || confidence === 'low';
  const confidenceNote =
    isExpanded && marked && !issues?.some((i) => i.kind === 'low_confidence')
      ? confidenceDescription
      : null;

  /** Names a control for the arrow keys, and says whether Tab stops on it. */
  const rowItem = (item: string) => ({
    'data-row-item': item,
    tabIndex: tabStop === undefined ? undefined : tabStop === item ? 0 : -1,
  });

  // When the inline editor closes from the keyboard (Enter, Escape) or its buttons, focus
  // returns to this row's Edit button instead of the top of the page. Deferred so the key
  // press that closed the editor cannot reach the button and reopen it; skipped if focus
  // has already moved somewhere else.
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const refocusEditButton = () => {
    window.setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body) return;
      focusQuietly(editButtonRef.current);
    }, 0);
  };

  return (
    <div
      data-testid={`timeline-line-${line.id}`}
      data-roving-row={line.id}
      data-active-line={isCurrentlyActive ? 'true' : undefined}
      data-singer={singerRole}
      data-needs-review={issueMessages ? 'true' : undefined}
      data-realigning={isRealigning ? 'true' : undefined}
      className={cn(
        // A row on a hairline. The line being sung is lit: its number, part, time and words
        // sit in a yellow block (the controls beside it stay on the page)
        'group/line relative border-b border-theme-border-subtle py-1 transition-colors',
        isExpanded && !isCurrentlyActive && 'bg-theme-surface-subtle',
        !isExpanded && !isCurrentlyActive && 'hover:bg-theme-surface-subtle'
      )}
    >
      <div className="flex flex-col gap-1.5 @[720px]:flex-row @[720px]:items-center @[720px]:gap-2">
        {isEditing ? (
          <div
            className="flex min-h-[44px] w-full items-center gap-1.5 overflow-hidden @[720px]:flex-1"
            // The edit is kept when the focus leaves the field and its two buttons, not when
            // it moves between them: Tab from the field lands on Commit, which must still
            // be there
            onBlur={(e) => {
              if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))
                return;
              onCommitEditing(line.id, editingText);
            }}
          >
            <span className="shrink-0 text-xs tabular-nums text-theme-text-muted">{timeRange}</span>
            <input
              ref={editInputRef}
              type="text"
              value={editingText}
              onChange={(e) => onSetEditingText(e.target.value)}
              onKeyDown={(e) => {
                if (isImeKeyEvent(e)) return;
                if (e.key === 'Enter') {
                  onCommitEditing(line.id, editingText);
                  refocusEditButton();
                } else if (e.key === 'Escape') {
                  onCancelEditing();
                  refocusEditButton();
                }
              }}
              aria-label={`Edit text for line ${line.id}`}
              data-testid={`line-text-input-${line.id}`}
              className="min-h-[44px] min-w-0 flex-1 border border-theme-accent bg-theme-bg px-2.5 py-1.5 text-base font-semibold text-theme-text focus:outline-none focus:ring-2 focus:ring-theme-focus mouse:text-sm mouse:min-h-[36px]"
            />
            <button
              type="button"
              onClick={() => {
                onCommitEditing(line.id, editingText);
                refocusEditButton();
              }}
              aria-label={`Commit edit for line ${line.id}`}
              data-testid={`commit-edit-${line.id}`}
              className={cn(
                'flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-theme-success transition-colors mouse:min-h-[36px] mouse:min-w-[36px]',
                focusRing
              )}
              title="Commit edit (Enter)"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onCancelEditing();
                refocusEditButton();
              }}
              onClick={() => {
                onCancelEditing();
                refocusEditButton();
              }}
              aria-label={`Cancel edit for line ${line.id}`}
              data-testid={`cancel-edit-${line.id}`}
              className={cn(
                'flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-theme-text-muted transition-colors hover:bg-theme-surface-raised hover:text-theme-text mouse:min-h-[36px] mouse:min-w-[36px]',
                focusRing
              )}
              title="Cancel edit (Escape)"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div
            className={cn(
              'flex w-full min-w-0 items-center gap-1.5 @[720px]:flex-1',
              isCurrentlyActive && 'bg-theme-accent text-theme-accent-text'
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'ks-display hidden w-9 shrink-0 pl-1 text-[22px] tabular-nums text-theme-text-muted @[480px]:block',
                onLit
              )}
            >
              {String(idx + 1).padStart(2, '0')}
            </span>
            <Tooltip
              content={`Current part: ${singer.label}. Click to cycle role`}
              position="top"
              portal
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCycleSinger?.(line.id);
                }}
                aria-label={singerChipName(singer, nextSinger)}
                data-testid={`toggle-singer-${line.id}`}
                data-singer={singerRole}
                {...rowItem('singer')}
                className={cn(
                  // One width for S1, S2 and Both, so the times and words line up down the list
                  'inline-flex min-h-[44px] min-w-[44px] w-[3.75rem] shrink-0 items-center justify-start gap-1 px-1 text-xs font-bold text-theme-text-muted transition-colors hover:text-theme-text mouse:min-h-[30px] mouse:min-w-[44px]',
                  onLit,
                  focusRing
                )}
              >
                <SingerIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{singer.short}</span>
              </button>
            </Tooltip>
            <button
              type="button"
              onClick={() => onLineClick(line, isExpanded)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onStartEditing(line);
              }}
              // What the row shows, in the order it shows it, then what pressing it does
              aria-label={`${timeRange} ${line.text}: jump to this line`}
              // The line being sung is lit in yellow; this says so without the colour
              aria-current={isCurrentlyActive ? 'true' : undefined}
              {...rowItem('line')}
              aria-describedby={
                [
                  confidence && confidenceDescription ? confidenceDescriptionId : null,
                  issueMessages ? reviewNoteId : null,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              className={cn(
                // Narrow cards stack the time above the lyric so the text keeps the full width
                'flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col justify-center gap-0 overflow-hidden border-0 bg-transparent px-1 py-0.5 text-left @[480px]:flex-row @[480px]:items-center @[480px]:justify-start @[480px]:gap-2.5 mouse:min-h-[30px]',
                focusRing
              )}
            >
              <span
                className={cn(
                  // The time comes first so the column lines up; a mark for a doubtful line follows
                  'inline-flex w-[6.75rem] shrink-0 items-center gap-1.5 whitespace-nowrap text-xs tabular-nums text-theme-text-muted',
                  onLit
                )}
              >
                {timeRange}
                {confidence && (
                  <span
                    aria-hidden="true"
                    title={confidenceDescription ?? undefined}
                    data-testid={`line-confidence-${line.id}`}
                    data-level={confidence}
                    data-dot={confidence}
                    className={cn('shrink-0', CONFIDENCE_DOT[confidence])}
                  />
                )}
              </span>{' '}
              <span
                className={cn(
                  'min-w-0 flex-1 truncate font-theme-body text-base',
                  isCurrentlyActive ? 'font-bold text-theme-accent-text' : 'text-theme-text'
                )}
              >
                {line.text}
              </span>
            </button>
            {/* The button's description, kept outside it: inside, its words would count as
                words the button shows without being in its name */}
            {confidence && confidenceDescription && (
              <span id={confidenceDescriptionId} className="sr-only">
                {confidenceDescription}
              </span>
            )}
            {line.added === 'repeat' && (
              <span
                data-testid={`line-added-repeat-${line.id}`}
                title="Added because this repeat is sung but the lyrics left it out"
                className={cn('shrink-0 text-xs text-theme-text-muted', onLit)}
              >
                Added repeat
              </span>
            )}
            {/* Until somebody changes the line, or marks it as looking right */}
            {heardToCheck && (
              <span
                data-testid={`line-added-heard-${line.id}`}
                title="Added because these words are sung but the lyrics left them out. They were written as heard, so check them."
                className={cn('shrink-0 text-xs text-theme-text-muted', onLit)}
              >
                Heard, check the words
              </span>
            )}
            {issueMessages && (
              // The mark; the words are under the row
              <span
                aria-hidden="true"
                data-testid={`line-review-mark-${line.id}`}
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center text-theme-warning',
                  onLit
                )}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
              </span>
            )}
            <Tooltip content="Edit lyric text inline" position="top" portal>
              <button
                ref={editButtonRef}
                type="button"
                onClick={() => onStartEditing(line)}
                aria-label={`Edit text for line ${line.id}`}
                data-testid={`edit-line-text-${line.id}`}
                {...rowItem('edit')}
                className={cn(rowControl, 'shrink-0', calm, onLit)}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
        )}

        <div
          data-guide="line-tools"
          className="flex shrink-0 flex-wrap items-center justify-between gap-1 @[720px]:flex-nowrap @[720px]:justify-end"
        >
          <div className="flex items-center gap-px">
            <Tooltip content="Nudge line 0.2s earlier" position="top" portal>
              <button
                type="button"
                onClick={() => onNudgeLine(line.id, -0.2)}
                aria-label={`Nudge line ${line.id} 0.2s earlier`}
                {...rowItem('nudge-0')}
                className={nudgeControl}
              >
                <Rewind className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip content="Fine-nudge line 0.05s earlier" position="top" portal>
              <button
                type="button"
                onClick={() => onNudgeLine(line.id, -0.05)}
                aria-label={`Nudge line ${line.id} 0.05s earlier`}
                {...rowItem('nudge-1')}
                className={nudgeControl}
              >
                -0.05s
              </button>
            </Tooltip>
            <Tooltip content="Fine-nudge line 0.05s later" position="top" portal>
              <button
                type="button"
                onClick={() => onNudgeLine(line.id, 0.05)}
                aria-label={`Nudge line ${line.id} 0.05s later`}
                {...rowItem('nudge-2')}
                className={nudgeControl}
              >
                +0.05s
              </button>
            </Tooltip>
            <Tooltip content="Nudge line 0.2s later" position="top" portal>
              <button
                type="button"
                onClick={() => onNudgeLine(line.id, 0.2)}
                aria-label={`Nudge line ${line.id} 0.2s later`}
                {...rowItem('nudge-3')}
                className={nudgeControl}
              >
                <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>

          <div className="flex items-center gap-px">
            {/* Narrow cards reach insert/delete through the More menu instead */}
            <div className={cn('hidden items-center gap-px @[480px]:flex', calm)}>
              <Tooltip content="Insert lyric line above" position="top" portal>
                <button
                  type="button"
                  onClick={() => onInsertLineAbove(idx)}
                  aria-label={`Insert line above line ${line.id}`}
                  data-testid={`insert-line-above-${line.id}`}
                  {...rowItem('insert-above')}
                  className={rowControl}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span aria-hidden="true" className="-ml-0.5 text-xs">
                    ↑
                  </span>
                </button>
              </Tooltip>
              <Tooltip content="Insert lyric line below" position="top" portal>
                <button
                  type="button"
                  onClick={() => onInsertLineBelow(idx)}
                  aria-label={`Insert line below line ${line.id}`}
                  data-testid={`insert-line-below-${line.id}`}
                  {...rowItem('insert-below')}
                  className={rowControl}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span aria-hidden="true" className="-ml-0.5 tabular-nums text-xs">
                    ↓
                  </span>
                </button>
              </Tooltip>
              <Tooltip content="Delete lyric line from timeline" position="top" portal>
                <button
                  type="button"
                  onClick={() => onDeleteLine(line)}
                  aria-label={`Delete line ${line.id}`}
                  data-testid={`delete-line-${line.id}`}
                  {...rowItem('delete')}
                  className={cn(rowControl, 'hover:text-theme-danger')}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>

            <Menu
              label={`Line ${line.id} actions`}
              portal
              side="auto"
              trigger={(triggerProps) => (
                <button
                  {...triggerProps}
                  type="button"
                  aria-label={`More actions for line ${line.id}`}
                  data-testid={`line-more-${line.id}`}
                  data-guide="line-more"
                  {...rowItem('more')}
                  className={cn(rowControl, calm)}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              items={[
                {
                  id: 'insert-above',
                  group: 'Line',
                  label: 'Insert line above',
                  icon: <Plus className="h-4 w-4" />,
                  onSelect: () => onInsertLineAbove(idx),
                },
                {
                  id: 'insert-below',
                  group: 'Line',
                  label: 'Insert line below',
                  icon: <Plus className="h-4 w-4" />,
                  onSelect: () => onInsertLineBelow(idx),
                },
                ...(onMergeWithNext
                  ? [
                      {
                        id: 'merge-next',
                        group: 'Line',
                        label: 'Merge with next line',
                        icon: <Merge className="h-4 w-4" />,
                        testId: `line-${line.id}-merge-next`,
                        onSelect: () => onMergeWithNext(line.id),
                      },
                    ]
                  : []),
                {
                  id: 'delete',
                  group: 'Line',
                  label: 'Delete line',
                  tone: 'danger',
                  icon: <Trash2 className="h-4 w-4" />,
                  onSelect: () => onDeleteLine(line),
                },
                ...(onRealignLine
                  ? [
                      {
                        id: 'realign',
                        group: 'Timing',
                        label: isRealigning ? 'Re-aligning…' : 'Re-align this line',
                        icon: isRealigning ? (
                          <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
                        ) : (
                          <Timer className="h-4 w-4" />
                        ),
                        disabled: isRealigning,
                        testId: `line-${line.id}-realign`,
                        onSelect: () => onRealignLine(line.id),
                      },
                    ]
                  : []),
                ...(onSetSinger
                  ? (Object.keys(SINGER_CONFIG) as SingerRole[]).map((role) => {
                      const RoleIcon = SINGER_CONFIG[role].Icon;
                      return {
                        id: role,
                        group: 'Assign singer',
                        label: SINGER_CONFIG[role].label,
                        icon: <RoleIcon className="h-4 w-4" />,
                        checked: role === singerRole,
                        testId: `line-${line.id}-assign-${role}`,
                        onSelect: () => {
                          if (role !== singerRole) onSetSinger(line.id, role);
                        },
                      };
                    })
                  : []),
              ]}
            />

            <button
              type="button"
              onClick={() => onToggleExpand(line.id)}
              aria-label={
                isExpanded
                  ? `Collapse word timings for line ${line.id}`
                  : `Expand word timings for line ${line.id}`
              }
              aria-expanded={isExpanded}
              data-guide="line-expand"
              {...rowItem('expand')}
              className={cn(rowControl, isExpanded && 'text-theme-text')}
              title="Expand word timings"
            >
              <ChevronRight
                className={cn('h-4 w-4 transition-transform', isExpanded && 'rotate-90')}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </div>

      {(issueMessages || confidenceNote || canMarkReviewed || showReviewedNote) && (
        <div className="pb-1 pl-1 text-xs @[480px]:pl-9">
          {issueMessages && (
            <p
              id={reviewNoteId}
              data-testid={`line-review-${line.id}`}
              className="text-theme-warning"
            >
              Needs review: {issueMessages.join('; ')}
            </p>
          )}
          {canMarkReviewed && (
            <button
              type="button"
              onClick={() => onSetReviewed?.(line.id, true)}
              aria-label={`Line ${line.id} looks right: stop flagging it`}
              title="Stop flagging this line. It is flagged again if its words or timing change."
              data-testid={`line-mark-reviewed-${line.id}`}
              {...rowItem('reviewed')}
              className={cn(
                'inline-flex min-h-[44px] items-center gap-1 font-semibold text-theme-text-muted transition-colors hover:text-theme-text mouse:min-h-[28px]',
                focusRing
              )}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Looks right
            </button>
          )}
          {showReviewedNote && (
            <p data-testid={`line-reviewed-${line.id}`} className="text-theme-text-muted">
              You marked this line as looking right.{' '}
              <button
                type="button"
                onClick={() => onSetReviewed?.(line.id, false)}
                data-testid={`line-unmark-reviewed-${line.id}`}
                {...rowItem('reviewed')}
                className={cn(
                  'inline-flex min-h-[44px] items-center font-semibold underline underline-offset-2 hover:text-theme-text mouse:min-h-[28px]',
                  focusRing
                )}
              >
                Flag it again
              </button>
            </p>
          )}
          {confidenceNote && (
            <p data-testid={`line-confidence-note-${line.id}`} className="text-theme-text-muted">
              {confidenceNote}
            </p>
          )}
        </div>
      )}

      {showWords && line.words && line.words.length > 0 && (
        <div
          data-testid={`timeline-words-line-${line.id}`}
          className="flex flex-wrap items-center gap-x-1 pl-0 @[480px]:pl-9"
        >
          {line.words.map((w, wIdx) => {
            const isWordActive =
              activeWordLoc?.lineId === line.id && activeWordLoc?.wordIndex === wIdx;

            return (
              <button
                key={wIdx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onWordClick(w);
                }}
                data-active-word={isWordActive ? 'true' : undefined}
                data-testid={
                  isWordActive ? 'active-timeline-word' : `timeline-word-${line.id}-${wIdx}`
                }
                aria-current={isWordActive ? 'true' : undefined}
                aria-label={`Jump to word ${w.word} in timeline at ${formatLineTime(w.start_time)}s`}
                {...rowItem(`word-${wIdx}`)}
                className={cn(
                  // The word being sung is lit; the others are plain words to click
                  'inline-flex min-h-[34px] cursor-pointer items-center px-1.5 font-theme-body text-sm transition-colors mouse:min-h-[28px]',
                  isWordActive
                    ? 'bg-theme-accent font-bold text-theme-accent-text'
                    : 'text-theme-text-muted hover:text-theme-text',
                  focusRing
                )}
                title={`Seek to "${w.word}" (${formatLineTime(w.start_time)}s)`}
              >
                {w.word}
              </button>
            );
          })}
        </div>
      )}

      {isExpanded && (
        <ExpandedWordEditor
          line={line}
          activeWordLoc={activeWordLoc}
          currentTime={currentTime}
          getCurrentTime={getCurrentTime}
          onWordClick={onWordClick}
          onNudgeWord={onNudgeWord}
          onNudgeWordBoundary={onNudgeWordBoundary}
          onUpdateWordTiming={onUpdateWordTiming}
          onSplitAfterWord={onSplitAfterWord}
          tabStop={tabStop}
        />
      )}
    </div>
  );
});
