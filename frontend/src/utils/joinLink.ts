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

function codeIn(search: string, param: string): string | null {
  const code = new URLSearchParams(search).get(param)?.trim() ?? '';
  return CODE.test(code) ? code.toUpperCase() : null;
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

export function slipsUrl(code: string, location: Place): string {
  return `${location.origin}${location.pathname}?${SLIPS_PARAM}=${encodeURIComponent(code)}`;
}
