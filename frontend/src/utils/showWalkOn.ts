/**
 * A singer's walk-on: what the stage window makes of the moment the host starts their song.
 *
 * Two things. The **count-in**: when the host presses "Start the song" the stage window
 * shows the singer's name and counts 3, 2, 1, and the song starts when the count ends
 * (`WALK_ON_MS`; `hooks/useShowPlayer` holds the song back, the stage window only draws the
 * count). The host turns it off with a switch, kept in this browser like the queue's own
 * choices.
 *
 * And the **note**: what the room's history (`utils/showHistory`) says of the singer, in a
 * few words, on the card that calls them and the one that counts them in. It claims only
 * what the history can know:
 *
 * - a round number of songs sung in this room ("10th song here"), which the history counts;
 * - "First time here" for a name the history has never written down, and only once it holds
 *   a few earlier nights: a history that began last week knows nobody, and would call every
 *   regular new;
 * - "Welcome back" for somebody who has sung here on an earlier night and not yet tonight.
 *
 * Singers are matched by name alone, as the queue and the history match them.
 */

import { ordinal } from './format';
import { OLD_QUEUE_MS, singerKey } from './showQueue';
import { roomKey } from './showRoom';
import type { PastNight, PastSinger } from './showHistory';

/** How long the stage window counts a singer in before their song starts. */
export const WALK_ON_MS = 3000;

export const SHOW_WALK_ON_STORAGE_KEY = 'karaoke_show_walk_on_v1';

/** Whether the stage window counts singers in: yes, until the host turns it off. */
export function loadShowWalkOn(): boolean {
  try {
    return window.localStorage.getItem(roomKey(SHOW_WALK_ON_STORAGE_KEY)) !== 'off';
  } catch {
    return true;
  }
}

export function saveShowWalkOn(on: boolean): void {
  try {
    window.localStorage.setItem(roomKey(SHOW_WALK_ON_STORAGE_KEY), on ? 'on' : 'off');
  } catch {
    // Storage is full or blocked: the choice lasts until the page is reloaded
  }
}

/** The number a count-in shows with `left` milliseconds to go: 3, 2, 1, never 0. */
export function countAt(left: number): number {
  return Math.min(WALK_ON_MS / 1000, Math.max(1, Math.ceil(left / 1000)));
}

/** "First time here" is said only once the room's history holds this many earlier nights. */
export const FIRST_TIME_NIGHTS = 3;

/** The songs worth a word: a singer's 10th, 25th, 50th, 75th and every 50th after. */
export function isMilestone(song: number): boolean {
  return song === 10 || song === 25 || song === 75 || (song >= 50 && song % 50 === 0);
}

/**
 * What the room's history says of the singer about to sing, or null when it has nothing
 * worth saying. `singers` and `nights` are the history as the host screen last read it;
 * a history that could not be read is empty, and says nothing.
 */
export function singerNote(
  name: string,
  history: { singers: PastSinger[]; nights: PastNight[] },
  now: number = Date.now()
): string | null {
  const key = singerKey(name);
  if (!key) return null;
  // A night whose last song is this old is not tonight's (the server's own rule)
  const earlier = (at: number) => now - at * 1000 > OLD_QUEUE_MS;
  const known = history.singers.find((singer) => singerKey(singer.name) === key);
  if (!known || known.songs <= 0) {
    const nightsBefore = history.nights.filter((night) => earlier(night.endedAt)).length;
    return nightsBefore >= FIRST_TIME_NIGHTS ? 'First time here' : null;
  }
  const song = known.songs + 1;
  if (isMilestone(song)) return `${ordinal(song)} song here`;
  return known.lastAt > 0 && earlier(known.lastAt) ? 'Welcome back' : null;
}
