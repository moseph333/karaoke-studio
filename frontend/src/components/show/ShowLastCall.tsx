/**
 * Last call, in a show's "Sign up by phone": the host says when sign-up stops taking new
 * songs (now, or in a few minutes), and the phones and the TV count down to it.
 *
 * It is not closing sign-up: the venue's code keeps working, so everybody still sees the
 * line, cheers, and takes back or changes a song they have in it. Only new songs are
 * refused once the time is up. The host's own Add a singer is never held to it. Cancelling
 * it, or switching sign-up off and on, takes songs again.
 */

import React from 'react';
import { useLastCallLeft } from '../../hooks/useLastCall';
import { LAST_CALL_MINUTES, clockLeft } from '../../utils/showNight';
import { Button } from '../ui';

export interface ShowLastCallProps {
  /** When sign-up stops taking new songs, by this computer's clock; null for no last call. */
  lastCall: number | null;
  /** Calls last call (the moment it ends), or cancels it (null). */
  onChange: (lastCall: number | null) => void;
}

const minutesLabel = (minutes: number): string =>
  minutes === 0 ? 'Now' : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

export const ShowLastCall: React.FC<ShowLastCallProps> = ({ lastCall, onChange }) => {
  const left = useLastCallLeft(lastCall);
  return (
    <div data-testid="show-last-call" className="space-y-2">
      <p className="text-sm font-semibold text-theme-text">Last call</p>
      {left === null ? (
        <>
          <p className="text-sm text-theme-text-muted">
            Phones stop taking new songs, and count down to it with the TV. The line stays as it is.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-theme-text-muted">Last call in</span>
            {LAST_CALL_MINUTES.map((minutes) => (
              <Button
                key={minutes}
                variant="secondary"
                size="sm"
                className="min-h-[44px] mouse:min-h-[32px]"
                aria-label={minutes === 0 ? 'Last call now' : `Last call in ${minutes} minutes`}
                onClick={() => onChange(Date.now() + minutes * 60_000)}
              >
                {minutesLabel(minutes)}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <>
          {left > 0 ? (
            <p className="text-sm text-theme-text" data-testid="show-last-call-left">
              Phones can sign up for{' '}
              <span className="font-semibold tabular-nums">{clockLeft(left)}</span> more.
            </p>
          ) : (
            <p
              role="status"
              className="text-sm font-semibold text-theme-warning"
              data-testid="show-last-call-over"
            >
              Last call has passed. Phones take no new songs; the line stays as it is.
            </p>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3 min-h-[44px] mouse:min-h-[32px]"
            onClick={() => onChange(null)}
          >
            {left > 0 ? 'Cancel last call' : 'Take new songs again'}
          </Button>
        </>
      )}
    </div>
  );
};
