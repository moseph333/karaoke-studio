/**
 * The address to type on a printed sign-up slip (`components/join/SlipsSheet`): how large
 * its two parts are set so that they share the slip's one line. A slip is paper, laid out
 * in millimetres and points, and nothing measures text when it is printed, so the sizes are
 * reckoned from how many letters there are.
 */

/** A point of type, in millimetres: the slip is laid out in the paper's own measure. */
const PT = 0.3528;
/** How wide a slip is inside its margins. */
const SLIP_ROOM_MM = 85;
/** The code's letters are this wide on average, as a share of their size, with the space
 *  between them, and the rest of the address this wide: bold capitals and digits, and
 *  bold lower-case text. */
const CODE_LETTER = 0.7;
const PLACE_LETTER = 0.47;
/** The words before the address. */
export const SLIP_ADDRESS_SAYS = 'or type';
/** The room the code may take of the line, in millimetres, and the gap beside it. */
const CODE_ROOM_MM = 30;
export const SLIP_ADDRESS_GAP_MM = 2;
/** No part of the address is set under this many points. */
const SMALLEST_PT = 6.5;

/** The words before the address are left out where they would set it under this size. */
const SAYS_FROM_PT = 8;

/**
 * The sizes, in points, that put the address on one line of a slip: the code as large as
 * 15 pt while it keeps to about a third of the line, the place as large as 9.5 pt in what
 * is left. "or type" stands before the place while that leaves it 8 pt or more; a longer
 * place has the line to itself. Neither part goes under 6.5 pt; a place too long even for
 * that is the one thing that is broken over lines.
 */
export function slipAddressSizes(
  place: string,
  code: string
): { place: number; code: number; says: boolean; breaks: boolean } {
  const codeLetters = Math.max(1, code.length);
  const codeSize = Math.min(
    15,
    Math.max(SMALLEST_PT, CODE_ROOM_MM / (codeLetters * CODE_LETTER * PT))
  );
  const room = SLIP_ROOM_MM - code.length * CODE_LETTER * codeSize * PT - SLIP_ADDRESS_GAP_MM;
  const fitsFor = (letters: number) => room / (Math.max(1, letters) * PLACE_LETTER * PT);
  const says = fitsFor(place.length + SLIP_ADDRESS_SAYS.length + 1) >= SAYS_FROM_PT;
  const fits = fitsFor(place.length + (says ? SLIP_ADDRESS_SAYS.length + 1 : 0));
  const round = (size: number) => Math.round(size * 10) / 10;
  return {
    place: round(Math.min(9.5, Math.max(SMALLEST_PT, fits))),
    code: round(codeSize),
    says,
    breaks: fits < SMALLEST_PT,
  };
}
