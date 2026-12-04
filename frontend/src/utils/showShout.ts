/**
 * A show's shout-out: a line the host puts on the stage window's cards between songs
 * ("Happy birthday Sam!"), with confetti when the host asks for it.
 *
 * It is the host screen's own: kept in this browser, so a reload does not take it down, and
 * sent to the stage window with the card it is drawn on (`StageScene`'s `shout`). The
 * server never sees it. It stays up until the host takes it down or starts a new night.
 */

import type { StageShout } from './stageLink';
import { roomKey } from './showRoom';

export const SHOW_SHOUT_STORAGE_KEY = 'karaoke_show_shout_v1';
/** A line the room can read from the back: longer would have to be drawn small. */
export const SHOUT_MAX = 60;

export interface ShowShout {
  text: string;
  confetti: boolean;
}

export function cleanShout(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, SHOUT_MAX);
}

/** The shout-out kept in this browser, or null when none is up. */
export function loadShowShout(): ShowShout | null {
  try {
    const raw = window.localStorage.getItem(roomKey(SHOW_SHOUT_STORAGE_KEY));
    const saved: unknown = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved !== 'object') return null;
    const { text, confetti } = saved as { text?: unknown; confetti?: unknown };
    const cleaned = typeof text === 'string' ? cleanShout(text) : '';
    return cleaned ? { text: cleaned, confetti: confetti === true } : null;
  } catch {
    return null;
  }
}

export function saveShowShout(shout: ShowShout | null): void {
  try {
    const key = roomKey(SHOW_SHOUT_STORAGE_KEY);
    if (shout) window.localStorage.setItem(key, JSON.stringify(shout));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage is full or blocked: the shout-out lasts until the page is reloaded
  }
}

/** The shout-out as a card carries it: nothing for none, and `confetti` only when asked. */
export function stageShout(shout: ShowShout | null): { shout: StageShout } | Record<never, never> {
  if (!shout) return {};
  return { shout: { text: shout.text, ...(shout.confetti ? { confetti: true } : {}) } };
}
