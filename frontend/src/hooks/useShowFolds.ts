/**
 * Which of the host screen's folding sections are open (`components/show/ShowFold`), kept
 * in the browser so a venue's screen opens the way it was left. A section nobody has
 * opened yet is folded.
 */

import { useCallback, useMemo, useState } from 'react';
import type { FoldState } from '../components/show/ShowFold';

export const SHOW_FOLDS = [
  'house-songs',
  'walk-ups',
  'do-not-play',
  'requests',
  'remote',
  'past-nights',
  'most-sung',
] as const;
export type ShowFoldName = (typeof SHOW_FOLDS)[number];

export const SHOW_FOLDS_KEY = 'karaoke-show-folds';

type Open = Partial<Record<ShowFoldName, boolean>>;

export function loadShowFolds(): Open {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SHOW_FOLDS_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return {};
    const open: Open = {};
    for (const name of SHOW_FOLDS) {
      if ((raw as Record<string, unknown>)[name] === true) open[name] = true;
    }
    return open;
  } catch {
    return {};
  }
}

function saveShowFolds(open: Open): void {
  try {
    localStorage.setItem(SHOW_FOLDS_KEY, JSON.stringify(open));
  } catch {
    // Private browsing, or storage is full: the sections fold again next time
  }
}

/** The fold of each section, by name: `folds['walk-ups']` goes to its `ShowFold`. */
export function useShowFolds(): Record<ShowFoldName, FoldState> {
  const [open, setOpen] = useState(loadShowFolds);
  const toggle = useCallback((name: ShowFoldName, on: boolean) => {
    setOpen((current) => {
      const next = { ...current, [name]: on };
      saveShowFolds(next);
      return next;
    });
  }, []);
  return useMemo(() => {
    const folds = {} as Record<ShowFoldName, FoldState>;
    for (const name of SHOW_FOLDS) {
      folds[name] = { open: open[name] === true, onToggle: (on) => toggle(name, on) };
    }
    return folds;
  }, [open, toggle]);
}
