/**
 * What a guest's phone shows before the sign-up page is there, and when it never arrives.
 * The page itself is a chunk of its own, fetched after the entry script: on a venue's wifi
 * that can take a while, and can fail.
 *
 * - `JoinOpening` stands in while the chunk loads, where the page's head will be, so the
 *   guest sees that something is coming and not a black screen.
 * - `JoinDidNotOpen` stands in when the chunk did not load or the page broke: one plain
 *   sentence and a button that loads the page again. The studio's own error screen speaks
 *   of the studio and shows the error's text, which says nothing to somebody at a bar.
 *
 * Both are part of the entry script, so they import nothing but the button.
 */

import React from 'react';
import { Button } from '../ui/Button';

const PAGE =
  'mx-auto flex min-h-screen w-full max-w-xl flex-col gap-8 bg-theme-bg px-4 pb-8 pt-[calc(1.25rem+env(safe-area-inset-top,0px))] font-theme-body text-theme-text';

export const JoinOpening: React.FC = () => (
  <main className={PAGE} data-testid="join-opening">
    <header className="border-b-2 border-theme-border pb-4">
      <p className="text-sm font-semibold text-theme-text-muted">Sign up to sing</p>
      <h1 className="ks-display text-balance text-[44px] font-black leading-[0.9] text-theme-text">
        Karaoke night
      </h1>
    </header>
    <p role="status" className="text-lg text-theme-text">
      Opening the sign-up page…
    </p>
  </main>
);

export interface JoinDidNotOpenProps {
  /** Loads the page again. */
  onRetry: () => void;
}

export const JoinDidNotOpen: React.FC<JoinDidNotOpenProps> = ({ onRetry }) => (
  <main className={PAGE} data-testid="join-did-not-open">
    <div role="alert" className="space-y-3 border-b-2 border-theme-border pb-4">
      <h1 className="ks-display text-balance text-[44px] font-black leading-[0.9] text-theme-text">
        This page did not open
      </h1>
      <p className="text-lg text-theme-text">
        The connection may have dropped on the way. Try again, or scan the venue’s code once more.
      </p>
    </div>
    <Button variant="primary" className="min-h-[44px] self-start" onClick={onRetry}>
      Try again
    </Button>
  </main>
);
