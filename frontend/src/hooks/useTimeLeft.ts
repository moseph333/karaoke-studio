/**
 * The time left of a song being made, as the figure the processing screen shows: the
 * server's seconds, less the seconds since they arrived, taken to the nearest few seconds
 * and held so the text does not flicker (`utils/timeLeft`). Null while the server has sent no estimate.
 */

import { useRef } from 'react';
import { settleTimeLeft } from '../utils/timeLeft';

export function useTimeLeft(seconds: number | null | undefined, since: number): number | null {
  // The figure on screen: what the next one is held against. Settling the same seconds
  // twice gives the same figure, so writing it while rendering is safe to repeat.
  const shown = useRef<number | null>(null);
  if (seconds === undefined || seconds === null) {
    shown.current = null;
    return null;
  }
  shown.current = settleTimeLeft(shown.current, seconds - since);
  return shown.current;
}
