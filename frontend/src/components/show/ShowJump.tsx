/**
 * The host screen's way around on a narrow screen.
 *
 * On a tablet held upright or a phone the host screen is one column: who is on, then the
 * whole queue, and only then Add a singer, a long way down with a full queue. This row
 * stays at the top of the screen and goes to each of the three: the page is scrolled to the
 * part's heading, which takes the focus, so the keyboard and a screen reader go with it.
 * From the `lg` width the two columns are side by side and the row is not shown.
 */

import React, { useRef } from 'react';
import { focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';

/** A part of the screen the row goes to: what the button says, and its heading's id. */
export interface ShowJumpTarget {
  label: string;
  headingId: string;
}

export interface ShowJumpProps {
  targets: readonly ShowJumpTarget[];
}

export const ShowJump: React.FC<ShowJumpProps> = ({ targets }) => {
  const row = useRef<HTMLElement>(null);
  const go = (headingId: string) => {
    const heading = document.getElementById(headingId);
    if (!heading) return;
    // Under this row, not behind it
    const top =
      heading.getBoundingClientRect().top + window.scrollY - (row.current?.offsetHeight ?? 0) - 8;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    window.scrollTo({ top: Math.max(0, top), behavior: calm ? 'auto' : 'smooth' });
    heading.focus({ preventScroll: true });
  };
  return (
    <nav
      ref={row}
      aria-label="Parts of this screen"
      data-testid="show-jump"
      data-guide="show-jump"
      className="sticky top-[env(safe-area-inset-top,0px)] z-30 flex border-b-2 border-theme-border bg-theme-bg px-2 sm:px-6 lg:hidden short:static"
    >
      {targets.map((target) => (
        <button
          key={target.headingId}
          type="button"
          onClick={() => go(target.headingId)}
          className={cn(
            'min-h-[44px] flex-1 px-2 text-sm font-semibold text-theme-text-muted hover:text-theme-text',
            focusRing
          )}
        >
          <span className="sr-only">Go to </span>
          {target.label}
        </button>
      ))}
    </nav>
  );
};
