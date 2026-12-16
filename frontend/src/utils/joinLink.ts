/**
 * The addresses of a guest's pages: signing up from a phone (`/?join=CODE`) and the sheet of
 * slips that carries the code (`/?slips=CODE`). Kept apart from `utils/showJoin`, which is
 * what those pages ask the server: the app's entry reads an address to decide what to mount,
 * and should load nothing else of a guest's page to do it.
 */

export const JOIN_PARAM = 'join';
/** Opens the printable sheet of sign-up slips for a code. */
export const SLIPS_PARAM = 'slips';

const CODE = /^[A-Za-z0-9]{4,16}$/;

/**
 * A code as somebody typed it, read as the venue wrote it: capitals, and without the spaces
 * or dashes people put in the middle of eight letters. Null when it is not a code at all.
 */
export function cleanJoinCode(typed: string): string | null {
  const code = typed.replace(/[\s-]/g, '');
  return CODE.test(code) ? code.toUpperCase() : null;
}

function codeIn(search: string, param: string): string | null {
  // A key typed with a capital ("?Join=") is the same key
  const wanted = param.toLowerCase();
  for (const [key, value] of new URLSearchParams(search)) {
    if (key.trim().toLowerCase() === wanted) return cleanJoinCode(value);
  }
  return null;
}

/** The code in a guest's address, or null. */
export const joinCode = (search: string): string | null => codeIn(search, JOIN_PARAM);

/** The code a sheet of slips is asked for, or null. */
export const slipsCode = (search: string): string | null => codeIn(search, SLIPS_PARAM);

type Place = Pick<Location, 'origin' | 'pathname'>;

/** The address a guest opens to sign up: what the QR says. */
export function joinUrl(code: string, location: Place): string {
  return `${location.origin}${location.pathname}?${JOIN_PARAM}=${encodeURIComponent(code)}`;
}

/** The address as people read it: without the scheme. */
export function joinUrlShown(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

/**
 * The address in the two parts it is typed in: the place, which ends where the code begins
 * (`karaoke.example.com/?join=`), and the venue's code. Shown apart, the place fits one line
 * and the code can be large: it is the part nobody can guess. An address that carries no
 * code is all place.
 */
export function joinUrlParts(url: string): { place: string; code: string } {
  const shown = joinUrlShown(url);
  const key = `${JOIN_PARAM}=`;
  const at = shown.lastIndexOf(key);
  if (at < 0) return { place: shown, code: '' };
  return { place: shown.slice(0, at + key.length), code: shown.slice(at + key.length) };
}

export function slipsUrl(code: string, location: Place): string {
  return `${location.origin}${location.pathname}?${SLIPS_PARAM}=${encodeURIComponent(code)}`;
}
