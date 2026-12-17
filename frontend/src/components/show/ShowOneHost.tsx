/**
 * What a second host screen shows: the show is being run from another tab of this browser
 * (`hooks/useShowHostLock`) or from another device (`hooks/useShowNight`). It has nothing of
 * the show on it, so nothing here can change the queue; "Run the show here" takes the show
 * over, and the other screen then shows this. A screen that only wants to steer the one that
 * is running it (the host's phone, at the bar) opens the remote instead (`utils/showRemote`).
 */

import React from 'react';
import { Button } from '../ui';
import { focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';
import { remotePath } from '../../utils/remoteLink';
import { newRoomName, roomUrl, showRoom } from '../../utils/showRoom';

export interface ShowOneHostProps {
  onTakeOver: () => void;
  /** Where the show is being run: another tab of this browser, or another device (the
   *  server said so, `hooks/useShowNight`). */
  where?: 'tab' | 'device';
}

export const ShowOneHost: React.FC<ShowOneHostProps> = ({ onTakeOver, where = 'tab' }) => (
  <main
    data-testid="show-elsewhere"
    className="flex min-h-screen flex-col items-start justify-center gap-5 bg-theme-bg px-4 py-10 font-theme-body text-theme-text sm:px-8"
  >
    <h1 className="ks-display text-balance text-[44px] font-black leading-[0.9] sm:text-[72px]">
      {where === 'device'
        ? 'The show is running on another screen'
        : 'The show is open in another tab'}
    </h1>
    <p className="max-w-xl text-lg text-theme-text-muted">
      {where === 'device'
        ? 'One screen runs the show at a time, so the queue has one host. Carry on there, or run the show from this one: the queue comes with it, and the other screen steps aside. A song that is playing there stops.'
        : 'One tab runs the show at a time, so the queue and the stage window have one host. Go back to that tab, or run the show from this one: the queue comes with it, and a song that is playing can be resumed.'}
    </p>
    <Button variant="primary" size="lg" className="min-h-[44px]" onClick={onTakeOver}>
      Run the show here
    </Button>
    {where === 'device' && (
      // The host's phone: it asks the screen that plays the songs, and takes nothing over
      <p className="max-w-xl text-base text-theme-text-muted">
        Only want to steer it from here?{' '}
        <a
          href={remotePath(showRoom(), window.location)}
          data-testid="show-open-remote"
          className={cn(
            'inline-flex min-h-[44px] items-center font-semibold text-theme-text underline underline-offset-4 mouse:min-h-[32px]',
            focusRing
          )}
        >
          Use this screen as a remote
        </a>
        . The songs keep playing where they are; you start them, end them and add singers from this
        one.
      </p>
    )}
    {where === 'device' && (
      // The way to run a show without touching the one that is on: somebody trying a song
      // out at home while the venue is open
      <p className="max-w-xl text-base text-theme-text-muted">
        Not the same show?{' '}
        <a
          href={roomUrl(newRoomName(), window.location)}
          data-testid="show-separate"
          className={cn(
            'inline-flex min-h-[44px] items-center font-semibold text-theme-text underline underline-offset-4 mouse:min-h-[32px]',
            focusRing
          )}
        >
          Run a separate show here
        </a>
        . It has a queue and a sign-up code of its own, and leaves the other one alone.
      </p>
    )}
  </main>
);
