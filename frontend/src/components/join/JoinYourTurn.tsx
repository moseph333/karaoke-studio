/**
 * A guest's turn, said so that it cannot be missed: when this phone's song is the next to
 * be sung, the page says so at its head, and the phone buzzes where it can (Android; an
 * iPhone's browser has no way to). Three moments:
 *
 * - **Next**: somebody else is singing and this phone's song follows theirs.
 * - **Up**: nobody is on, so this phone's song is the one the stage window calls.
 * - **First**: the same, in a night nobody is singing through yet (the doors have opened,
 *   or a long break): the song is first in the line, and the host calls when the singing
 *   starts. Said without "head for the stage", which was half an hour early.
 * - **On**: this phone's song is the one on stage. Said, and not buzzed: its singer is
 *   holding a microphone, not a phone.
 *
 * Next and up are each buzzed once for a song. A page that is not looked at reads nothing (`JoinApp`
 * only asks while it is shown), so a phone in a pocket stays quiet: this is for the guest
 * who is watching their place, not a way to call somebody back from the bar.
 */

import React, { useEffect, useRef } from 'react';
import { yourTurn, type ShowLine, type YourTurn } from '../../utils/showJoin';

/** One long buzz for "next" and "first", three short ones for "up", none for a song that
 *  is on. */
const BUZZ: Record<YourTurn['kind'], number[]> = {
  next: [300],
  up: [200, 120, 200, 120, 200],
  first: [300],
  on: [],
};

/** The turn in words: the head of the page shows them, and the page says them aloud. */
function turnWords(turn: YourTurn): { head: string; more: string } {
  if (turn.kind === 'on') {
    return { head: 'You are on', more: 'This is your song. The stage is yours.' };
  }
  if (turn.kind === 'first') {
    return {
      head: 'You are first',
      more: 'Your song is first in the line. The host calls you when the singing starts.',
    };
  }
  return turn.kind === 'up'
    ? {
        head: 'You are up',
        more: 'Nobody is on and your song is the next one. Head for the stage.',
      }
    : { head: 'You are next', more: `Get ready: you sing after ${turn.after}.` };
}

export interface JoinYourTurnProps {
  line: ShowLine | null;
  /** Told once for each moment, in words to say aloud: the page's live region reads them.
   *  The section itself is no live region, since one that arrives with its words is often
   *  not read out. */
  onTurn?: (words: string) => void;
}

export const JoinYourTurn: React.FC<JoinYourTurnProps> = ({ line, onTurn }) => {
  const turn = yourTurn(line);
  const moment = turn ? `${turn.key}:${turn.kind}` : null;
  const buzzed = useRef<string | null>(null);
  const kind = turn?.kind ?? null;
  const words = turn ? turnWords(turn) : null;
  const aloud = words ? `${words.head}. ${words.more}` : '';
  const tell = useRef(onTurn);
  tell.current = onTurn;
  useEffect(() => {
    if (!moment || !kind || buzzed.current === moment) return;
    buzzed.current = moment;
    tell.current?.(aloud);
    if (BUZZ[kind].length === 0) return;
    try {
      navigator.vibrate?.(BUZZ[kind]);
    } catch {
      // A browser that will not buzz for a page nobody has touched yet: the words say it
    }
  }, [moment, kind, aloud]);

  // The tab's title says it too, for a guest who has another tab or app in front: the title
  // is what the tab strip and the app switcher show
  const head = words?.head ?? null;
  useEffect(() => {
    if (!head) return;
    const before = document.title;
    document.title = `${head} · ${before}`;
    return () => {
      document.title = before;
    };
  }, [head]);

  if (!turn || !words) return null;
  return (
    <section
      aria-label="Your turn"
      data-testid="join-your-turn"
      data-turn={turn.kind}
      className="border-y-2 border-theme-accent py-4"
    >
      <p className="ks-display text-[40px] font-black leading-[0.95] text-theme-accent">
        {words.head}
      </p>
      <p className="mt-1 text-lg text-theme-text">{words.more}</p>
      <p className="text-base text-theme-text-muted">{turn.song}</p>
    </section>
  );
};
