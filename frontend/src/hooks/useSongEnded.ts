/**
 * What a show's host screen does when a song leaves the stage.
 *
 * Most songs end by themselves. The "Now singing" panel then gives way to "Up next", and
 * the button the keyboard was on (Pause, Song is over) goes with it: the focus was left on
 * the page and nothing said the song was over. This moves the focus to the panel's new
 * heading when it was on a control that left, and answers a sentence for a status that is
 * always mounted: whose song ended, and who is next.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { billedName, type ShowEntry } from '../utils/showQueue';

export function useSongEnded(
  current: ShowEntry | null,
  next: ShowEntry | null,
  headingId: string
): string {
  const wasOn = useRef<ShowEntry | null>(current);
  const [said, setSaid] = useState('');
  useLayoutEffect(() => {
    const before = wasOn.current;
    wasOn.current = current;
    if (before && !current) {
      const focused = document.activeElement;
      if (!focused || focused === document.body || !focused.isConnected) {
        document.getElementById(headingId)?.focus({ preventScroll: true });
      }
      setSaid(
        `${billedName(before)}’s song has ended.${next ? ` Up next: ${billedName(next)}.` : ''}`
      );
    } else if (!before && current) {
      setSaid('');
    }
  }, [current, next, headingId]);
  return said;
}
