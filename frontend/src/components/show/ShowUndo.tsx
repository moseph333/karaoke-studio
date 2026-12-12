/**
 * The last thing the host did to a singer that can be taken back (their song ended or
 * skipped, taken off the queue), said under Now singing with a button that takes it back.
 *
 * The toast that says the same leaves after ten seconds and stands at the end of the page;
 * this stays until the next song starts, where the host's hands already are. What was
 * taken back is said in a status of its own, which also takes the focus the button had.
 * The host screen and the phone remote both show it (`hooks/useShowUndo`).
 */
import React, { useEffect, useRef } from 'react';
import { Undo2 } from 'lucide-react';

import { Button, Kbd } from '../ui';

/** One action of the host's that can be taken back. */
export interface ShowUndoStep {
  /** The queue entry it was done to. */
  id: string;
  /** Who sings it, as billed. */
  singer: string;
  /** What was done, as the toast said it. */
  said: string;
  /** Taken back, the singer is called next (their song was on); else back where they were. */
  head: boolean;
  /** The toast that offers the same, taken down once this is used. */
  toast: string;
}

export interface ShowUndoProps {
  /** What can be taken back now; null when nothing can. */
  step: ShowUndoStep | null;
  /** What was last taken back, in words; null when nothing was since. */
  undone: string | null;
  onUndo: (step: ShowUndoStep) => void;
  /** Ctrl/⌘+Z does the same on this screen, and the button says so to a mouse's owner. */
  keys?: boolean;
}

export const ShowUndo: React.FC<ShowUndoProps> = ({ step, undone, onUndo, keys = false }) => {
  const said = useRef<HTMLParagraphElement>(null);
  // The button leaves when it is pressed: the focus it had goes to what it did
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current || !undone) return;
    pressed.current = false;
    said.current?.focus();
  }, [undone]);

  return (
    <div
      data-testid="show-undo"
      className={step || undone ? 'flex flex-wrap items-center gap-x-4 gap-y-2' : 'sr-only'}
    >
      {/* Mounted while empty: a status is read out when its words change, not when it
          arrives with them */}
      <p
        ref={said}
        role="status"
        tabIndex={-1}
        className={undone ? 'text-base text-theme-text' : 'sr-only'}
      >
        {undone ?? ''}
      </p>
      {step && (
        <>
          <p className="text-base text-theme-text-muted">{step.said}.</p>
          <Button
            variant="secondary"
            className="min-h-[44px]"
            leftIcon={<Undo2 className="h-4 w-4" aria-hidden="true" />}
            onClick={() => {
              pressed.current = true;
              onUndo(step);
            }}
          >
            Put {step.singer} back
          </Button>
          {keys && (
            <span className="hidden text-sm text-theme-text-muted mouse:inline">
              or press <Kbd keys={['Mod', 'Z']} />
            </span>
          )}
        </>
      )}
    </div>
  );
};
