/**
 * Whose show this is, asked once of a browser that has never run a show here and found one
 * kept on the server (`hooks/useShowNight`'s `whose`).
 *
 * "Run a show" used to open the main show for everybody: a friend hosting a night at home
 * landed in the owner's queue, with the owner's sign-up code, house music and history, and
 * "Start a new night" cleared what the owner had lined up. The same browser may as well be
 * the owner's second computer, so it is asked, not guessed. The lit choice is the one that
 * touches nothing of anybody else's: a show of one's own, in a room of its own
 * (`utils/showRoom.ownRoomName`). The answer is remembered, and "Run a show" opens that
 * show from then on.
 *
 * A page of its own like `ShowOneHost`, not a dialog: nothing of the show is on the screen
 * yet, and nothing here has told the server that this screen is a host.
 */

import React from 'react';
import { Button } from '../ui';
import type { KeptShow } from '../../hooks/useShowNight';

export interface ShowWhichShowProps {
  kept: KeptShow;
  /** Runs a show of this browser's own, in a room of its own. */
  onOwnShow: () => void;
  /** Carries on with the main show the server keeps. */
  onMainShow: () => void;
}

function lastRun(savedAt: number): string {
  if (!savedAt) return '';
  const day = new Date(savedAt).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return `, last run on ${day}`;
}

export const ShowWhichShow: React.FC<ShowWhichShowProps> = ({ kept, onOwnShow, onMainShow }) => (
  <main
    data-testid="show-which"
    className="flex min-h-screen flex-col items-start justify-center gap-5 bg-theme-bg px-4 py-10 font-theme-body text-theme-text sm:px-8"
  >
    <h1 className="ks-display text-balance text-[44px] font-black leading-[0.9] sm:text-[72px]">
      A show is kept here already
    </h1>
    <p data-testid="show-which-kept" className="max-w-xl text-lg text-theme-text">
      “{kept.title}”{lastRun(kept.savedAt)}:{' '}
      <span className="tabular-nums">
        {kept.waiting} waiting, {kept.sung} sung
      </span>
      .
    </p>
    <p className="max-w-xl text-lg text-theme-text-muted">
      That is this server’s main show, with its queue, its sign-up code, its house music and its
      history. Hosting a night of your own? Run a show of your own: it gets a queue, a code and a
      history of its own, and leaves the main show as it is.
    </p>
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="primary" size="lg" className="min-h-[44px]" onClick={onOwnShow}>
        Run a show of my own
      </Button>
      <Button variant="secondary" size="lg" className="min-h-[44px]" onClick={onMainShow}>
        Carry on with the main show
      </Button>
    </div>
    <p className="max-w-xl text-base text-theme-text-muted">
      You are asked this once. “Run a show” opens the same show next time.
    </p>
  </main>
);
