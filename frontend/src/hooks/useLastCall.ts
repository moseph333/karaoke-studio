/**
 * A night's last call, as the screen that shows it follows it: `lastCall` is the moment
 * sign-up stops taking new songs, by this computer's clock (`Date.now()`), or null while
 * the host has called none.
 *
 * `useLastCallPassed` says only whether that moment is behind, with one timer set for it:
 * the host screen asks it, and must not draw again every second for it. `useLastCallLeft`
 * counts the seconds down, once a second, for the one line that shows them.
 */

import { useEffect, useState } from 'react';
import { lastCallLeft } from '../utils/showNight';

/** The longest a browser's timer runs: a later moment is waited for in steps. */
const TIMER_MAX_MS = 2 ** 31 - 1;

/** Whether the last call's time is up. False while there is none. */
export function useLastCallPassed(lastCall: number | null): boolean {
  const [passed, setPassed] = useState(() => lastCall !== null && Date.now() >= lastCall);
  useEffect(() => {
    if (lastCall === null) {
      setPassed(false);
      return;
    }
    const left = lastCall - Date.now();
    setPassed(left <= 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setPassed(true), Math.min(left, TIMER_MAX_MS));
    return () => clearTimeout(timer);
  }, [lastCall]);
  return passed;
}

/** The seconds left of the last call, counted down once a second: 0 once its time is up,
 *  null while there is none. */
export function useLastCallLeft(lastCall: number | null): number | null {
  const [left, setLeft] = useState(() => lastCallLeft(lastCall));
  useEffect(() => {
    setLeft(lastCallLeft(lastCall));
    if (lastCall === null || Date.now() >= lastCall) return;
    // An interval, not an animation frame: the host screen is often behind another window
    const timer = setInterval(() => {
      const now = lastCallLeft(lastCall);
      setLeft(now);
      if (now === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [lastCall]);
  return left;
}
