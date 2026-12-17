/**
 * A show's room. A server can run more than one show, each with a night of its own: its
 * queue, its host, its sign-up code. A venue's host screen is in the room `main`
 * (`/?show=1`); a second show, such as somebody trying a song out at home while the venue
 * is open, runs in a room of its own (`/?show=1&room=NAME`) and touches nothing of the
 * venue's. What this browser keeps of a show is kept per room, too.
 */

export const ROOM_PARAM = 'room';
export const MAIN_ROOM = 'main';
const ROOM = /^[a-z0-9-]{1,32}$/;

/** The room in the address, or `main`. */
export function showRoom(search: string = window.location.search): string {
  const room = new URLSearchParams(search).get(ROOM_PARAM)?.trim().toLowerCase() ?? '';
  return ROOM.test(room) ? room : MAIN_ROOM;
}

/** The name something of a show is kept under in this browser: its own in `main`, as it
 *  always was, and one per room elsewhere. */
export function roomKey(base: string, room: string = showRoom()): string {
  return room === MAIN_ROOM ? base : `${base}:${room}`;
}

/** A name for a room nobody has used: short, and unlikely to be picked twice. */
export function newRoomName(): string {
  return `show-${Math.random().toString(36).slice(2, 8)}`;
}

/** The address of the host screen of a room. */
export function roomUrl(room: string, location: Pick<Location, 'pathname'>): string {
  return room === MAIN_ROOM
    ? `${location.pathname}?show=1`
    : `${location.pathname}?show=1&${ROOM_PARAM}=${encodeURIComponent(room)}`;
}
