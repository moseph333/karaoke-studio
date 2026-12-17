/**
 * The singers who signed up from their phones and are waiting for the host: each with the
 * song they picked, to be added to the queue (the singer has handed over their ticket) or
 * turned away. The server refuses a sign-up for what the venue does not take, so one that is
 * marked "Do not play" was made before its artist or song went on the list.
 *
 * While the venue takes sign-ups this way (`taking`) the section is there with nobody in it
 * and keeps room for one: a sign-up that arrives does not push the queue down under the
 * host's pointer. A row that is added or turned away hands the focus to the row now in its
 * place, or to the heading.
 */

import React, { useRef } from 'react';
import { useFocusKept } from '../../hooks/useFocusKept';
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
  /** Sign-ups are being taken and wait here for the host: the section stays while it is
   *  empty. Without it, the section is there only while somebody is listed. */
  taking?: boolean;
}

export const ShowSignUps: React.FC<ShowSignUpsProps> = ({
  signups,
  onAdd,
  onTurnAway,
  blocked = [],
  taking = false,
}) => {
  const keepFocus = useFocusKept();
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** Does it, then gives the focus to the row that takes this one's place. */
  const leave = (at: number, how: () => void) => {
    keepFocus(() => {
      const rows = list.current?.children;
      const row = rows && rows.length > 0 ? rows[Math.min(at, rows.length - 1)] : null;
      return (row as HTMLElement | null) ?? heading.current;
    });
    how();
  };
  if (signups.length === 0 && !taking) return null;
  return (
    <section
      aria-labelledby="show-signups-heading"
      data-testid="show-signups"
      // Room for the heading, the line under it and one singer, kept while nobody is listed
      className={taking ? 'min-h-[7.5rem]' : undefined}
    >
      <h2
        id="show-signups-heading"
        ref={heading}
        tabIndex={-1}
        className="ks-display text-[28px] font-black text-theme-text focus:outline-none"
      >
        Signed up by phone
        <span className="ml-2 font-theme-body text-base font-semibold normal-case tabular-nums text-theme-text-muted">
          {signups.length}
        </span>
      </h2>
      <p className="text-sm text-theme-text-muted">
        {signups.length === 0
          ? 'Nobody is waiting. A singer who signs up from a phone is listed here.'
          : 'Add a singer when they hand you their ticket. They join the queue where a new singer does.'}
      </p>
      <ul
        ref={list}
        className={signups.length > 0 ? 'mt-2 border-t border-theme-border-subtle' : undefined}
      >
        {signups.map((signup, index) => {
          const refused = blockedBy(blocked, signup.source.title, signup.source.artist ?? '');
          return (
            <li
              key={signup.id}
              data-testid="show-signup"
              tabIndex={-1}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-theme-border-subtle py-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-focus"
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
                  onClick={() => leave(index, () => onAdd(signup))}
                >
                  Add
                </Button>
                <Button
                  variant="ghost"
                  className="min-h-[44px]"
                  aria-label={`Turn away ${billedName(signup)}: ${signup.source.title}`}
                  onClick={() => leave(index, () => onTurnAway(signup))}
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
