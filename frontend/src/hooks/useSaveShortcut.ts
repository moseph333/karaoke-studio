/**
 * Ctrl/⌘+S saves the lyric edits.
 *
 * The key is taken whenever the studio is on screen, changes or not: the browser's own
 * answer to it is "Save page as", which nobody editing a song wants. Under a dialog it does
 * nothing, like the other shortcuts. Words being typed are committed first (a line's text
 * and a word's time commit when their field loses focus), and the save runs once that is
 * drawn, so it holds them; focus then goes back to the field, or to the line's Edit button
 * when committing closed it.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { focusQuietly } from '../utils/focusIntent';
import { isModalActive, isTextEntryElement } from './useKeyboardShortcuts';

export function useSaveShortcut(onSave: () => void): void {
  const saveRef = useRef(onSave);
  useLayoutEffect(() => {
    saveRef.current = onSave;
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (e.repeat || isModalActive(e.target)) return;

      const focused = document.activeElement;
      const typing = focused instanceof HTMLElement && isTextEntryElement(focused) ? focused : null;
      const row = typing?.closest('[data-testid^="timeline-line-"]');
      typing?.blur();

      window.setTimeout(() => {
        saveRef.current();
        if (!typing) return;
        const active = document.activeElement;
        if (active && active !== document.body) return;
        if (typing.isConnected) typing.focus();
        else focusQuietly(row?.querySelector<HTMLElement>('[data-testid^="edit-line-text-"]'));
      }, 0);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
