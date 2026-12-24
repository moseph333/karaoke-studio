/** The timeline's scrolling list of lyric lines, or the empty and all-clear states. */

import React from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import type { TimelineRow } from '../../hooks/useTimelineFilter';
import { TIMELINE_KEYS_HINT_ID } from '../../hooks/useTimelineRoving';
import { TimelineLineCard } from './TimelineLineCard';
import { TimelineEmptyState } from './TimelineEmptyState';
import { Button } from '../ui/Button';
import { S_ADD_LINE_BTN, S_SCROLL_AREA } from './timelineStyles';

export const TimelineLineList: React.FC<{
  containerRef: React.RefObject<HTMLDivElement>;
  listProps: React.HTMLAttributes<HTMLDivElement>;
  onScroll: React.UIEventHandler<HTMLDivElement>;
  onUserScroll: React.UIEventHandler<HTMLDivElement>;
  said: string;
  isEmpty: boolean;
  rows: TimelineRow[];
  filter: 'all' | 'review';
  currentLineId?: number;
  selectedLineId: number | null;
  editingLineId: number | null;
  editingText: string;
  activeWordLoc: { lineId: number; wordIndex: number } | null;
  currentTime?: number;
  issuesById: Map<number, unknown>;
  heardIds: Set<number>;
  reviewedIds: Set<number>;
  editInputRef: React.RefObject<HTMLInputElement>;
  rowHandlers: Record<string, unknown>;
  canRealign: boolean;
  realigningLineId: number | null;
  stopFor: (id: number) => string | null;
  onFindLyrics: () => void;
  onAddLine: () => void;
  onShowAll: () => void;
}> = ({
  containerRef,
  listProps,
  onScroll,
  onUserScroll,
  said,
  isEmpty,
  rows,
  filter,
  currentLineId,
  selectedLineId,
  editingLineId,
  editingText,
  activeWordLoc,
  currentTime,
  issuesById,
  heardIds,
  reviewedIds,
  editInputRef,
  rowHandlers,
  canRealign,
  realigningLineId,
  stopFor,
  onFindLyrics,
  onAddLine,
  onShowAll,
}) => (
  <div
    ref={containerRef}
    data-testid="timeline-scroll-container"
    data-guide="timeline-list"
    onScroll={onScroll}
    onWheel={onUserScroll}
    onTouchMove={onUserScroll}
    {...listProps}
    className={S_SCROLL_AREA}
  >
    <p id={TIMELINE_KEYS_HINT_ID} className="sr-only">
      The arrow keys move between the lines and their controls.
    </p>
    <p aria-live="polite" className="sr-only">
      {said}
    </p>
    {isEmpty ? (
      <TimelineEmptyState onFindLyrics={onFindLyrics} onAddLine={onAddLine} />
    ) : rows.length === 0 ? (
      <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
        <CheckCircle2 className="h-6 w-6 text-theme-success" aria-hidden="true" />
        <p className="text-sm text-theme-text">No lines need review.</p>
        <Button variant="ghost" size="sm" onClick={onShowAll}>
          Show all lines
        </Button>
      </div>
    ) : (
      <>
        {rows.map(({ line, index }) => {
          const isActive = currentLineId === line.id;
          const isExpanded = selectedLineId === line.id;
          const hasActiveWord = activeWordLoc?.lineId === line.id;
          const isEditing = editingLineId === line.id;
          return (
            <TimelineLineCard
              key={line.id}
              {...(rowHandlers as unknown as React.ComponentProps<typeof TimelineLineCard>)}
              line={line}
              idx={index}
              tabStop={stopFor(line.id)}
              isCurrentlyActive={isActive}
              isExpanded={isExpanded}
              editingLineId={isEditing ? line.id : null}
              editingText={isEditing ? editingText : ''}
              activeWordLoc={hasActiveWord ? (activeWordLoc as never) : null}
              currentTime={isExpanded ? currentTime : undefined}
              showWords={isActive || isExpanded || hasActiveWord}
              issues={issuesById.get(line.id) as never}
              wordsToCheck={heardIds.has(line.id)}
              reviewed={reviewedIds.has(line.id)}
              editInputRef={editInputRef}
              onRealignLine={
                canRealign ? (rowHandlers.onRealignLine as (id: number) => void) : undefined
              }
              isRealigning={realigningLineId === line.id}
            />
          );
        })}
        {filter === 'all' && (
          <div className="pt-1.5">
            <button
              type="button"
              onClick={onAddLine}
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
);
