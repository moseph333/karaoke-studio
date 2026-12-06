/**
 * A guest's turn, said so that it cannot be missed: when this phone's song is the next to
 * be sung, the page says so at its head, and the phone buzzes where it can (Android; an
 * iPhone's browser has no way to). Two moments:
 *
 * - **Next**: somebody else is singing and this phone's song follows theirs.
 * - **Up**: nobody is on, so this phone's song is the one the stage window calls.
 *
 * Each is buzzed once for a song. A page that is not looked at reads nothing (`JoinApp`
 * only asks while it is shown), so a phone in a pocket stays quiet: this is for the guest
 * who is watching their place, not a way to call somebody back from the bar.
 */

import React, { useEffect, useRef } from 'react';
import { yourTurn, type ShowLine, type YourTurn } from '../../utils/showJoin';

/** One long buzz for "next", three short ones for "up". */
const BUZZ: Record<YourTurn['kind'], number[]> = {
  next: [300],
  up: [200, 120, 200, 120, 200],
};

export const JoinYourTurn: React.FC<{ line: ShowLine | null }> = ({ line }) => {
  const turn = yourTurn(line);
  const moment = turn ? `${turn.key}:${turn.kind}` : null;
  const buzzed = useRef<string | null>(null);
  const kind = turn?.kind ?? null;
  useEffect(() => {
    if (!moment || !kind || buzzed.current === moment) return;
    buzzed.current = moment;
    try {
      navigator.vibrate?.(BUZZ[kind]);
    } catch {
      // A browser that will not buzz for a page nobody has touched yet: the words say it
    }
  }, [moment, kind]);

  if (!turn) return null;
  return (
    <section
      role="status"
      data-testid="join-your-turn"
      data-turn={turn.kind}
      className="border-y-2 border-theme-accent py-4"
    >
      <p className="ks-display text-[40px] font-black leading-[0.95] text-theme-accent">
        {turn.kind === 'up' ? 'You are up' : 'You are next'}
      </p>
      <p className="mt-1 text-lg text-theme-text">
        {turn.kind === 'up'
          ? 'Nobody is on and your song is the next one. Head for the stage.'
          : `Get ready: you sing after ${turn.after}.`}
      </p>
      <p className="text-base text-theme-text-muted">{turn.song}</p>
    </section>
  );
};
