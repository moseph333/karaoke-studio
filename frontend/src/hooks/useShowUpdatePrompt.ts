/**
 * A show's host screen offers a reload onto a newer build, but only between songs.
 *
 * The host screen is opened before a night and often stays open for days, so it is the page
 * most likely to be running old code, and the one where a reload costs most: it plays the
 * song. So the offer waits while somebody is on stage, is taken down again when a song
 * starts before it was answered, and comes back when that song has ended. One the host
 * closed is not made again for the same build. A reload between songs loses nothing: the
 * night and its queue are kept by the server and by this browser, and the stage window
 * keeps the night's name up while the host screen is away.
 *
 * Returns what `useServedBuild` knows, which the host screen also needs for telling whether
 * its stage window is behind.
 */

import { useEffect, useRef } from 'react';
import { useToast } from './useToast';
import { useServedBuild, type ServedBuild } from './useUpdatePrompt';

export const SHOW_UPDATE_MESSAGE =
  'Karaoke Studio has been updated. Reload this screen to use the new version: ' +
  'the night and its queue are kept.';

export function useShowUpdatePrompt(onStage: boolean): ServedBuild {
  const builds = useServedBuild();
  const { newer } = builds;
  const { toasts, showToast, dismissToast } = useToast();
  /** The build the host has been told of, and not by an offer this hook took down again. */
  const told = useRef<string | null>(null);
  const toastId = useRef('');

  useEffect(() => {
    const up = toastId.current !== '' && toasts.some((toast) => toast.id === toastId.current);
    if (onStage) {
      if (up) {
        // Not answered before the song began: it is owed again once the song has ended
        dismissToast(toastId.current);
        toastId.current = '';
        told.current = null;
      }
      return;
    }
    if (!newer || newer === told.current) return;
    if (up) dismissToast(toastId.current); // an even newer build replaces the earlier offer
    told.current = newer;
    toastId.current = showToast(SHOW_UPDATE_MESSAGE, 'info', 0, {
      label: 'Reload',
      onClick: () => window.location.reload(),
    });
  }, [newer, onStage, toasts, showToast, dismissToast]);

  return builds;
}
