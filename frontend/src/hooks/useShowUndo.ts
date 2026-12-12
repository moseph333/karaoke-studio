/**
 * The last thing done to a singer by hand that can be taken back: their song ended or
 * skipped, or they were taken off the queue.
 *
 * Each such action is said in a toast with an Undo, which leaves after ten seconds and
 * stands at the end of the page. The last one is also kept here, for `show/ShowUndo` to
 * offer under Now singing until the next song starts, and for Ctrl/⌘+Z where the screen
 * has a keyboard. Taking it back is that one action's opposite (`recall`), so two toasts up
 * at once do not collide. The host screen recalls in its own queue; the phone remote asks
 * the host screen to.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { ShowUndoStep } from '../components/show/ShowUndo';
import { billedName, type ShowEntry, type ShowQueue } from '../utils/showQueue';
import { isInputElement, isModalActive } from './useKeyboardShortcuts';
import { useToast } from './useToast';

/** A toast with Undo stays this long: the host is usually looking at the room. */
export const SHOW_UNDO_MS = 10_000;

export interface ShowUndoOptions {
  queue: ShowQueue;
  /** The entry on stage, if any: the offer ends when a song starts. */
  onNowId: string | null;
  /** Puts the singer back: called next (`head`, their song was on), else where they were.
   *  False says that it could not be asked for, and nothing is said to be taken back. */
  recall: (id: string, head: boolean) => boolean | void;
  /** Ctrl/⌘+Z takes the last one back, outside a field and a dialog. */
  keys?: boolean;
}

export interface ShowUndo {
  /** What can be taken back now; null when nothing can. */
  step: ShowUndoStep | null;
  /** What was last taken back, in words; null when nothing was since. */
  undone: string | null;
  /** Says what was done to the entry in a toast with Undo, and keeps it as the last. */
  offer: (entry: ShowEntry, said: string, head: boolean) => void;
  takeBack: (step: ShowUndoStep) => void;
  /** A new night: nothing of the one that is over can be taken back. */
  forget: () => void;
}

export function useShowUndo({ queue, onNowId, recall, keys = false }: ShowUndoOptions): ShowUndo {
  const { toast } = useToast();
  const [last, setLast] = useState<ShowUndoStep | null>(null);
  const [undone, setUndone] = useState<string | null>(null);

  const takeBack = useCallback(
    (step: ShowUndoStep) => {
      if (recall(step.id, step.head) === false) return;
      toast.dismiss(step.toast);
      setLast((was) => (was === step ? null : was));
      setUndone(
        step.head
          ? `${step.singer} is back, and is called next.`
          : `${step.singer} is back in the queue.`
      );
    },
    [recall, toast]
  );
  const offer = useCallback(
    (entry: ShowEntry, said: string, head: boolean) => {
      const step: ShowUndoStep = { id: entry.id, singer: billedName(entry), said, head, toast: '' };
      step.toast = toast.show(said, 'info', SHOW_UNDO_MS, {
        label: 'Undo',
        onClick: () => takeBack(step),
      });
      setLast(step);
      setUndone(null);
    },
    [toast, takeBack]
  );
  const forget = useCallback(() => {
    setLast(null);
    setUndone(null);
  }, []);

  // Offered while the singer is still where the action left them, and until the next song
  const step = useMemo(() => {
    if (!last) return null;
    const entry = queue.find((e) => e.id === last.id);
    return entry?.status === 'done' || entry?.status === 'skipped' ? last : null;
  }, [last, queue]);
  useEffect(() => {
    if (onNowId) forget();
  }, [onNowId, forget]);

  useEffect(() => {
    if (!keys || !step) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) {
        return;
      }
      // In a field the keys undo typing, and under a dialog they are the dialog's
      if (e.repeat || e.defaultPrevented || isInputElement(e.target) || isModalActive()) return;
      e.preventDefault();
      takeBack(step);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keys, step, takeBack]);

  return { step, undone, offer, takeBack, forget };
}
