/**
 * Timeline Roving Focus
 *
 * The timeline's line list is one stop for Tab. Every row has a dozen controls, so a song
 * of sixty lines stood seven hundred presses of Tab between the toolbar and what follows
 * the list. Tab now stops once in the list, on the control that was last used there (else
 * on the line being sung), and the arrow keys move inside it: Up and Down to the same
 * control of the row above or below, Left and Right through a row's controls and its
 * words, Home and End to the ends of a row, and with Ctrl or ⌘ to the first and last row.
 * The words of an opened line are rows of their own under it, so their buttons are reached
 * the same way; their two time fields stay stops for Tab, since the arrows work inside them.
 *
 * The arrows keep their meaning everywhere else (seek, scroll) on a control that was
 * clicked: only focus that arrived by keyboard is moved about.
 */

import { useEffect, useRef, useState } from 'react';
import { lastInputWasKeyboard } from '../utils/inputModality';

/** Names the sentence that says how the list is moved through. */
export const TIMELINE_KEYS_HINT_ID = 'timeline-keys-hint';

/** A lyric line (`data-roving-row="7"`) or a word of an opened line (`"7.2"`). */
const ROW = '[data-roving-row]';
const ITEM = '[data-row-item]';
/** Controls that a narrow list hides, or that come and go: Tab's stop never waits on one. */
const UNSTEADY = /^(word-\d+|insert-above|insert-below|delete|reviewed)$/;
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'];
const MOVE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

interface Stop {
  lineId: number;
  /** A control of the line ("line", "edit") or of one of its words ("2.seek"). */
  item: string;
}

/** The stop a row's control stands for. */
function stopOf(row: HTMLElement, control: HTMLElement): Stop {
  const [lineId, word] = (row.dataset.rovingRow ?? '').split('.');
  const name = control.dataset.rowItem ?? 'line';
  return { lineId: Number(lineId), item: word === undefined ? name : `${word}.${name}` };
}

export interface UseTimelineRovingOptions {
  containerRef: React.RefObject<HTMLDivElement>;
  /** The rows the list shows, in order. */
  rows: ReadonlyArray<{ line: { id: number } }>;
  /** The line being sung: where Tab lands in a list nobody has been in yet. */
  homeLineId?: number;
  /** A key or a press that scrolls the list by hand. */
  onUserScroll: () => void;
}

export interface UseTimelineRovingReturn {
  /** The control of this row that Tab stops on; null for every row but one. */
  stopFor: (lineId: number) => string | null;
  /** For the element that scrolls the rows. */
  listProps: {
    role: 'group';
    'aria-label': string;
    'aria-describedby': string;
    onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
    onFocus: (e: React.FocusEvent<HTMLDivElement>) => void;
    onBlur: (e: React.FocusEvent<HTMLDivElement>) => void;
  };
}

/** Hidden by a style (the narrow list folds some controls into the More menu), or off. */
function usable(el: HTMLElement, row: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  for (let node: HTMLElement | null = el; node && node !== row; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

/** A row's own controls: an opened line holds its words' rows, whose controls are theirs. */
const itemsOf = (row: HTMLElement) =>
  Array.from(row.querySelectorAll<HTMLElement>(ITEM)).filter(
    (el) => el.closest(ROW) === row && usable(el, row)
  );

/** The same control in another row, else that row's line, else its first control. */
function inRow(row: HTMLElement | undefined, item: string): HTMLElement | null {
  if (!row) return null;
  const items = itemsOf(row);
  return (
    items.find((el) => el.dataset.rowItem === item) ??
    items.find((el) => el.dataset.rowItem === 'line') ??
    items[0] ??
    null
  );
}

/** Where a key takes focus from a row's control; null when it is already at that end. */
function destination(
  container: HTMLElement,
  from: HTMLElement,
  key: string,
  toEnd: boolean
): HTMLElement | null {
  const row = from.closest<HTMLElement>(ROW);
  if (!row) return null;
  const item = from.dataset.rowItem ?? 'line';
  const rows = Array.from(container.querySelectorAll<HTMLElement>(ROW));
  const at = rows.indexOf(row);
  if (toEnd) return inRow(key === 'Home' ? rows[0] : rows[rows.length - 1], item);
  if (key === 'ArrowUp') return inRow(rows[at - 1], item);
  if (key === 'ArrowDown') return inRow(rows[at + 1], item);
  const items = itemsOf(row);
  const here = items.indexOf(from);
  if (key === 'ArrowLeft') return items[here - 1] ?? null;
  if (key === 'ArrowRight') return items[here + 1] ?? null;
  if (key === 'Home') return items[0] ?? null;
  return items[items.length - 1] ?? null;
}

export function useTimelineRoving({
  containerRef,
  rows,
  homeLineId,
  onUserScroll,
}: UseTimelineRovingOptions): UseTimelineRovingReturn {
  const [stop, setStop] = useState<Stop | null>(null);
  /** Focus is on a row's control and got there by keyboard. */
  const byKeyboard = useRef(false);

  const settle = (next: Stop) =>
    setStop((previous) =>
      previous && previous.lineId === next.lineId && previous.item === next.item ? previous : next
    );

  const shown = (lineId: number | undefined) =>
    lineId !== undefined && rows.some((row) => row.line.id === lineId);
  const home = shown(homeLineId) ? homeLineId : rows[0]?.line.id;
  const current: Stop | null =
    stop && shown(stop.lineId) ? stop : home !== undefined ? { lineId: home, item: 'line' } : null;

  // A stop on a control that is no longer there (a word of a line that stopped playing or
  // was closed) would leave the list out of Tab's reach: it goes back to the row's line
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !stop || stop.item === 'line') return;
    if (!container.querySelector(`${ITEM}[tabindex="0"]`)) settle({ ...stop, item: 'line' });
  });

  const onFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    const item = (e.target as HTMLElement).closest<HTMLElement>(ITEM);
    const row = item?.closest<HTMLElement>(ROW);
    if (!container || !item || !row || !container.contains(row)) return;
    byKeyboard.current = lastInputWasKeyboard();
    settle(stopOf(row, item));
  };

  const onBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget;
    // Still among the rows' controls; the list's other buttons are not part of the stop
    if (next instanceof Element && containerRef.current?.contains(next) && next.closest(ITEM))
      return;
    byKeyboard.current = false;
    // Left on a control that can go away while nobody is here: wait on the line instead
    setStop((previous) =>
      previous && UNSTEADY.test(previous.item) ? { ...previous, item: 'line' } : previous
    );
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    const el = e.target as HTMLElement | null;
    const tag = el?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || el?.isContentEditable) return;

    const from = el?.closest<HTMLElement>(ITEM) ?? null;
    // A row's menu that is opening keeps the arrows for itself
    const menuOpen =
      from?.hasAttribute('aria-haspopup') && from.getAttribute('aria-expanded') === 'true';
    const toEnd = (e.ctrlKey || e.metaKey) && (e.key === 'Home' || e.key === 'End');
    const plain = !e.altKey && !e.shiftKey && (toEnd || !(e.ctrlKey || e.metaKey));
    if (
      container &&
      from &&
      container.contains(from) &&
      byKeyboard.current &&
      !menuOpen &&
      plain &&
      MOVE_KEYS.includes(e.key)
    ) {
      // Claimed even at an end of the list, so the key neither seeks nor scrolls from here
      e.preventDefault();
      destination(container, from, e.key, toEnd)?.focus();
      return;
    }
    if (SCROLL_KEYS.includes(e.key)) onUserScroll();
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target === containerRef.current) onUserScroll();
  };

  return {
    stopFor: (lineId) => (current && current.lineId === lineId ? current.item : null),
    listProps: {
      role: 'group',
      'aria-label': 'Lyric lines',
      'aria-describedby': TIMELINE_KEYS_HINT_ID,
      onKeyDown,
      onPointerDown,
      onFocus,
      onBlur,
    },
  };
}
