/**
 * Keeps the keyboard's place when a press removes the control that was pressed.
 *
 * A row's button that takes the row out of its list, or a button that swaps the panel it is
 * in for another, leaves the focus on nothing: the next Tab starts from the top of the
 * page, and a screen reader says nothing of what happened. A handler says where the focus
 * belongs after its press (`keep(() => element)`), and once the page has drawn the result
 * the focus goes there, but only if it was in fact lost: a press that left its control in
 * place keeps it. The page is not scrolled for it, so a press with a mouse moves nothing.
 */
import { useCallback, useLayoutEffect, useRef } from 'react';

/** How long after a press its result may take to be drawn (a song that loads first). */
export const FOCUS_KEPT_MS = 2000;

type Target = () => HTMLElement | null | undefined;

/** Whether the focus is on nothing: on the page itself, or on an element that has left it. */
function focusIsLost(): boolean {
  const focused = document.activeElement;
  return !focused || focused === document.body || !focused.isConnected;
}

export function useFocusKept(): (target: Target) => void {
  const wanted = useRef<{ target: Target; at: number } | null>(null);
  // After every draw: the press and its result are rarely the same one
  useLayoutEffect(() => {
    const want = wanted.current;
    if (!want) return;
    if (Date.now() - want.at > FOCUS_KEPT_MS) {
      wanted.current = null;
      return;
    }
    if (!focusIsLost()) return;
    const element = want.target();
    if (!element) return;
    wanted.current = null;
    element.focus({ preventScroll: true });
  });
  return useCallback((target: Target) => {
    wanted.current = { target, at: Date.now() };
  }, []);
}
