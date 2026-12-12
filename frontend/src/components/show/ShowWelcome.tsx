/**
 * The line a host sees the first time they open the host screen in this browser: a short
 * tour points at each part of the screen (`utils/guideStops`, the `show` tour). Either
 * button puts it away for good (`utils/showWelcome`); Help starts the tour again.
 *
 * A row of the page, not a dialog: it is shown unasked, and a dialog would turn the screen's
 * keys off while a song may already be on.
 */

import React from 'react';
import { Compass } from 'lucide-react';
import { Button } from '../ui';

export interface ShowWelcomeProps {
  onTour: () => void;
  onDismiss: () => void;
}

export const ShowWelcome: React.FC<ShowWelcomeProps> = ({ onTour, onDismiss }) => (
  <section
    aria-labelledby="show-welcome-heading"
    data-testid="show-welcome"
    className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b-2 border-theme-border pb-4"
  >
    <div className="min-w-0 flex-1 basis-64">
      <h2 id="show-welcome-heading" className="text-base font-semibold text-theme-text">
        First time running a show here?
      </h2>
      <p className="text-base text-theme-text-muted">
        A short tour shows where everything is, from the stage window to the queue.
      </p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        className="min-h-[44px]"
        leftIcon={<Compass className="h-4 w-4" aria-hidden="true" />}
        onClick={onTour}
      >
        Take the tour
      </Button>
      <Button variant="ghost" className="min-h-[44px]" onClick={onDismiss}>
        No thanks
      </Button>
    </div>
  </section>
);
