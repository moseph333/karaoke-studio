/**
 * The singers who signed up from their phones and are waiting for the host: each with the
 * song they picked, to be added to the queue (the singer has handed over their ticket) or
 * turned away. Nothing is listed until somebody signs up. The server refuses a sign-up for
 * what the venue does not take, so one that is marked "Do not play" was made before its
 * artist or song went on the list.
 */

import React from 'react';
import { Button } from '../ui';
import { blockedBy, doNotPlayNote, type BlockEntry } from '../../utils/showBlocklist';
import type { ShowSignup } from '../../utils/showNight';
import { billedName } from '../../utils/showQueue';

export interface ShowSignUpsProps {
  signups: ShowSignup[];
  onAdd: (signup: ShowSignup) => void;
  onTurnAway: (signup: ShowSignup) => void;
  /** The venue's do-not-play list: a sign-up that matches it is marked. */
  blocked?: readonly BlockEntry[];
}

export const ShowSignUps: React.FC<ShowSignUpsProps> = ({
  signups,
  onAdd,
  onTurnAway,
  blocked = [],
}) => {
  if (signups.length === 0) return null;
  return (
    <section aria-labelledby="show-signups-heading" data-testid="show-signups">
      <h2 id="show-signups-heading" className="ks-display text-[28px] font-black text-theme-text">
        Signed up by phone
        <span className="ml-2 font-theme-body text-base font-semibold normal-case tabular-nums text-theme-text-muted">
          {signups.length}
        </span>
      </h2>
      <p className="text-sm text-theme-text-muted">
        Add a singer when they hand you their ticket. They join the queue where a new singer does.
      </p>
      <ul className="mt-2 border-t border-theme-border-subtle">
        {signups.map((signup) => {
          const refused = blockedBy(blocked, signup.source.title, signup.source.artist ?? '');
          return (
            <li
              key={signup.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-theme-border-subtle py-2"
            >
              <p className="min-w-0 flex-1">
                <span className="ks-display block truncate text-[24px] text-theme-text">
                  {billedName(signup)}
                </span>
                <span className="block truncate text-sm text-theme-text-muted">
                  {signup.source.title}
                  {signup.source.kind === 'library' && signup.source.artist
                    ? ` · ${signup.source.artist}`
                    : ''}
                </span>
                {refused && (
                  <span className="block break-words text-sm font-semibold text-theme-warning">
                    {doNotPlayNote(refused)}
                  </span>
                )}
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  variant="primary"
                  className="min-h-[44px]"
                  aria-label={`Add ${billedName(signup)} to the queue: ${signup.source.title}`}
                  onClick={() => onAdd(signup)}
                >
                  Add
                </Button>
                <Button
                  variant="ghost"
                  className="min-h-[44px]"
                  aria-label={`Turn away ${billedName(signup)}: ${signup.source.title}`}
                  onClick={() => onTurnAway(signup)}
                >
                  Turn away
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
