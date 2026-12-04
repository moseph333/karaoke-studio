/**
 * Achievements in the studio (`utils/achievements`, `utils/achievementLog`).
 *
 * `useAchievementState` is where a person stands, kept up to date as marks change in this
 * tab or another. `useAchievementNotices` says so when one is earned: one toast, with a
 * button that opens the list. Several earned at once (the library of somebody who has made
 * songs here for a year, read for the first time; a karaoke night hosted since the studio
 * was last open) are told in a single toast, never one each. A person who switched the
 * notices off is told nothing, and what they earn simply waits in the list.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from './useToast';
import { noticeText } from '../utils/achievements';
import {
  ACHIEVEMENTS_CHANGED_EVENT,
  ACHIEVEMENTS_KEY,
  achievementNotices,
  markTold,
  noteVisit,
  readAchievements,
  setAchievementNotices,
  type AchievementState,
} from '../utils/achievementLog';

const NOTICE_MS = 8000;

/** Calls `onChange` when achievements change, here or in another tab. */
function useAchievementChanges(onChange: () => void): void {
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === ACHIEVEMENTS_KEY) onChange();
    };
    window.addEventListener(ACHIEVEMENTS_CHANGED_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ACHIEVEMENTS_CHANGED_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [onChange]);
}

export interface UseAchievementStateReturn extends AchievementState {
  /** Whether a notice is shown as each one is earned. */
  notices: boolean;
  setNotices: (on: boolean) => void;
}

export function useAchievementState(user: string): UseAchievementStateReturn {
  const [state, setState] = useState(() => readAchievements(user));
  const [notices, setNoticesState] = useState(achievementNotices);
  const refresh = useCallback(() => {
    setState(readAchievements(user));
    setNoticesState(achievementNotices());
  }, [user]);
  // Another nickname: another record
  const [shownUser, setShownUser] = useState(user);
  if (shownUser !== user) {
    setShownUser(user);
    setState(readAchievements(user));
  }
  useAchievementChanges(refresh);
  return { ...state, notices, setNotices: setAchievementNotices };
}

export interface UseAchievementNoticesOptions {
  user: string;
  /** False while nobody is signed in: nothing is counted or said behind the gate. */
  enabled?: boolean;
  /** Opens the list of achievements, from a notice's button. */
  onSee: () => void;
}

export function useAchievementNotices({
  user,
  enabled = true,
  onSee,
}: UseAchievementNoticesOptions): void {
  const { toast } = useToast();
  const onSeeRef = useRef(onSee);
  useEffect(() => {
    onSeeRef.current = onSee;
  });

  const tell = useCallback(() => {
    if (!enabled) return;
    const { untold } = readAchievements(user);
    if (untold.length === 0) return;
    // Marked first: the toast must not be raised again by the change that marking makes
    markTold(untold, user);
    if (!achievementNotices()) return;
    const text = noticeText(untold);
    if (!text) return;
    toast.show(text, 'success', NOTICE_MS, {
      label: 'See achievements',
      onClick: () => onSeeRef.current(),
    });
  }, [enabled, user, toast]);

  useAchievementChanges(tell);

  // The day counts once the studio is open to somebody, and anything earned while it was
  // not (on a show's host screen) is said now
  useEffect(() => {
    if (!enabled) return;
    noteVisit(new Date(), user);
    tell();
  }, [enabled, user, tell]);
}
