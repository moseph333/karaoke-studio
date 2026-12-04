/**
 * The count-in of a show (`utils/showWalkOn`) holds a song back three seconds whenever a
 * stage window is open, which is every test that plays a song beside one. A file that is
 * about something else calls `startSongsAtOnce()` before each test: the host's switch, off,
 * as this browser would keep it. The count has tests of its own (`showWalkOn.test.tsx`).
 */

import { SHOW_WALK_ON_STORAGE_KEY } from '../../utils/showWalkOn';

/** Turns the count-in off for the main room, as the host screen's switch does. */
export function startSongsAtOnce(): void {
  window.localStorage.setItem(SHOW_WALK_ON_STORAGE_KEY, 'off');
}
