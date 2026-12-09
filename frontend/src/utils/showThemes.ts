/**
 * A karaoke night's themes: the occasions on the calendar (Lunar New Year to New Year's
 * Eve, and a birthday) and the ones for any night (Heartbreak Hotel, Campfire, Broadway,
 * Arcade, ...).
 *
 * A theme is the night's, picked on the host screen and saved with the night like its name.
 * It is worn by the show and nothing else: the host screen and a guest's sign-up page take
 * its colours, and the cards the stage window shows between singers are dressed in it (a row
 * of bulbs along the top and bottom, and pieces drifting behind the words: snow, confetti,
 * hearts, bats, stars, balloons, ...). The song on stage keeps its own look, and the studio
 * keeps its one.
 *
 * The themes are data the server reads too (backend/assets/shared/show_themes.json): the
 * colours a theme puts in place of the app's tokens, its bulbs' colours and its pieces.
 * Where each piece is and how it moves is worked out here from the theme's id alone, so a
 * card is drawn the same every time and on every screen.
 */

import spec from '@shared/show_themes.json';
import { roomKey } from './showRoom';

export type PieceShape =
  | 'snow'
  | 'confetti'
  | 'heart'
  | 'bat'
  | 'star'
  | 'coin'
  | 'bolt'
  | 'bubble'
  | 'balloon'
  | 'cat'
  | 'clover'
  | 'lantern'
  | 'leaf';
/** Down the card, up it, or across it. */
export type PieceMotion = 'fall' | 'rise' | 'cross';

/** A date on the calendar, or a mood that suits any night. */
export type ShowThemeKind = 'occasion' | 'mood';

export interface ShowTheme {
  id: string;
  name: string;
  kind: ShowThemeKind;
  /** The app's colour tokens the theme replaces (`bg`, `accent`, ...), as `#rrggbb`. */
  tokens: Record<string, string>;
  /** The colours of the bulbs along a card's edges, in order. */
  bulbs: string[];
  pieces: {
    shape: PieceShape;
    motion: PieceMotion;
    count: number;
    colors: string[];
    /** The smallest and largest piece's width, in hundredths of the card's short side. */
    size: [number, number];
    /** The quickest and slowest crossing of the card, in seconds. */
    seconds: [number, number];
  };
}

export const SHOW_THEMES: readonly ShowTheme[] = (spec as unknown as { themes: ShowTheme[] })
  .themes;
/** A night without a theme. */
export const NO_SHOW_THEME = '';
export const SHOW_THEME_STORAGE_KEY = 'karaoke_show_theme_v1';

/** The themes as the host is offered them: each kind under its heading, in the data's order. */
export const SHOW_THEME_GROUPS: readonly { label: string; themes: readonly ShowTheme[] }[] = (
  [
    ['occasion', 'Occasions'],
    ['mood', 'Any night'],
  ] as const
).map(([kind, label]) => ({ label, themes: SHOW_THEMES.filter((theme) => theme.kind === kind) }));

const BY_ID = new Map(SHOW_THEMES.map((theme) => [theme.id, theme]));

/** The theme an id names, or null for no theme and for anything that is not one. */
export function showTheme(id: unknown): ShowTheme | null {
  return typeof id === 'string' ? (BY_ID.get(id) ?? null) : null;
}

/** A theme's id as it is kept and sent: '' for anything that is not one. */
export function cleanShowTheme(id: unknown): string {
  return showTheme(id)?.id ?? NO_SHOW_THEME;
}

export function loadShowTheme(): string {
  try {
    return cleanShowTheme(window.localStorage.getItem(roomKey(SHOW_THEME_STORAGE_KEY)));
  } catch {
    return NO_SHOW_THEME;
  }
}

export function saveShowTheme(id: string): void {
  try {
    window.localStorage.setItem(roomKey(SHOW_THEME_STORAGE_KEY), cleanShowTheme(id));
  } catch {
    // Storage is full or blocked: the theme lasts as long as the page does
  }
}

const channels = (hex: string): string =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(' ');

/**
 * The theme's colours as the custom properties the app's tokens are read from: each as a
 * colour and as the channels Tailwind's opacity modifiers use. Set on an element, they hold
 * for everything inside it.
 */
export function themeVariables(theme: ShowTheme | null): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [token, color] of Object.entries(theme?.tokens ?? {})) {
    variables[`--theme-${token}`] = color;
    variables[`--theme-${token}-rgb`] = channels(color);
  }
  return variables;
}

// --- Bulbs ----------------------------------------------------------------------------------

/** How many bulbs a row along a card's edge has. */
export const BULBS_PER_ROW = 30;

/** The colours of a row's bulbs, the theme's colours taken in turn. */
export function themeBulbs(theme: ShowTheme, count = BULBS_PER_ROW): string[] {
  return Array.from({ length: count }, (_, index) => theme.bulbs[index % theme.bulbs.length]);
}

// --- Pieces ---------------------------------------------------------------------------------

/**
 * Each shape as rows of squares, like everything else the app draws: `X` is filled. How far
 * a piece turns on its way across the card, in degrees, is `spin` (0: it stays upright). A
 * shape that `faces` a side is drawn the other way round when it crosses the card towards
 * the other one, so a cat never walks backwards.
 */
export const PIECE_SHAPES: Record<PieceShape, { rows: string[]; spin: number; faces?: 'right' }> = {
  snow: { rows: ['X'], spin: 0 },
  confetti: { rows: ['XXXXX', 'XXXXX'], spin: 720 },
  heart: {
    rows: ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
    spin: 24,
  },
  bat: {
    rows: [
      '.......X.X.......',
      'XX.....XXX.....XX',
      'XXXX..XXXXX..XXXX',
      'XXXXXXXXXXXXXXXXX',
      'XXXXXXXXXXXXXXXXX',
      '.XXX.XXXXXXX.XXX.',
      '..X...XXXXX...X..',
      '.......X.X.......',
    ],
    spin: 0,
  },
  star: {
    rows: [
      '....X....',
      '....X....',
      '...XXX...',
      'XXXXXXXXX',
      '.XXXXXXX.',
      '..XXXXX..',
      '..XXXXX..',
      '.XXX.XXX.',
      '.XX...XX.',
    ],
    spin: 72,
  },
  coin: {
    rows: [
      '..XXXX..',
      '.XXXXXX.',
      'XXX..XXX',
      'XXX..XXX',
      'XXX..XXX',
      'XXX..XXX',
      '.XXXXXX.',
      '..XXXX..',
    ],
    spin: 0,
  },
  bolt: {
    rows: [
      '...XXX',
      '..XXX.',
      '.XXX..',
      'XXXXXX',
      '...XXX',
      '..XXX.',
      '.XXX..',
      '.XX...',
      '.X....',
    ],
    spin: 0,
  },
  bubble: {
    rows: ['..XXX..', '.X...X.', 'X.X...X', 'X.....X', 'X.....X', '.X...X.', '..XXX..'],
    spin: 0,
  },
  balloon: {
    rows: [
      '..XXX..',
      '.XXXXX.',
      'XXXXXXX',
      'XXXXXXX',
      'XXXXXXX',
      '.XXXXX.',
      '..XXX..',
      '...X...',
      '...X...',
      '..X....',
      '...X...',
    ],
    spin: 0,
  },
  cat: {
    rows: [
      '..........X.X',
      'X.........XXX',
      '.X........XXX',
      '.X........XX.',
      '.XXXXXXXXXXX.',
      '..XXXXXXXXXX.',
      '..XXXXXXXXXX.',
      '..X.X....X.X.',
      '..X.X....X.X.',
    ],
    spin: 0,
    faces: 'right',
  },
  clover: {
    rows: [
      '..XX.XX..',
      '..XXXXX..',
      '...XXX...',
      'XX..X..XX',
      'XXXXXXXXX',
      'XXXXXXXXX',
      'XX..X..XX',
      '....X....',
      '...XX....',
    ],
    spin: 40,
  },
  lantern: {
    rows: [
      '...XXX...',
      '.XXXXXXX.',
      'XXXXXXXXX',
      'XX.XXX.XX',
      'XXXXXXXXX',
      'XX.XXX.XX',
      'XXXXXXXXX',
      '.XXXXXXX.',
      '...XXX...',
      '....X....',
      '...XXX...',
    ],
    spin: 0,
  },
  leaf: {
    rows: [
      '.....X.....',
      '....XXX....',
      '.X..XXX..X.',
      '.XXXXXXXXX.',
      'XXXXXXXXXXX',
      '.XXXXXXXXX.',
      '..XXXXXXX..',
      '.XXXXXXXXX.',
      '.XX..X..XX.',
      '.....X.....',
      '.....X.....',
    ],
    spin: 50,
  },
};

/** A shape's squares as one SVG path, and the size of the grid it is drawn on. */
export function shapePath(shape: PieceShape): { path: string; width: number; height: number } {
  const { rows } = PIECE_SHAPES[shape];
  const cells: string[] = [];
  rows.forEach((row, y) => {
    // A run of filled squares is one rectangle
    for (const run of row.matchAll(/X+/g))
      cells.push(`M${run.index} ${y}h${run[0].length}v1H${run.index}z`);
  });
  return { path: cells.join(''), width: rows[0].length, height: rows.length };
}

export interface ThemePiece {
  color: string;
  /** The piece's width, in hundredths of the card's short side. */
  size: number;
  /** Where it rests when nothing moves, in hundredths of the card's width and height. */
  x: number;
  y: number;
  /** Where its way across the card starts and ends, in the same units. */
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** How long one crossing takes, and how far into it the piece is when the card opens. */
  seconds: number;
  startedAgo: number;
  /** How far it turns on the way, in degrees. */
  spin: number;
  /** Drawn the other way round: it faces one side and is going to the other. */
  mirrored: boolean;
}

/** How far outside the card a piece starts and ends, in hundredths of its side. */
const OUTSIDE = 12;

/** Numbers from 0 up to 1 that are the same every time for the same word (mulberry32). */
function steadyNumbers(word: string): () => number {
  let state = 0;
  for (let index = 0; index < word.length; index += 1) {
    state = (Math.imul(state, 31) + word.charCodeAt(index)) >>> 0;
  }
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** The theme's pieces: where each is and how it moves, the same every time. */
export function themePieces(theme: ShowTheme): ThemePiece[] {
  const { shape, motion, count, colors, size, seconds } = theme.pieces;
  const next = steadyNumbers(theme.id);
  const between = ([low, high]: [number, number]) => low + (high - low) * next();
  return Array.from({ length: count }, (_, index) => {
    const x = round(next() * 100);
    const y = round(next() * 100);
    // A little to the side on the way, so the pieces do not move as one sheet
    const sway = round((next() - 0.5) * 14);
    const duration = round(between(seconds));
    const turn = PIECE_SHAPES[shape].spin * (next() < 0.5 ? -1 : 1);
    let from: ThemePiece['from'];
    let to: ThemePiece['to'];
    let mirrored = false;
    if (motion === 'cross') {
      // Half of them come from each side, and none along the bottom, where the code is
      const height = round(4 + y * 0.7);
      const leftToRight = index % 2 === 0;
      from = { x: leftToRight ? -OUTSIDE : 100 + OUTSIDE, y: height };
      to = { x: leftToRight ? 100 + OUTSIDE : -OUTSIDE, y: round(height + sway) };
      mirrored = PIECE_SHAPES[shape].faces === 'right' && !leftToRight;
    } else {
      const top = { x, y: -OUTSIDE };
      const bottom = { x: round(x + sway), y: 100 + OUTSIDE };
      from = motion === 'fall' ? top : bottom;
      to = motion === 'fall' ? bottom : top;
    }
    return {
      color: colors[index % colors.length],
      size: round(between(size)),
      x,
      y: motion === 'cross' ? from.y : y,
      from,
      to,
      seconds: duration,
      startedAgo: round(next() * duration),
      spin: turn,
      mirrored,
    };
  });
}
