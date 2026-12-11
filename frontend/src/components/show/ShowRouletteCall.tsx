/**
 * "Up next" for a singer the wheel drew a song for (`utils/showRoulette`): the host spins
 * the wheel for the room, and the song is told when it stops. Until then this screen does
 * not name the song either: the host is as often one of the singers. Once it is told the
 * host starts the song, or spins again for another one when the room will not have it.
 *
 * The wheel turns on the stage window and, small, here: a host without a second screen
 * still has a wheel to show.
 */

import React from 'react';
import { Dices, Play } from 'lucide-react';
import type { UseShowRoulette } from '../../hooks/useShowRoulette';
import { billedName, type ShowEntry } from '../../utils/showQueue';
import { ROULETTE_NAME, reelRows, rouletteSongLine } from '../../utils/showRoulette';
import { RouletteReel } from '../show-roulette/RouletteReel';
import { Button } from '../ui';

export interface ShowRouletteCallProps {
  /** The first singer waiting, whose song the wheel drew. */
  next: ShowEntry;
  roulette: UseShowRoulette;
  onStart: () => void;
}

export const ShowRouletteCall: React.FC<ShowRouletteCallProps> = ({ next, roulette, onStart }) => {
  const drawn = next.roulette;
  if (!drawn) return null;
  const spin = roulette.spin?.entryId === next.id ? roulette.spin : null;
  const spinning = spin !== null && !spin.landed;
  const told = drawn.shown && !spinning;
  const song = rouletteSongLine(drawn.song);
  return (
    <section
      aria-labelledby="show-now-heading"
      data-testid="show-roulette-call"
      className="flex flex-col gap-3"
    >
      <h2
        id="show-now-heading"
        tabIndex={-1}
        className="text-sm font-semibold uppercase tracking-wide text-theme-text-muted focus:outline-none"
      >
        Up next
      </h2>
      <p className="ks-display break-words text-[48px] font-black text-theme-text sm:text-[72px]">
        {billedName(next)}
      </p>
      {spin ? (
        <RouletteReel
          rows={reelRows(drawn)}
          spin={spin.n}
          landed={spin.landed}
          className="max-w-xl text-lg"
        />
      ) : (
        <p className="text-lg text-theme-text">{told ? song : ROULETTE_NAME}</p>
      )}
      <p role="status" className={spin ? 'sr-only' : 'text-sm text-theme-text-muted'}>
        {spinning
          ? 'The wheel is spinning'
          : told
            ? `The wheel stopped on ${song}`
            : 'Nobody has been told the song. Spin the wheel and the room finds out.'}
      </p>
      {roulette.error && (
        <p role="alert" className="text-sm text-theme-danger">
          {roulette.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {told ? (
          <>
            <Button
              variant="primary"
              size="lg"
              className="min-h-[44px]"
              leftIcon={<Play className="h-5 w-5" aria-hidden="true" />}
              disabled={roulette.drawing}
              onClick={onStart}
            >
              Start the song
            </Button>
            <Button
              variant="secondary"
              size="lg"
              className="min-h-[44px]"
              leftIcon={<Dices className="h-5 w-5" aria-hidden="true" />}
              loading={roulette.drawing}
              loadingLabel="Drawing another song"
              onClick={() => roulette.spinAgain(next)}
            >
              Spin again
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            size="lg"
            className="min-h-[44px]"
            leftIcon={<Dices className="h-5 w-5" aria-hidden="true" />}
            loading={spinning}
            loadingLabel="Spinning"
            onClick={() => roulette.spinFor(next)}
          >
            Spin the wheel
          </Button>
        )}
      </div>
    </section>
  );
};
