/**
 * Timeline Filter Hook
 *
 * Derives the review state of the lyric timeline (which lines need attention and why,
 * which were written as heard, which were marked as looking right) and the list of rows to
 * show for the active filter.
 */

import { useMemo, useState } from 'react';
import { LyricLine } from '../types';
import { reviewLines, LineIssue } from '../utils/timelineReview';

export type TimelineFilter = 'all' | 'review';

export interface TimelineRow {
  line: LyricLine;
  /** Position of the line in the full (unfiltered) list. */
  index: number;
}

export interface UseTimelineFilterReturn {
  filter: TimelineFilter;
  setFilter: (filter: TimelineFilter) => void;
  issuesById: Map<number, LineIssue[]>;
  /** Lines written as heard and not marked as looking right. */
  heardIds: Set<number>;
  /** Flagged lines marked as looking right that still match the mark. */
  reviewedIds: Set<number>;
  reviewCount: number;
  rows: TimelineRow[];
}

export function useTimelineFilter(lines: LyricLine[]): UseTimelineFilterReturn {
  const [filter, setFilter] = useState<TimelineFilter>('all');
  const {
    issues: issuesById,
    heard: heardIds,
    reviewed: reviewedIds,
  } = useMemo(() => reviewLines(lines), [lines]);
  const rows = useMemo(() => {
    const all = lines.map((line, index) => ({ line, index }));
    return filter === 'review' ? all.filter((row) => issuesById.has(row.line.id)) : all;
  }, [lines, filter, issuesById]);

  return {
    filter,
    setFilter,
    issuesById,
    heardIds,
    reviewedIds,
    reviewCount: issuesById.size,
    rows,
  };
}
