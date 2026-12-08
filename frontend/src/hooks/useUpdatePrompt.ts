/**
 * Offers a reload once the server serves a newer build of the app.
 *
 * A self-updating server leaves open tabs running the code they loaded, so new frontend
 * features only arrive after a reload. `utils/build` reads which build the server serves
 * (when the tab becomes visible again and every few minutes while it is visible) and this
 * hook offers the reload in a toast that stays until it is answered. Reloading with unsaved
 * lyric edits still asks first, through the editor's beforeunload guard.
 *
 * Used by the studio and by a show's remote, where a reload loses nothing. A show's host
 * screen has a song to lose, so it offers its reload between songs
 * (`useShowUpdatePrompt`).
 *
 * The dev server and unit tests load no hashed entry script, so there the hook does nothing.
 */

import { useEffect, useRef, useState } from 'react';
import { entryScript, watchServedBuild, type BuildWatch } from '../utils/build';
import { useToast } from './useToast';

export {
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_CHECK_MIN_GAP_MS,
  entryScript,
  servedEntryScript,
} from '../utils/build';

export const UPDATE_PROMPT_MESSAGE =
  'Karaoke Studio has been updated. Reload to use the new version.';

export function useUpdatePrompt(): void {
  const { showToast, dismissToast } = useToast();

  useEffect(() => {
    let offered: string | null = null; // the newer build already offered, shown or dismissed
    let toastId = '';
    const watch = watchServedBuild((served, running) => {
      if (served === running || served === offered) return;
      offered = served;
      if (toastId) dismissToast(toastId); // an even newer build replaces the earlier offer
      toastId = showToast(UPDATE_PROMPT_MESSAGE, 'info', 0, {
        label: 'Reload',
        onClick: () => window.location.reload(),
      });
    });
    return () => watch?.stop();
  }, [showToast, dismissToast]);
}

export interface ServedBuild {
  /** The build this page runs; null on a page that has none (the dev server, tests). */
  running: string | null;
  /** The build the server serves, as last read; null until it was read. */
  served: string | null;
  /** The served build when it is not the one running: there is a newer version. */
  newer: string | null;
  /** Reads the served build now. */
  check: () => void;
}

/** This page's build and the one the server serves, kept up as `utils/build` reads it. */
export function useServedBuild(): ServedBuild {
  const [running] = useState(() => entryScript(document));
  const [served, setServed] = useState<string | null>(null);
  const watch = useRef<BuildWatch | null>(null);
  const [check] = useState(() => () => watch.current?.check());

  useEffect(() => {
    const started = watchServedBuild((read) => setServed(read));
    watch.current = started;
    return () => {
      started?.stop();
      watch.current = null;
    };
  }, []);

  return { running, served, newer: served !== null && served !== running ? served : null, check };
}
