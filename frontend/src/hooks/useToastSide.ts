/**
 * Which lower corner of a wide window the toasts take.
 *
 * They come up at the lower right, which on a show's host screen is over the column where
 * singers are added: a screen like that calls `useToastsAtStart` and gets them at the lower
 * left for as long as it is up. The provider (`useToast`) holds the side and gives its
 * setter through this context, which is apart from the toasts' own so that nothing draws
 * again for it.
 */
import { createContext, useContext, useEffect } from 'react';

import type { ToastSide } from '../components/Toast';

export const ToastSideContext = createContext<(side: ToastSide) => void>(() => undefined);

/** While the screen that calls this is up, toasts take the lower left of a wide window. */
export function useToastsAtStart(): void {
  const setSide = useContext(ToastSideContext);
  useEffect(() => {
    setSide('start');
    return () => setSide('end');
  }, [setSide]);
}
