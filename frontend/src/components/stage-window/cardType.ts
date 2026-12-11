/**
 * The measure of the stage window's cards.
 *
 * A card is read from across a room, on whatever screen the venue has, so nothing on it is a
 * fixed number of pixels: every size is in u, a hundredth of the height of the largest 16:9
 * frame the window holds (`cardUnit` sets it on a card's root). A 720p TV and a 4K one then
 * show the same card, a window narrower than 16:9 is never wider than 177.8 u, and a card
 * laid out to fit 100 u of height fits every window.
 *
 * Names are as long as people make them, and a card has no room to spare for one that runs
 * to three lines: `fitted` sizes a line of display type by how many letters it has, so it
 * keeps to the lines it is given.
 */

import type React from 'react';

/** Sets u for everything inside: 1% of the height of the 16:9 frame that fits the window. */
export const cardUnit = '[--u:min(1vh,0.5625vw)]';

/** A card's words: one centred column. */
export const cardWords =
  'flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-[calc(2.4*var(--u))] px-[calc(5*var(--u))] py-[calc(3*var(--u))] text-center';

/** A card that is words alone. */
export const card = `${cardUnit} ${cardWords} h-full`;

/** The small line over a card's name: the night, and what the card is for. */
export const cardLabel =
  'text-[length:calc(3.2*var(--u))] font-semibold leading-tight text-theme-text-muted';

/** A card's name: a singer, the night. Its size is `fitted`. */
export const cardName =
  'ks-display line-clamp-2 max-w-full text-balance font-black text-theme-text [overflow-wrap:anywhere]';

/** The line under the name: the song. */
export const cardLine =
  'line-clamp-2 max-w-full text-balance text-[length:calc(5*var(--u))] leading-tight text-theme-text [overflow-wrap:anywhere]';

/** A smaller line under those: the score to beat, the night's count. */
export const cardNote = 'text-[length:calc(4*var(--u))] leading-tight';

/** The width of a 16:9 frame in u: no narrower window is wider than this. */
const FRAME = 177.8;
/** What a card's column keeps clear on its two sides, with a little to spare. */
const MARGIN = 14;
/** The room the sign-up code takes on the right of a card that carries it. */
export const CODE_COLUMN = 44;

/** How wide a card's words may run, in u, beside the sign-up code or without it. */
export const wordsRoom = (coded: boolean): number => FRAME - MARGIN - (coded ? CODE_COLUMN : 0);

/** A capital of the display face is this wide on average, as a share of its size. The face
 *  is condensed: its widest letters (M, W) reach about 0.6 and most stay under 0.45. */
const LETTER = 0.5;

/**
 * The size of a line of display type, in u: `most` while the words fit `room` on `lines`
 * lines, smaller as they grow, and never under `least` (past that the line is cut short).
 */
export function fittedSize(
  text: string,
  { most, least, room, lines = 1 }: { most: number; least: number; room: number; lines?: number }
): number {
  const letters = Math.max(1, Array.from(text.trim()).length);
  const fits = (room * lines) / (letters * LETTER);
  return Math.round(Math.min(most, Math.max(least, fits)) * 10) / 10;
}

/** `fittedSize` as a style. */
export const fitted = (
  text: string,
  limits: { most: number; least: number; room: number; lines?: number }
): React.CSSProperties => ({ fontSize: `calc(${fittedSize(text, limits)} * var(--u))` });

/** A singer's name on a card: as big as the card allows on one line, two when it is long. */
export const nameFit = (name: string, coded = false): React.CSSProperties => {
  const room = wordsRoom(coded);
  const oneLine = fittedSize(name, { most: 18, least: 0, room });
  // A name that would be small on one line is set on two
  return oneLine >= 11
    ? fitted(name, { most: 18, least: 11, room })
    : fitted(name, { most: 11, least: 7, room, lines: 1.7 });
};
