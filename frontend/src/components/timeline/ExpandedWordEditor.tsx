/**
 * Expanded Word Editor Component
 *
 * Renders precision word-level steppers (+/-0.05s) for word start and end boundaries,
 * whole-word shift buttons, and snap-to-playhead actions for fine-grained alignment.
 */

import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, Scissors } from 'lucide-react';
import { LyricLine, WordTiming } from '../../types';
import { cn } from '../../utils/cn';
import { focusRing } from '../ui/variants';
import { wordNames } from '../../utils/wordNames';
import { useFocusKept } from '../../hooks/useFocusKept';

export interface ActiveWordLocation {
  lineId: number;
  wordIndex: number;
  word: WordTiming;
}

export interface ExpandedWordEditorProps {
  line: LyricLine;
  activeWordLoc: ActiveWordLocation | null;
  currentTime?: number;
  /** Live playback clock; snapping falls back to `currentTime` when omitted. */
  getCurrentTime?: () => number;
  onWordClick: (w: WordTiming) => void;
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
  /** Splits the line after a word; offered on every word but the last. */
  onSplitAfterWord?: (lineId: number, wordIndex: number) => void;
  /**
   * The timeline's list is one stop for Tab (`useTimelineRoving`): the button here that Tab
   * stops on, as "word index.name" ("2.seek"), or anything else when the stop is elsewhere.
   * Left out, every button is a stop of its own. The time fields always are.
   */
  tabStop?: string | null;
}

const shiftButton = cn(
  'flex min-h-[44px] min-w-[44px] items-center justify-center p-2 text-theme-text-muted transition-colors hover:text-theme-text mouse:min-h-[30px] mouse:min-w-[30px] mouse:p-1',
  focusRing
);

const stepButton = (edge: 'l' | 'r') =>
  cn(
    // With the time between them, the two steps read as one outlined control
    'flex h-8 w-8 min-h-[44px] min-w-[44px] items-center justify-center border border-theme-border text-sm font-bold text-theme-text transition-colors hover:bg-theme-text hover:text-theme-text-inverse mouse:h-7 mouse:w-7 mouse:min-h-0 mouse:min-w-0',
    edge === 'l' ? 'border-r-0' : 'border-l-0',
    focusRing
  );

const timeInput =
  'h-8 w-16 min-h-[44px] border border-theme-border bg-transparent p-0.5 text-center text-base tabular-nums text-theme-text focus:outline-none focus:ring-2 focus:ring-theme-focus mouse:h-7 mouse:text-sm mouse:w-14 mouse:min-h-0';

/**
 * A word boundary typed in seconds. What is typed stays a draft and is committed, clamped to
 * the neighbouring words, on Enter or when the field loses focus; Escape restores the value.
 * (Committing every keystroke clamped "12.75" to the neighbour after its first digit and
 * added an undo step per character.) The arrow keys still step and apply at once: 0.05 s,
 * with Shift 0.20 s, like the nudge buttons.
 */
const WordTimeInput: React.FC<{
  value: number;
  label: string;
  clamp: (seconds: number) => number;
  onCommit: (seconds: number) => void;
}> = ({ value, label, clamp, onCommit }) => {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const typed = parseFloat(draft);
    setDraft(null);
    if (Number.isFinite(typed)) onCommit(clamp(typed));
  };

  return (
    <input
      type="number"
      step="0.05"
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.stopPropagation();
          setDraft(null);
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const typed = draft === null ? NaN : parseFloat(draft);
          const base = Number.isFinite(typed) ? typed : value;
          const step = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 0.2 : 0.05);
          setDraft(null);
          onCommit(clamp(Math.round((base + step) * 100) / 100));
        }
      }}
      aria-label={label}
      className={timeInput}
    />
  );
};

const snapButton = cn(
  'flex min-h-[44px] min-w-[44px] items-center gap-1.5 text-sm text-theme-text-muted underline decoration-theme-border-subtle underline-offset-4 transition-colors hover:text-theme-text mouse:min-h-[28px] mouse:min-w-0',
  focusRing
);

export const ExpandedWordEditor: React.FC<ExpandedWordEditorProps> = ({
  line,
  activeWordLoc,
  currentTime,
  getCurrentTime,
  onWordClick,
  onNudgeWord,
  onNudgeWordBoundary,
  onUpdateWordTiming,
  onSplitAfterWord,
  tabStop,
}) => {
  const keepFocus = useFocusKept();
  /** Splits the line after a word. The split button leaves with the press (the word is now
   *  the line's last), so the focus goes to that word's own button, else to the line. */
  const splitAfter = (wordIndex: number) => {
    const row = `[data-roving-row="${line.id}.${wordIndex}"] [data-row-item="seek"]`;
    const lineButton = `[data-roving-row="${line.id}"] [data-row-item="line"]`;
    keepFocus(
      () =>
        document.querySelector<HTMLElement>(row) ?? document.querySelector<HTMLElement>(lineButton)
    );
    onSplitAfterWord?.(line.id, wordIndex);
  };
  /** Names a word's button for the arrow keys, and says whether Tab stops on it. */
  const cardItem = (wordIndex: number, item: string) => ({
    'data-row-item': item,
    tabIndex: tabStop === undefined ? undefined : tabStop === `${wordIndex}.${item}` ? 0 : -1,
  });
  const playhead = () => {
    const live = getCurrentTime?.();
    return typeof live === 'number' && Number.isFinite(live) ? live : (currentTime ?? 0);
  };
  // A word ends no later than the next one starts. The last word has no such limit: the line
  // ends where its last word does, so capping it at `line.end_time` would only let it shrink
  const endLimit = (wordIndex: number) =>
    wordIndex < line.words.length - 1 ? line.words[wordIndex + 1].start_time : Infinity;
  const hasTimeProp = currentTime !== undefined && Number.isFinite(currentTime);
  // The live clock is read on click; a `currentTime` prop is also shown in the tooltips
  const canSnap = hasTimeProp || getCurrentTime !== undefined;
  const shownPlayhead = hasTimeProp ? ` (${currentTime.toFixed(2)}s)` : '';
  // A word sung twice in the line says which it is, so no two controls share a name
  const names = wordNames(line.words);

  return (
    <div className="grid grid-cols-1 gap-x-8 pb-2 pl-0 @md:grid-cols-2 @[480px]:pl-9 @3xl:grid-cols-3">
      {line.words.map((w, wIdx) => {
        const isWordActive = activeWordLoc?.lineId === line.id && activeWordLoc?.wordIndex === wIdx;
        const name = names[wIdx];

        return (
          <div
            key={wIdx}
            data-testid="word-timing-card"
            data-roving-row={`${line.id}.${wIdx}`}
            data-active-word={isWordActive ? 'true' : undefined}
            className={cn(
              // A word and its two times on a hairline; the word being sung is lit
              'flex flex-col gap-1 border-t border-theme-border-subtle py-2 text-sm'
            )}
          >
            <div className="flex items-center justify-between">
              {/* A button, so the keyboard and a screen reader can play from the word too */}
              <button
                type="button"
                onClick={() => onWordClick(w)}
                // Starts with the word the button shows
                aria-label={`${name}: play from this word`}
                data-testid={`word-timing-seek-${line.id}-${wIdx}`}
                {...cardItem(wIdx, 'seek')}
                className={cn(
                  'ks-display mr-2 min-h-[44px] min-w-0 cursor-pointer truncate px-1 text-left text-[22px] mouse:min-h-[30px]',
                  isWordActive
                    ? 'bg-theme-accent text-theme-accent-text'
                    : 'text-theme-text hover:text-theme-accent',
                  focusRing
                )}
                title={`Play from "${w.word}"`}
              >
                {w.word}
              </button>
              {/* Whole-word shift, and splitting the line after this word */}
              <div className="flex items-center gap-1">
                {onSplitAfterWord && wIdx < line.words.length - 1 && (
                  <button
                    type="button"
                    onClick={() => splitAfter(wIdx)}
                    aria-label={`Split line ${line.id} after word ${wIdx + 1}, ${w.word}`}
                    data-testid={`split-after-word-${line.id}-${wIdx}`}
                    {...cardItem(wIdx, 'split')}
                    className={shiftButton}
                    title="Split the line after this word"
                  >
                    <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNudgeWord(line.id, wIdx, -0.05)}
                  aria-label={`Nudge word ${name} 0.05s earlier`}
                  {...cardItem(wIdx, 'word-earlier')}
                  className={shiftButton}
                  title="Shift word 0.05s earlier"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onNudgeWord(line.id, wIdx, 0.05)}
                  aria-label={`Nudge word ${name} 0.05s later`}
                  {...cardItem(wIdx, 'word-later')}
                  className={shiftButton}
                  title="Shift word 0.05s later"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 tabular-nums text-sm sm:flex-nowrap">
              {/* Start boundary */}
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={(e) => {
                    const delta = e.shiftKey ? -0.2 : -0.05;
                    onNudgeWordBoundary(line.id, wIdx, 'start_time', delta);
                  }}
                  aria-label={`Nudge start of word ${name} 0.05s earlier`}
                  {...cardItem(wIdx, 'start-earlier')}
                  title="Nudge earlier (-0.05s, Shift+Click for -0.20s)"
                  className={stepButton('l')}
                >
                  -
                </button>
                <WordTimeInput
                  value={w.start_time}
                  label={`Start time for word ${name}`}
                  clamp={(seconds) => {
                    const prevEnd = wIdx > 0 ? line.words[wIdx - 1].end_time : 0;
                    const nextStart =
                      wIdx < line.words.length - 1 ? line.words[wIdx + 1].start_time : Infinity;
                    return Math.min(w.end_time, nextStart, Math.max(prevEnd, seconds));
                  }}
                  onCommit={(seconds) => onUpdateWordTiming(line.id, wIdx, 'start_time', seconds)}
                />
                <button
                  type="button"
                  onClick={(e) => {
                    const delta = e.shiftKey ? 0.2 : 0.05;
                    onNudgeWordBoundary(line.id, wIdx, 'start_time', delta);
                  }}
                  aria-label={`Nudge start of word ${name} 0.05s later`}
                  {...cardItem(wIdx, 'start-later')}
                  title="Nudge later (+0.05s, Shift+Click for +0.20s)"
                  className={stepButton('r')}
                >
                  +
                </button>
              </div>

              <span className="text-theme-text-muted">to</span>

              {/* End boundary */}
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={(e) => {
                    const delta = e.shiftKey ? -0.2 : -0.05;
                    onNudgeWordBoundary(line.id, wIdx, 'end_time', delta);
                  }}
                  aria-label={`Nudge end of word ${name} 0.05s earlier`}
                  {...cardItem(wIdx, 'end-earlier')}
                  title="Nudge earlier (-0.05s, Shift+Click for -0.20s)"
                  className={stepButton('l')}
                >
                  -
                </button>
                <WordTimeInput
                  value={w.end_time}
                  label={`End time for word ${name}`}
                  clamp={(seconds) => {
                    return Math.min(endLimit(wIdx), Math.max(w.start_time, seconds));
                  }}
                  onCommit={(seconds) => onUpdateWordTiming(line.id, wIdx, 'end_time', seconds)}
                />
                <button
                  type="button"
                  onClick={(e) => {
                    const delta = e.shiftKey ? 0.2 : 0.05;
                    onNudgeWordBoundary(line.id, wIdx, 'end_time', delta);
                  }}
                  aria-label={`Nudge end of word ${name} 0.05s later`}
                  {...cardItem(wIdx, 'end-later')}
                  title="Nudge later (+0.05s, Shift+Click for +0.20s)"
                  className={stepButton('r')}
                >
                  +
                </button>
              </div>
            </div>

            {/* Snap boundaries to the playhead (shown when the playback clock is known) */}
            {canSnap && (
              <div className="flex flex-wrap items-center gap-x-5 sm:flex-nowrap">
                <button
                  type="button"
                  onClick={() => {
                    const prevEnd = wIdx > 0 ? line.words[wIdx - 1].end_time : 0;
                    const nextStart =
                      wIdx < line.words.length - 1 ? line.words[wIdx + 1].start_time : Infinity;
                    const snappedStart = Math.min(
                      w.end_time,
                      nextStart,
                      Math.max(prevEnd, playhead())
                    );
                    onUpdateWordTiming(
                      line.id,
                      wIdx,
                      'start_time',
                      parseFloat(snappedStart.toFixed(2))
                    );
                  }}
                  // Starts with the words on the button
                  aria-label={`Start to Playhead: snap the start of word ${name}`}
                  {...cardItem(wIdx, 'start-snap')}
                  title={`Snap start to playhead${shownPlayhead}`}
                  className={snapButton}
                >
                  <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                  Start to Playhead
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const snappedEnd = Math.min(endLimit(wIdx), Math.max(w.start_time, playhead()));
                    onUpdateWordTiming(
                      line.id,
                      wIdx,
                      'end_time',
                      parseFloat(snappedEnd.toFixed(2))
                    );
                  }}
                  aria-label={`End to Playhead: snap the end of word ${name}`}
                  {...cardItem(wIdx, 'end-snap')}
                  title={`Snap end to playhead${shownPlayhead}`}
                  className={snapButton}
                >
                  <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                  End to Playhead
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
