/**
 * Timeline commands for the command palette: lyric editing actions plus a lyric-line search
 * source (picking a line seeks to it and selects it in the timeline).
 */

import React from 'react';
import {
  AudioWaveform,
  Clock,
  Hand,
  ListChecks,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  TextQuote,
  Trash2,
  Undo2,
  Users,
  X,
  Timer,
} from 'lucide-react';
import { BulkAssignOptions, LyricLine } from '../types';
import {
  PaletteCommand,
  useRegisterCommandSource,
  useRegisterCommands,
} from '../components/commandPalette/context';
import { rankItems } from '../components/commandPalette/fuzzy';
import { formatTime } from '../utils/format';
import type { TimelineFilter } from './useTimelineFilter';

export interface UseTimelineCommandsOptions {
  lines: LyricLine[];
  hasUnsavedChanges: boolean;
  canUndo: boolean;
  canRedo: boolean;
  isTapToSyncActive: boolean;
  reviewCount: number;
  filter: TimelineFilter;
  onSave: () => void;
  onDiscard: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenOffset: () => void;
  /** Opens Duet parts, on its By Voice tab when asked for. */
  onOpenDuet: (tab?: 'voice') => void;
  /** Assigns singers to lines as one edit (the editor's bulk assignment). */
  onAssignSingers: (options: BulkAssignOptions) => void;
  onOpenReplace: () => void;
  onToggleTapToSync: () => void;
  onFilterChange: (filter: TimelineFilter) => void;
  onAddLine: () => void;
  /** Seek to and select a line (used by lyric search results). */
  onGoToLine: (line: LyricLine) => void;
  /** Re-time the selected line (offered while a line is selected). */
  onRealignSelected?: () => void;
  /** Re-time every line in the background with the best aligner on the server, except the
   * lines whose words were timed by hand, which keep their timing. */
  onRealignAll?: () => void;
  /** A background re-alignment is running; offers to cancel it instead. */
  isRealignRunning?: boolean;
  onCancelRealign?: () => void;
}

const GROUP = 'Lyrics';
const LINE_RESULTS = 8;

export function useTimelineCommands(opts: UseTimelineCommandsOptions): void {
  const commands: PaletteCommand[] = [];
  if (opts.hasUnsavedChanges) {
    commands.push(
      {
        id: 'lyrics-save',
        title: 'Save lyric changes',
        group: GROUP,
        icon: <Save />,
        keywords: ['timing', 'store'],
        run: opts.onSave,
      },
      {
        id: 'lyrics-discard',
        title: 'Discard lyric changes…',
        group: GROUP,
        icon: <Trash2 />,
        keywords: ['revert', 'reset'],
        run: opts.onDiscard,
      }
    );
  }
  if (opts.canUndo) {
    commands.push({
      id: 'lyrics-undo',
      title: 'Undo lyric edit',
      group: GROUP,
      icon: <Undo2 />,
      shortcut: ['Mod', 'Z'],
      run: opts.onUndo,
    });
  }
  if (opts.canRedo) {
    commands.push({
      id: 'lyrics-redo',
      title: 'Redo lyric edit',
      group: GROUP,
      icon: <Redo2 />,
      shortcut: ['Mod', 'Y'],
      run: opts.onRedo,
    });
  }
  if (opts.onRealignSelected) {
    commands.push({
      id: 'lyrics-realign-line',
      title: 'Re-align the selected line',
      group: GROUP,
      icon: <Timer />,
      keywords: ['sync', 'timing', 'fix', 'aligner'],
      run: opts.onRealignSelected,
    });
  }
  if (opts.isRealignRunning && opts.onCancelRealign) {
    commands.push({
      id: 'lyrics-realign-cancel',
      title: 'Cancel lyric re-alignment',
      group: GROUP,
      icon: <X />,
      keywords: ['stop', 'sync', 'timing'],
      run: opts.onCancelRealign,
    });
  } else if (opts.onRealignAll) {
    commands.push({
      id: 'lyrics-realign-all',
      title: 'Re-align all lines in the background',
      subtitle: 'Uses the best aligner on this server',
      group: GROUP,
      icon: <Timer />,
      keywords: ['sync', 'timing', 'neural', 'words', 'auto'],
      run: opts.onRealignAll,
    });
  }
  commands.push(
    {
      id: 'lyrics-tap-sync',
      title: opts.isTapToSyncActive ? 'Stop tap-to-sync' : 'Start tap-to-sync',
      group: GROUP,
      icon: <Hand />,
      shortcut: ['T'],
      keywords: ['stamp', 'timing', 'live'],
      run: opts.onToggleTapToSync,
    },
    {
      id: 'lyrics-offset',
      title: 'Shift timings (batch offset)…',
      group: GROUP,
      icon: <Clock />,
      keywords: ['delay', 'early', 'late', 'sync'],
      run: opts.onOpenOffset,
    },
    {
      id: 'lyrics-duet',
      title: 'Assign duet parts…',
      group: GROUP,
      icon: <Users />,
      keywords: ['singer', 'partner', 'both'],
      run: () => opts.onOpenDuet(),
    },
    {
      id: 'lyrics-duet-voice',
      title: 'Assign duet parts by voice…',
      group: GROUP,
      icon: <Users />,
      keywords: ['singer', 'partner', 'two voices', 'listen'],
      run: () => opts.onOpenDuet('voice'),
    },
    {
      id: 'lyrics-replace',
      title: 'Replace or re-align lyrics…',
      group: GROUP,
      icon: <RefreshCw />,
      keywords: ['lrc', 'paste', 'lrclib', 'import'],
      run: opts.onOpenReplace,
    },
    {
      id: 'lyrics-add-line',
      title: 'Add a lyric line at the end',
      group: GROUP,
      icon: <Plus />,
      run: opts.onAddLine,
    }
  );
  if (opts.filter === 'review') {
    commands.push({
      id: 'lyrics-review-all',
      title: 'Show all lyric lines',
      group: GROUP,
      icon: <ListChecks />,
      run: () => opts.onFilterChange('all'),
    });
  } else if (opts.reviewCount > 0) {
    commands.push({
      id: 'lyrics-review-show',
      title: `Show lines that need review (${opts.reviewCount})`,
      group: GROUP,
      icon: <ListChecks />,
      keywords: ['confidence', 'check', 'problems'],
      run: () => opts.onFilterChange('review'),
    });
  }
  // Offered while some line has another singer: every line goes back to Singer 1
  if (opts.lines.some((line) => (line.singer ?? 'singer1') !== 'singer1')) {
    commands.push({
      id: 'lyrics-one-singer',
      title: 'Make it one singer',
      subtitle: 'Every line goes back to Singer 1',
      group: GROUP,
      icon: <Users />,
      keywords: ['not a duet', 'solo', 'two colours', 'singer 2', 'parts'],
      run: () =>
        opts.onAssignSingers({
          mode: 'range',
          startLineIndex: 0,
          endLineIndex: opts.lines.length - 1,
          singer: 'singer1',
        }),
    });
  }
  useRegisterCommands('timeline', commands);

  useRegisterCommandSource({
    id: 'lyric-lines',
    group: 'Lyric lines',
    minQueryLength: 2,
    load: (query) =>
      rankItems(
        query,
        opts.lines.map((line, index) => ({
          id: `line:${line.id}`,
          title: line.text || `Line ${index + 1}`,
          subtitle: `Line ${index + 1} · ${formatTime(line.start_time)}`,
          group: 'Lyric lines',
          transient: true,
          icon: line.words?.length ? <AudioWaveform /> : <TextQuote />,
          run: () => opts.onGoToLine(line),
        })),
        LINE_RESULTS
      ),
  });
}
