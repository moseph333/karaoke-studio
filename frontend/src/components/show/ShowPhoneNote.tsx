/**
 * What a host who opened the host screen on a phone is told first: a show runs from a
 * computer with the TV as its second screen, and this phone is better as its remote.
 *
 * "Run a show" is on the first screen of a phone, so many hosts press it there. The host
 * screen that opens is built for a computer: a karaoke video plays in a stage window, which
 * on a phone is another tab that stops when it is left. Library songs do play here. Nothing
 * said so. A row of the page, shown unasked, so never a dialog; "Got it" puts it away for
 * this browser (`utils/showPhoneNote`).
 */

import React from 'react';
import { Button } from '../ui';
import { focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';
import { remotePath } from '../../utils/remoteLink';

export interface ShowPhoneNoteProps {
  room: string;
  onDismiss: () => void;
}

export const ShowPhoneNote: React.FC<ShowPhoneNoteProps> = ({ room, onDismiss }) => (
  <section
    aria-labelledby="show-phone-note-heading"
    data-testid="show-phone-note"
    className="flex flex-col gap-2 border-b-2 border-theme-border pb-4"
  >
    <h2 id="show-phone-note-heading" className="text-base font-semibold text-theme-text">
      A show runs from a computer
    </h2>
    <p className="text-base text-theme-text-muted">
      The computer plays the songs, with the TV as its second screen: karaoke videos need that.
      Library songs do play on this phone. For a night with a TV, open this address on the computer
      and steer it from here.
    </p>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <a
        href={remotePath(room, window.location)}
        className={cn(
          'inline-flex min-h-[44px] items-center font-semibold text-theme-text underline underline-offset-4',
          focusRing
        )}
      >
        Use this phone as the remote
      </a>
      <Button variant="ghost" className="min-h-[44px]" onClick={onDismiss}>
        Got it
      </Button>
    </div>
  </section>
);
