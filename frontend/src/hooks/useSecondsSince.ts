/**
 * Whole seconds since `stamp` last changed, as this page saw it: for figures the server
 * sends now and then (the time left of a song, the time so far) that must keep moving
 * between its updates. A new stamp starts again from zero, in the same render, so a new
 * figure is never shown with the old one's seconds taken off.
 *
 * The page's own clock measures the time, from when the page got the figure: the server's
 * clock and the browser's need not agree.
 */

import { useEffect, useState } from 'react';

export function useSecondsSince(stamp: string, enabled = true): number {
  const [tick, setTick] = useState({ stamp, seconds: 0 });

  useEffect(() => {
    if (!enabled) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      setTick({ stamp, seconds: Math.floor((Date.now() - started) / 1000) });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stamp, enabled]);

  return enabled && tick.stamp === stamp ? tick.seconds : 0;
}
