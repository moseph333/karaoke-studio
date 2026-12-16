/**
 * Asks before the page is left while something would be lost with it: the browser's own
 * "Leave site?" question, for a reload, a closed tab, the Back key or a swipe.
 *
 * The host screen uses it while a song is on stage: leaving the page stops the song in
 * front of the room. Only then, so the screen's own reload for a new version (never over a
 * song) and a sign-in are not caught. Browsers show the question only on a page somebody
 * has pressed something in, and phones mostly not at all; it is for the karaoke computer.
 *
 * Returns `allow`: call it before leaving on purpose (the page's own, asked-first way out),
 * so the browser does not ask a second time.
 */

import { useCallback, useEffect, useRef } from 'react';

export function useLeaveGuard(active: boolean): () => void {
  const allowed = useRef(false);
  useEffect(() => {
    if (!active) return;
    allowed.current = false;
    const ask = (event: BeforeUnloadEvent) => {
      if (allowed.current) return;
      event.preventDefault();
      // Chrome asks only when this is set as well
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [active]);
  return useCallback(() => {
    allowed.current = true;
  }, []);
}
