/**
 * Whose song it is: who may rename or delete a song.
 *
 * A song is its maker's (the nickname it was made under) and the server owner's (a browser
 * that has unlocked Server settings). The demo song is nobody's, so anybody may remove it.
 * The server holds every request to the same rule (`backend/services/song_owner.py`); here
 * it decides which controls a song shows. A song with no maker is "Friend"'s, the nickname
 * of a studio that asks for none, so there every song is everybody's.
 */

import { getAdminToken } from './adminSession';
import { DEMO_SONG_ID } from './demoSong';

export const DEFAULT_NICKNAME = 'Friend';

interface MadeSong {
  id?: string;
  created_by?: string | null;
}

const clean = (name: string | null | undefined) =>
  (name ?? '').split(/\s+/).filter(Boolean).join(' ');

/** The nickname a song was made under, as it was given. */
export function songMaker(song: MadeSong): string {
  return clean(song.created_by) || DEFAULT_NICKNAME;
}

/** Whether this nickname made the song, whatever its capitals. */
export function isSongMaker(song: MadeSong, user: string): boolean {
  return songMaker(song).toLowerCase() === (clean(user) || DEFAULT_NICKNAME).toLowerCase();
}

/** Whether this browser holds the server owner's unlock. */
export function isOwnerBrowser(): boolean {
  return getAdminToken() !== '';
}

/** Whether this nickname, in this browser, may rename or delete the song. */
export function canChangeSong(song: MadeSong, user: string): boolean {
  return song.id === DEMO_SONG_ID || isSongMaker(song, user) || isOwnerBrowser();
}
