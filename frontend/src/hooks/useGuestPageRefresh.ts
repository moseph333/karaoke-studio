/**
 * A guest's sign-up page moves to a newer build by itself.
 *
 * A guest scanned a code to sing a song; "Karaoke Studio has been updated" would mean
 * nothing to them, and their page keeps nothing a reload would lose (their name, their
 * phone's id and their songs in the line are in the browser's storage and on the server). So
 * the page reloads itself, at the one moment nobody is using it: when it is looked at again
 * after being away (the phone was locked, or in another app). A page that is being looked
 * at is never reloaded under the guest's thumb, and neither is one whose guest is in the
 * middle of something (`busy`: words typed, a song picked).
 *
 * One reload per build: if the page still runs the old build afterwards (a cache in between
 * kept serving it), it is left alone rather than reloaded again and again.
 */

import { useEffect, useRef } from 'react';
import { watchServedBuild } from '../utils/build';

/** The build this tab last reloaded for (sessionStorage). */
export const REFRESHED_FOR_KEY = 'karaoke-join-refreshed-for';
/** A newer build found this soon after the page was looked at again still reloads it. */
export const JUST_RETURNED_MS = 4000;

function triedAlready(build: string): boolean {
  try {
    return sessionStorage.getItem(REFRESHED_FOR_KEY) === build;
  } catch {
    return true; // No storage to remember the try in: never reload, rather than loop
  }
}

function rememberTry(build: string): boolean {
  try {
    sessionStorage.setItem(REFRESHED_FOR_KEY, build);
    return true;
  } catch {
    return false;
  }
}

export function useGuestPageRefresh(busy: boolean): void {
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    let newer: string | null = null;
    let returnedAt = -Infinity;

    const reload = () => {
      if (!newer || busyRef.current || triedAlready(newer)) return;
      if (rememberTry(newer)) window.location.reload();
    };
    const watch = watchServedBuild((served, running) => {
      newer = served === running ? null : served;
      // The reading that follows the page coming back takes a moment: still the same return
      if (Date.now() - returnedAt < JUST_RETURNED_MS) reload();
    });
    if (!watch) return;
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      returnedAt = Date.now();
      reload();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      watch.stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
