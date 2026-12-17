/**
 * The address of a song's chord and lyric sheet (`/?sheet=<song id>`), and of the song it
 * belongs to. Kept apart from what the page asks the server: the app's entry reads an address
 * to decide what to mount, and should load nothing else of the sheet to do it.
 */

import { agreeToLeave } from './agreedLeave';

export const SHEET_PARAM = 'sheet';

// A song's id is a video id, "<site>-<id>", "local_…", "demo-song" or "<album>-tNN"
const SONG_ID = /^[A-Za-z0-9_.-]{1,128}$/;

/** The song whose sheet an address asks for, or null. */
export function sheetSongId(search: string): string | null {
  const id = new URLSearchParams(search).get(SHEET_PARAM)?.trim() ?? '';
  return SONG_ID.test(id) ? id : null;
}

type Place = Pick<Location, 'pathname'>;

/** The address of a song's sheet, on this site. */
export function sheetUrl(songId: string, location: Place = window.location): string {
  return `${location.pathname}?${SHEET_PARAM}=${encodeURIComponent(songId)}`;
}

/** The address of the song in the studio: where the sheet's way back leads. */
export function songUrl(songId: string, location: Place = window.location): string {
  return `${location.pathname}?project=${encodeURIComponent(songId)}`;
}

/** The id of the palette command that opens the open song's sheet (asks about unsaved edits). */
export const OPEN_SHEET_COMMAND = 'sheet-open';

/**
 * Leaves the studio for a song's sheet, in this window (a page of its own, see `main.tsx`).
 * `agreed` is for a caller that has already asked about unsaved lyric edits and was told to
 * go: the browser then does not ask a second time.
 */
export function openSheet(songId: string, { agreed = false }: { agreed?: boolean } = {}): void {
  if (agreed) agreeToLeave();
  window.location.assign(sheetUrl(songId));
}
