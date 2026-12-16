/**
 * Whether this browser's host screen has said that a show runs from a computer
 * (`show/ShowPhoneNote`), and what counts as a phone for it. Kept in the browser: a host
 * who runs library songs from a phone is told once.
 */

export const PHONE_NOTE_KEY = 'karaoke-show-phone-note';
/** A phone: a touch screen narrower than a tablet held upright. */
export const PHONE_SCREEN = '(pointer: coarse) and (max-width: 767px)';

export function phoneNoteWanted(): boolean {
  try {
    return localStorage.getItem(PHONE_NOTE_KEY) === null;
  } catch {
    return true;
  }
}

export function markPhoneNoteRead(): void {
  try {
    localStorage.setItem(PHONE_NOTE_KEY, '1');
  } catch {
    // Storage refused: the row stays away for this page only
  }
}
