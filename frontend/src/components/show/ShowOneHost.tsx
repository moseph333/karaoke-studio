/**
 * What a second host screen shows: the show is being run from another tab of this browser
 * (`hooks/useShowHostLock`) or from another device (`hooks/useShowNight`). It has nothing of
 * the show on it, so nothing here can change the queue; "Run the show here" takes the show
 * over, and the other screen then shows this. A screen that only wants to steer the one that
 * is running it (the host's phone, at the bar) opens the remote instead (`utils/showRemote`).
 *
 * Taking the show from another device stops the song in the room, so it asks first, and
 * says what it stops when the server knows a song was on there (`OtherHost`). With a song
 * on, the lit choice is the remote: the one way to act from here that stops nothing.
 */

import React from 'react';
import { Button, InlineConfirm } from '../ui';
import { buttonBase, buttonSizes, buttonVariants, focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';
import type { OtherHost } from '../../hooks/useShowNight';
import { remotePath } from '../../utils/remoteLink';
import { newRoomName, roomUrl, showRoom } from '../../utils/showRoom';

export interface ShowOneHostProps {
  onTakeOver: () => void;
  /** Where the show is being run: another tab of this browser, or another device (the
   *  server said so, `hooks/useShowNight`). */
  where?: 'tab' | 'device';
  /** What the server says of the device that has the show; null while it has not said. */
  other?: OtherHost | null;
}

/** A host screen says it is there every few seconds: quiet for longer, it may be gone. */
const QUIET_SEC = 15;

function quietFor(seconds: number): string {
  if (seconds < 90) return 'about a minute';
  return `${Math.round(seconds / 60)} minutes`;
}

/** What is said of the other device, and what taking the show from it would do. */
function deviceWords(other: OtherHost | null): { about: string; question: string } {
  if (other?.playing && other.quiet >= QUIET_SEC) {
    return {
      about: `That screen has not answered for ${quietFor(other.quiet)}, and a song was on when it last did. If the song is still playing in the room, taking the show here stops it. If that computer is gone, run the show from this one: the queue comes with it.`,
      question: 'Take the show? A song that is still playing on the other screen stops.',
    };
  }
  if (other?.playing) {
    return {
      about:
        'A song is playing there now. One screen runs the show at a time: if this one takes it, the queue comes with it, the other screen steps aside and that song stops in the room.',
      question: 'Take the show? The song playing on the other screen stops.',
    };
  }
  return {
    about:
      'One screen runs the show at a time, so the queue has one host. Carry on there, or run the show from this one: the queue comes with it, and the other screen steps aside.',
    question: 'Take the show from the other screen? It steps aside, and the queue comes here.',
  };
}

const textLink = cn(
  'inline-flex min-h-[44px] items-center font-semibold text-theme-text underline underline-offset-4 mouse:min-h-[32px]',
  focusRing
);

export const ShowOneHost: React.FC<ShowOneHostProps> = ({
  onTakeOver,
  where = 'tab',
  other = null,
}) => {
  const device = where === 'device';
  const words = deviceWords(other);
  const songOn = device && other?.playing === true;
  const remote = remotePath(showRoom(), window.location);
  return (
    <main
      data-testid="show-elsewhere"
      className="flex min-h-screen flex-col items-start justify-center gap-5 bg-theme-bg px-4 py-10 font-theme-body text-theme-text sm:px-8"
    >
      <h1 className="ks-display text-balance text-[44px] font-black leading-[0.9] sm:text-[72px]">
        {device ? 'The show is running on another screen' : 'The show is open in another tab'}
      </h1>
      <p data-testid="show-elsewhere-about" className="max-w-xl text-lg text-theme-text-muted">
        {device
          ? words.about
          : 'One tab runs the show at a time, so the queue and the stage window have one host. Go back to that tab, or run the show from this one: the queue comes with it, and a song that is playing can be resumed.'}
      </p>
      {songOn && (
        // With a song on, steering it from here is the choice that stops nothing
        <a
          href={remote}
          data-testid="show-open-remote"
          className={cn(buttonBase, buttonVariants.primary, buttonSizes.lg, 'min-h-[44px]')}
        >
          Use this screen as a remote
        </a>
      )}
      {device ? (
        <InlineConfirm
          message={words.question}
          confirmLabel="Take the show"
          keepLabel="Leave it there"
          onConfirm={onTakeOver}
          renderTrigger={({ ref, onClick }) => (
            <Button
              ref={ref}
              variant={songOn ? 'secondary' : 'primary'}
              size="lg"
              className="min-h-[44px]"
              onClick={onClick}
            >
              Run the show here
            </Button>
          )}
        />
      ) : (
        <Button variant="primary" size="lg" className="min-h-[44px]" onClick={onTakeOver}>
          Run the show here
        </Button>
      )}
      {device && (
        // The host's phone: it asks the screen that plays the songs, and takes nothing over
        <p className="max-w-xl text-base text-theme-text-muted">
          {songOn ? (
            'As a remote, this screen starts songs, ends them and adds singers, and the songs keep playing where they are.'
          ) : (
            <>
              Only want to steer it from here?{' '}
              <a href={remote} data-testid="show-open-remote" className={textLink}>
                Use this screen as a remote
              </a>
              . The songs keep playing where they are; you start them, end them and add singers from
              this one.
            </>
          )}
        </p>
      )}
      {device && (
        // The way to run a show without touching the one that is on: somebody trying a song
        // out at home while the venue is open
        <p className="max-w-xl text-base text-theme-text-muted">
          Not the same show?{' '}
          <a
            href={roomUrl(newRoomName(), window.location)}
            data-testid="show-separate"
            className={textLink}
          >
            Run a separate show here
          </a>
          . It has a queue and a sign-up code of its own, and leaves the other one alone.
        </p>
      )}
    </main>
  );
};
