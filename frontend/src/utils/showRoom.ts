/**
 * A show's room. A server can run more than one show, each with a night of its own: its
 * queue, its host, its sign-up code. A venue's host screen is in the room `main`
 * (`/?show=1`); a second show, such as somebody trying a song out at home while the venue
 * is open, runs in a room of its own (`/?show=1&room=NAME`) and touches nothing of the
 * venue's. What this browser keeps of a show is kept per room, too.
 *
 * Which room "Run a show" opens is this browser's: the one it ran a show in last
 * (`rememberedRoom`). A browser that never has is asked once, when the server already keeps
 * a main show somebody else made (`hooks/useShowNight`, `show/ShowWhichShow`), and one that
 * wants a show of its own gets a room named after its nickname (`ownRoomName`).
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

/** Whether the address names a room, the main one included: somebody was sent there. */
export function addressNamesRoom(search: string = window.location.search): boolean {
  return ROOM.test(new URLSearchParams(search).get(ROOM_PARAM)?.trim().toLowerCase() ?? '');
}

/** A name for a room nobody has used: short, and unlikely to be picked twice. */
export function newRoomName(): string {
  return `show-${Math.random().toString(36).slice(2, 8)}`;
}

/** The nickname nobody chose (`api.getAuthUser`): it names nobody's room. */
const NOBODY = 'friend';

/**
 * The room of somebody's own show, named after their nickname so that it reads in the
 * address and on the screen, and is the same room on their other computer. A nickname that
 * says nothing (nobody chose one, or it has no letter a room's name can hold) gets a name
 * nobody has used.
 */
export function ownRoomName(nickname: string): string {
  const name = nickname
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/, '');
  if (!name || name === NOBODY) return newRoomName();
  return name === MAIN_ROOM ? `${MAIN_ROOM}-show` : name;
}

export const SHOW_ROOM_STORAGE_KEY = 'karaoke-show-room';

/** The room this browser ran a show in last, or said it would; null when it never has. */
export function rememberedRoom(): string | null {
  try {
    const room = localStorage.getItem(SHOW_ROOM_STORAGE_KEY);
    return room !== null && ROOM.test(room) ? room : null;
  } catch {
    return null;
  }
}

export function rememberRoom(room: string): void {
  if (!ROOM.test(room)) return;
  try {
    localStorage.setItem(SHOW_ROOM_STORAGE_KEY, room);
  } catch {
    // "Run a show" then opens the main show, and may ask again
  }
}

/** The address of the host screen of a room. */
export function roomUrl(room: string, location: Pick<Location, 'pathname'>): string {
  return room === MAIN_ROOM
    ? `${location.pathname}?show=1`
    : `${location.pathname}?show=1&${ROOM_PARAM}=${encodeURIComponent(room)}`;
}
