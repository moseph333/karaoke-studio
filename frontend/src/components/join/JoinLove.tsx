/**
 * Under "Singing now" on a guest's page: loving the song somebody else is singing, or, on
 * the singer's own phone, how many people love theirs.
 *
 * The button's name stays "Love this song" and its pressed state says whether this phone
 * loves it, as the studio's favourite heart does; the heart is filled and lit while it does.
 * Pressing it again takes the love back. The song then waits in the phone's list of songs it
 * loved (`JoinLoved`) once it has been sung. Nobody is told who loved a song: its singer
 * sees a count, and nothing at all until somebody does.
 */

import React, { useState } from 'react';
import { Heart } from 'lucide-react';
import { Button } from '../ui';
import { peopleWords, type LineEntry } from '../../utils/showJoin';
import { cn } from '../../utils/cn';

export interface JoinLoveProps {
  /** The song on stage, as the line last read it. */
  now: LineEntry;
  /** Loves the song (or takes the love back); rejects with what went wrong, in words. */
  onLove: (loved: boolean) => Promise<void>;
}

export const JoinLove: React.FC<JoinLoveProps> = ({ now, onLove }) => {
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (now.yours) {
    return now.loves ? (
      <p
        data-testid="join-loves"
        className="flex items-center gap-2 text-base font-semibold text-theme-accent"
      >
        <Heart className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
        {peopleWords(now.loves)} loved your song so far.
      </p>
    ) : null;
  }

  const loved = now.loved === true;
  const press = async () => {
    if (sending) return;
    setSending(true);
    setProblem(null);
    try {
      await onLove(!loved);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-1" data-testid="join-love">
      <Button
        variant="ghost"
        aria-pressed={loved}
        data-loved={loved ? 'on' : 'off'}
        disabled={sending}
        className={cn('min-h-[44px] px-0', loved && 'text-theme-accent hover:text-theme-accent')}
        leftIcon={<Heart className={cn('h-5 w-5', loved && 'fill-current')} aria-hidden="true" />}
        onClick={() => void press()}
      >
        Love this song
      </Button>
      <p className="text-sm text-theme-text-muted">
        {loved
          ? 'You loved it. It is in your loved songs once it is sung.'
          : 'The singer sees how many people loved it, never who.'}
      </p>
      {problem && (
        <p role="alert" className="text-base text-theme-danger">
          {problem}
        </p>
      )}
    </div>
  );
};
