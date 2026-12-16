/**
 * What stands where "Sign up by phone" would, while the host screen runs on this browser's
 * copy of the night alone (`hooks/useShowNight`, `hooks/useShowSync`).
 *
 * The server did not answer when the screen opened, so there is no code for guests, no
 * remote and no stats yet. The screen keeps asking and those appear when the server
 * answers; until then this says why they are missing, which nothing used to. Shown
 * unasked, so it is a line under a heading and never a dialog.
 */

import React from 'react';
import { songTime } from '../../utils/showHistory';

export interface ShowNoServerProps {
  /** The server did answer, with another queue for this room, while this screen had been
   *  changed: when the server's was saved, in milliseconds. */
  differs?: number;
}

export const ShowNoServer: React.FC<ShowNoServerProps> = ({ differs }) => (
  <section aria-labelledby="show-no-server-heading" data-testid="show-no-server">
    <h2 id="show-no-server-heading" className="ks-display text-[28px] font-black text-theme-text">
      Sign up by phone
    </h2>
    {differs === undefined ? (
      <p role="status" className="text-sm text-theme-warning">
        The server has not answered yet, so sign-up by phone, the phone remote and the stats are not
        ready. Still trying: they appear here when it answers. The queue on this screen works
        meanwhile.
      </p>
    ) : (
      <p role="status" className="text-sm text-theme-warning">
        The server holds another queue for this room, last saved at {songTime(differs / 1000)}, and
        this screen has changes of its own. Neither is written over the other: this screen keeps its
        queue, without sign-up by phone or the phone remote. Reload the page to use the
        server&rsquo;s queue instead.
      </p>
    )}
  </section>
);
