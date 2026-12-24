/**
 * The host screen's side of the room's cheers (`utils/showCheers`): while a song is on
 * stage it asks the server every second or two for the cheers guests tapped on their phones
 * and hands each batch on (`onCheers`: the screen floats them up the stage window and
 * counts them for the singer).
 *
 * Asking is also what tells the phones that cheers are shown: a host screen that does not
 * ask (`on` is false: no song is on, sign-up by phone is closed, or the host turned cheers
 * off) leaves the phones without their shapes within a few seconds. A server that cannot be
 * reached, or one from before there were cheers, answers nothing, and nothing happens.
 */

import { useEffect, useRef } from 'react';
import { collectCheers } from '../utils/showNight';
import { cheerCount, type Cheers } from '../utils/showCheers';
import { everyShowMs } from '../utils/showClock';

/** How often the host screen asks: what a tap on a phone waits for, at most. */
export const CHEERS_POLL_MS = 1500;

export interface UseShowCheersOptions {
  /** Cheers are collected now. */
  on: boolean;
  /** This screen's name as the night's host; without one there is no server to ask. */
  hostId: string | null;
  /** A batch of cheers that came in. */
  onCheers: (cheers: Cheers) => void;
}

export function useShowCheers({ on, hostId, onCheers }: UseShowCheersOptions): void {
  const onCheersRef = useRef(onCheers);
  onCheersRef.current = onCheers;

  useEffect(() => {
    if (!on || !hostId) return;
    let gone = false;
    let asking = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      try {
        const cheers = await collectCheers(hostId);
        if (!gone && cheers && cheerCount(cheers) > 0) onCheersRef.current(cheers);
      } finally {
        asking = false;
      }
    };
    void ask();
    const stop = everyShowMs(CHEERS_POLL_MS, () => void ask());
    return () => {
      gone = true;
      stop();
    };
  }, [on, hostId]);
}
