/**
 * Turning a phone sign-up away, with a moment to take it back.
 *
 * "Turn away" sits beside "Add", and a guest who was turned away has to sign up again. So
 * the press only hides the sign-up here, under a notice that offers Undo, and what turns it
 * away for good (`onGone`: the host screen tells the server, the remote sends its command)
 * waits until that notice has left. Undo puts the sign-up back where it was. A screen that
 * is closed or reloaded in between never said anything, and finds the sign-up still
 * waiting: the mistake that is left is the harmless one.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ShowSignup } from '../utils/showNight';
import { billedName } from '../utils/showQueue';
import { useToast } from './useToast';

/** As long as the host screen's other Undo notices stay. */
export const TURN_AWAY_UNDO_MS = 10_000;

const NONE: ReadonlySet<string> = new Set();

export interface UseTurnAway {
  /** The sign-ups turned away a moment ago: not listed, and not yet gone. */
  hidden: ReadonlySet<string>;
  turnAway: (signup: ShowSignup) => void;
}

export function useTurnAway(onGone: (signup: ShowSignup) => void): UseTurnAway {
  const { toast } = useToast();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(NONE);
  const gone = useRef(onGone);
  gone.current = onGone;
  const show = useCallback((id: string) => {
    setHidden((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);
  // A list that never shows the sign-up again must not keep its id for ever
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const turnAway = useCallback(
    (signup: ShowSignup) => {
      setHidden((current) => new Set(current).add(signup.id));
      toast.show(`${billedName(signup)}’s sign-up was turned away`, 'info', TURN_AWAY_UNDO_MS, {
        label: 'Undo',
        onClick: () => show(signup.id),
        onExpire: () => {
          gone.current(signup);
          if (mounted.current) show(signup.id);
        },
      });
    },
    [toast, show]
  );

  return { hidden, turnAway };
}
