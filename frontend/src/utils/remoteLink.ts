/**
 * The address of a show's remote (`/?remote=1`): the host's phone at the bar, which asks the
 * host screen on the karaoke computer to start songs and add singers (`utils/showRemote`).
 * Kept apart from that file, as `utils/joinLink` is from a guest's page: the app's entry
 * reads an address to decide what to mount, and should load nothing else of the remote.
 */

import { MAIN_ROOM, ROOM_PARAM } from './showRoom';

/** `/?remote=1` opens the remote instead of the app. */
export const REMOTE_PARAM = 'remote';

/** Whether this page was opened as a show's remote. */
export function isRemoteUrl(search: string): boolean {
  return new URLSearchParams(search).has(REMOTE_PARAM);
}

/** The remote of a room, as a link on this site. */
export function remotePath(room: string, location: Pick<Location, 'pathname'>): string {
  return room === MAIN_ROOM
    ? `${location.pathname}?${REMOTE_PARAM}=1`
    : `${location.pathname}?${REMOTE_PARAM}=1&${ROOM_PARAM}=${encodeURIComponent(room)}`;
}

/** The whole address of a room's remote: what the host screen's QR says. */
export function remoteUrl(room: string, location: Pick<Location, 'origin' | 'pathname'>): string {
  return `${location.origin}${remotePath(room, location)}`;
}
