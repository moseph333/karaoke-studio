/**
 * Run Show Band
 *
 * The home screen's way into a karaoke night, for somebody who came to host one rather than
 * to make a song: a row of its own right under the headline, before the song search, so it
 * is on the first screen of a phone as well as a computer (where it says that a show runs
 * from a computer: the host screen it opens is not built for a phone). "Run a show" used to be a small
 * grey button beside Refresh at the foot of the page, under the search, the songs asked for
 * and "How it works", where a host looking for it did not find it.
 *
 * The button is outlined, not yellow: on this screen yellow is the song search's own button,
 * the one action that moves a song forward. It goes to the host screen (`/?show=1`), a page
 * of its own (`utils/stageWindowOpen.openShow`).
 */

import React, { useId } from 'react';
import { Mic2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { cn } from '../../utils/cn';
import { openShow } from '../../utils/stageWindowOpen';

export interface RunShowBandProps {
  /** Where the button goes; the host screen unless a test says otherwise. */
  onRunShow?: () => void;
  className?: string;
}

export const RunShowBand: React.FC<RunShowBandProps> = ({ onRunShow = openShow, className }) => {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-testid="run-show-band"
      className={cn(
        'flex items-center justify-between gap-x-6 gap-y-3 border-t-2 border-theme-border py-4 sm:py-5',
        className
      )}
    >
      <div className="min-w-0">
        <h2
          id={headingId}
          className="ks-display text-[22px] font-black leading-none text-theme-text sm:text-[30px]"
        >
          Running karaoke tonight?
        </h2>
        {/* Where there is room, what the host screen does. A phone is told the one thing it
            must know before pressing: the host screen is for the computer beside the TV */}
        <p className="mt-1.5 hidden max-w-[60ch] text-pretty text-base text-theme-text-muted sm:block">
          Queue the singers, let guests sign up from their phones and put the lyrics on the TV.
        </p>
        <p
          data-testid="run-show-on-a-phone"
          className="mt-1.5 text-pretty text-sm text-theme-text-muted sm:hidden"
        >
          A show runs from a computer, with the TV as its second screen.
        </p>
      </div>
      <Button
        variant="secondary"
        size="lg"
        data-testid="run-show"
        data-guide="run-show"
        onClick={() => onRunShow()}
        leftIcon={<Mic2 className="h-6 w-6" aria-hidden="true" />}
        className="shrink-0 border-2 px-4 sm:px-7"
      >
        Run a show
      </Button>
    </section>
  );
};
