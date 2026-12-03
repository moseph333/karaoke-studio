/**
 * Arrow keys in the lists under the search box (the song search's results, the songs
 * offered to start with): each row's main button carries `data-result-primary`.
 */

import type React from 'react';

/** Down and up move between the rows' buttons; up from the first row, and Escape, go back
 * where `onReturnFocus` leads (the search box). */
export function moveBetweenResults(
  e: React.KeyboardEvent,
  list: HTMLElement | null,
  onReturnFocus: () => void
): void {
  if (e.key === 'Escape') {
    e.preventDefault();
    onReturnFocus();
    return;
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const buttons = Array.from(
    list?.querySelectorAll<HTMLButtonElement>('[data-result-primary]') ?? []
  );
  const at = buttons.findIndex((button) => button.closest('li')?.contains(e.target as Node));
  if (at < 0) return;
  e.preventDefault();
  const next = at + (e.key === 'ArrowDown' ? 1 : -1);
  if (next < 0) onReturnFocus();
  else buttons[Math.min(next, buttons.length - 1)]?.focus();
}
