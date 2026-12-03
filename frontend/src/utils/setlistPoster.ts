/**
 * A setlist as a picture: who sang, where and when, and their songs in order, drawn in the
 * app's own look (black, off-white, the one yellow on the singer's name) on a canvas the
 * phone turns into a PNG to keep or share.
 *
 * Two halves. `planPoster` decides where every word goes and is plain arithmetic over a
 * `Measure` (how wide a text is in a face at a size), so it is tested without a canvas.
 * `drawPoster` loads the faces, measures with the canvas, plans and paints.
 *
 * The picture is 1080 wide and as tall as its songs need: square for a few songs, four
 * by five (what a phone's feed shows whole) for most nights, and nine by sixteen for a long
 * one. On each sheet the songs are set as large as fits. Past the smallest size on the
 * tallest sheet the last line says how many more there were.
 *
 * Only flat fills and text: no shadow, gradient or picture. A video's thumbnail comes from
 * another site, and a canvas that has drawn one cannot be saved.
 */

import type { SetlistLine } from './setlist';

export const POSTER_WIDTH = 1080;
/** The usual sheet, and the size the page keeps free for a picture not drawn yet. */
export const POSTER_HEIGHT = 1350;

export type PosterFace = 'display' | 'body';
/** The look's colours by what they are for; the painter reads them from the page. */
export type PosterColor = 'text' | 'muted' | 'accent' | 'hairline';

export interface PosterText {
  kind: 'text';
  text: string;
  /** The left end of the text, or its right end with `align: 'right'`. */
  x: number;
  /** The baseline. */
  y: number;
  size: number;
  face: PosterFace;
  weight: number;
  color: PosterColor;
  align?: 'right';
}

export interface PosterRule {
  kind: 'rule';
  x: number;
  y: number;
  width: number;
  height: number;
  color: PosterColor;
}

export type PosterMark = PosterText | PosterRule;

export interface PosterPlan {
  width: number;
  height: number;
  marks: PosterMark[];
  /** How many of the songs are drawn; fewer than were sung when they did not all fit. */
  shown: number;
  /** The size the songs were set at, as a share of the usual one. */
  scale: number;
}

export interface PosterInput {
  singer: string;
  /** The night's name, as the host gave it. */
  night: string;
  /** The day, in words. */
  day: string;
  songs: SetlistLine[];
  /** A small line at the foot: what made the picture. */
  credit?: string;
}

/** How wide `text` is in a face, at a weight and size. */
export type Measure = (text: string, face: PosterFace, weight: number, size: number) => number;

const MARGIN = 84;
const INNER = POSTER_WIDTH - 2 * MARGIN;
const RULE = 4;
const HAIRLINE = 2;
/** Condensed capitals stand on their baseline about this far down their line. */
const DISPLAY_ASCENT = 0.74;
const DISPLAY_LINE = 0.92;
const BODY_LINE = 1.3;
const BODY_ASCENT = 0.95;

const HERO_SIZES = [300, 260, 220, 190, 160, 136, 116];
/** The sizes the songs are tried at, the largest first. */
export const SONG_SCALES = [1.6, 1.35, 1.15, 1, 0.86, 0.74, 0.64, 0.56];
/** The sheets tried, the shortest first, each with the sizes its songs may be set at: a
 *  square sheet only where the songs need not shrink to be on it. */
export const POSTER_SHEETS: Array<{ height: number; scales: number[] }> = [
  { height: 1080, scales: SONG_SCALES.filter((scale) => scale >= 1) },
  { height: POSTER_HEIGHT, scales: SONG_SCALES },
  { height: 1920, scales: SONG_SCALES },
];
/** The line that says how many songs did not fit is never smaller than this. */
const MORE_SIZE = 28;
const ELLIPSIS = '…';

const upper = (text: string): string => text.toLocaleUpperCase();

/** `text` cut to fit `width`, ending in an ellipsis when it had to be. */
function fitted(
  text: string,
  width: number,
  measure: Measure,
  face: PosterFace,
  weight: number,
  size: number
): string {
  if (measure(text, face, weight, size) <= width) return text;
  const letters = [...text];
  while (letters.length > 1) {
    letters.pop();
    const cut = `${letters.join('').trimEnd()}${ELLIPSIS}`;
    if (measure(cut, face, weight, size) <= width) return cut;
  }
  return ELLIPSIS;
}

/** `text` on at most `lines` lines of `width`, broken between words; the last line is cut
 *  short when there is more. A word wider than a line is cut too. */
export function wrapped(
  text: string,
  width: number,
  lines: number,
  measure: Measure,
  face: PosterFace,
  weight: number,
  size: number
): string[] {
  const words = text.split(/\s+/u).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer, face, weight, size) <= width) {
      line = longer;
      continue;
    }
    if (out.length === lines - 1) {
      // The last line takes what is left, cut to fit
      const rest = [line, ...words.slice(index)].filter(Boolean).join(' ');
      out.push(fitted(rest, width, measure, face, weight, size));
      return out;
    }
    if (line) out.push(line);
    line = word;
    if (measure(line, face, weight, size) > width) {
      line = fitted(line, width, measure, face, weight, size);
    }
  }
  if (line) out.push(line);
  return out;
}

interface Block {
  marks: PosterMark[];
  height: number;
}

/** The head of the sheet: what it is, who sang, where and when. */
function head(input: PosterInput, measure: Measure): Block {
  const marks: PosterMark[] = [];
  let y = MARGIN;

  const label = 54;
  marks.push({
    kind: 'text',
    text: 'SETLIST',
    x: MARGIN,
    y: y + label * DISPLAY_ASCENT,
    size: label,
    face: 'display',
    weight: 800,
    color: 'muted',
  });
  y += label * DISPLAY_LINE + 8;

  // The singer's name, as large as fits on one line; a long one goes on two
  const name = upper(input.singer.trim() || 'Tonight');
  const smallest = HERO_SIZES[HERO_SIZES.length - 1];
  const size =
    HERO_SIZES.find((tried) => measure(name, 'display', 900, tried) <= INNER) ?? smallest;
  const lines =
    measure(name, 'display', 900, size) <= INNER
      ? [name]
      : wrapped(name, INNER, 2, measure, 'display', 900, size);
  for (const line of lines) {
    marks.push({
      kind: 'text',
      text: line,
      x: MARGIN,
      y: y + size * DISPLAY_ASCENT,
      size,
      face: 'display',
      weight: 900,
      color: 'accent',
    });
    y += size * DISPLAY_LINE;
  }
  y += 14;

  const night = 60;
  for (const line of wrapped(upper(input.night), INNER, 2, measure, 'display', 800, night)) {
    marks.push({
      kind: 'text',
      text: line,
      x: MARGIN,
      y: y + night * DISPLAY_ASCENT,
      size: night,
      face: 'display',
      weight: 800,
      color: 'text',
    });
    y += night * DISPLAY_LINE;
  }
  if (input.day) {
    const day = 34;
    y += 6;
    marks.push({
      kind: 'text',
      text: fitted(input.day, INNER, measure, 'body', 500, day),
      x: MARGIN,
      y: y + day * BODY_ASCENT,
      size: day,
      face: 'body',
      weight: 500,
      color: 'muted',
    });
    y += day * BODY_LINE;
  }
  y += 26;
  marks.push({ kind: 'rule', x: MARGIN, y, width: INNER, height: RULE, color: 'text' });
  y += RULE;
  return { marks, height: y };
}

/** One song's row at a scale, its marks placed from y = 0. */
function row(song: SetlistLine, place: number, scale: number, measure: Measure): Block {
  const marks: PosterMark[] = [];
  const size = Math.round(78 * scale);
  const small = Math.round(Math.max(24, 34 * scale));
  const pad = Math.round(20 * scale);
  const column = Math.round(Math.max(64, 92 * scale));
  const width = INNER - column;
  let y = pad;
  const lines = wrapped(upper(song.title), width, 2, measure, 'display', 800, size);
  marks.push({
    kind: 'text',
    text: String(place),
    x: MARGIN,
    y: y + size * DISPLAY_ASCENT,
    size,
    face: 'display',
    weight: 800,
    color: 'muted',
  });
  for (const line of lines) {
    marks.push({
      kind: 'text',
      text: line,
      x: MARGIN + column,
      y: y + size * DISPLAY_ASCENT,
      size,
      face: 'display',
      weight: 800,
      color: 'text',
    });
    y += size * DISPLAY_LINE;
  }
  if (song.artist) {
    marks.push({
      kind: 'text',
      text: fitted(song.artist, width, measure, 'body', 500, small),
      x: MARGIN + column,
      y: y + small * BODY_ASCENT,
      size: small,
      face: 'body',
      weight: 500,
      color: 'muted',
    });
    y += small * BODY_LINE;
  }
  return { marks, height: y + pad };
}

const moved = (mark: PosterMark, by: number): PosterMark => ({ ...mark, y: mark.y + by });

/** Where everything on the sheet goes, and how tall the sheet is. */
export function planPoster(input: PosterInput, measure: Measure): PosterPlan {
  const top = head(input, measure);
  const footSize = 30;
  const footRuleOf = (height: number): number => height - MARGIN - footSize * BODY_LINE - 22;

  const laid = (scale: number): Block[] =>
    input.songs.map((song, index) => row(song, index + 1, scale, measure));
  const tall = (rows: Block[]): number =>
    rows.reduce((sum, block) => sum + block.height, 0) + Math.max(0, rows.length - 1) * HAIRLINE;

  // The shortest sheet that holds the songs, at the largest size that fits on it
  const last = POSTER_SHEETS[POSTER_SHEETS.length - 1];
  let height = last.height;
  let scale = last.scales[last.scales.length - 1];
  let rows: Block[] | null = null;
  for (const sheet of POSTER_SHEETS) {
    const room = footRuleOf(sheet.height) - top.height;
    const fits = sheet.scales.find((tried) => tall(laid(tried)) <= room);
    if (fits !== undefined) {
      height = sheet.height;
      scale = fits;
      rows = laid(fits);
      break;
    }
  }
  rows ??= laid(scale);
  const footRule = footRuleOf(height);
  const room = footRule - top.height;

  // Past the smallest size on the tallest sheet: as many as fit, and a line for the rest
  const moreSize = Math.max(MORE_SIZE, Math.round(34 * scale));
  const more = moreSize * BODY_LINE + Math.round(20 * scale);
  let shown = rows.length;
  if (tall(rows) > room) {
    while (shown > 0 && tall(rows.slice(0, shown)) + more > room) shown -= 1;
  }

  const marks: PosterMark[] = [...top.marks];
  let y = top.height;
  rows.slice(0, shown).forEach((block, index) => {
    if (index > 0) {
      marks.push({ kind: 'rule', x: MARGIN, y, width: INNER, height: HAIRLINE, color: 'hairline' });
      y += HAIRLINE;
    }
    marks.push(...block.marks.map((mark) => moved(mark, y)));
    y += block.height;
  });
  if (shown < rows.length) {
    marks.push({
      kind: 'text',
      text: `and ${rows.length - shown} more`,
      x: MARGIN + Math.round(Math.max(64, 92 * scale)),
      y: y + Math.round(10 * scale) + moreSize * BODY_ASCENT,
      size: moreSize,
      face: 'body',
      weight: 500,
      color: 'muted',
    });
  }

  marks.push({ kind: 'rule', x: MARGIN, y: footRule, width: INNER, height: RULE, color: 'text' });
  const footY = footRule + RULE + 18 + footSize * BODY_ASCENT;
  const sung = input.songs.length;
  marks.push({
    kind: 'text',
    text: `${sung} ${sung === 1 ? 'song' : 'songs'}`,
    x: MARGIN,
    y: footY,
    size: footSize,
    face: 'body',
    weight: 600,
    color: 'muted',
  });
  if (input.credit) {
    marks.push({
      kind: 'text',
      text: input.credit,
      x: POSTER_WIDTH - MARGIN,
      y: footY,
      size: footSize,
      face: 'body',
      weight: 600,
      color: 'muted',
      align: 'right',
    });
  }
  return { width: POSTER_WIDTH, height, marks, shown, scale };
}

// --- On a canvas -----------------------------------------------------------------------------

const FACE_VARIABLE: Record<PosterFace, string> = {
  display: '--theme-font-display',
  body: '--theme-font-body',
};
const COLOR_VARIABLE: Record<PosterColor, string> = {
  text: '--theme-text',
  muted: '--theme-text-muted',
  accent: '--theme-accent',
  hairline: '--theme-border-subtle',
};

const token = (name: string, otherwise: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || otherwise;

/** A face at a weight and size, as a canvas takes a font: the page's own families. */
export function posterFont(face: PosterFace, weight: number, size: number): string {
  return `${weight} ${size}px ${token(FACE_VARIABLE[face], 'sans-serif')}`;
}

/** Fetches the faces the sheet is set in, for the letters it holds: the page loads a
 *  font file only when text that needs it is on screen, and a canvas does not count. */
async function loadFaces(input: PosterInput): Promise<void> {
  const fonts = document.fonts;
  if (!fonts?.load) return;
  const all = [input.singer, input.night, input.day, input.credit ?? '', 'SETLIST 0123456789']
    .concat(input.songs.flatMap((song) => [song.title, song.artist]))
    .join(' ');
  const letters = `${all} ${upper(all)}`;
  const wanted: Array<[PosterFace, number]> = [
    ['display', 800],
    ['display', 900],
    ['body', 500],
    ['body', 600],
  ];
  // A face that does not arrive is drawn in the next of its family: the picture still is
  await Promise.all(
    wanted.map(([face, weight]) =>
      fonts.load(posterFont(face, weight, 40), letters).catch(() => undefined)
    )
  );
}

/** Paints a plan. */
export function paintPoster(ctx: CanvasRenderingContext2D, plan: PosterPlan): void {
  ctx.fillStyle = token('--theme-bg', 'black');
  ctx.fillRect(0, 0, plan.width, plan.height);
  ctx.textBaseline = 'alphabetic';
  for (const mark of plan.marks) {
    ctx.fillStyle = token(COLOR_VARIABLE[mark.color], 'white');
    if (mark.kind === 'rule') {
      ctx.fillRect(mark.x, mark.y, mark.width, mark.height);
      continue;
    }
    ctx.font = posterFont(mark.face, mark.weight, mark.size);
    ctx.textAlign = mark.align ?? 'left';
    ctx.fillText(mark.text, mark.x, mark.y);
  }
}

/** Draws the setlist on a canvas, which is given its sheet's size. Answers the plan it
 *  drew, or null where the browser gives no canvas to draw on, or where `wanted` says,
 *  once the faces are there, that another setlist is being drawn on it by now. */
export async function drawPoster(
  canvas: HTMLCanvasElement,
  input: PosterInput,
  wanted: () => boolean = () => true
): Promise<PosterPlan | null> {
  await loadFaces(input);
  if (!wanted()) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const measure: Measure = (text, face, weight, size) => {
    ctx.font = posterFont(face, weight, size);
    return ctx.measureText(text).width;
  };
  const plan = planPoster(input, measure);
  // Sizing a canvas clears it and its settings, so it is sized before anything is painted
  canvas.width = plan.width;
  canvas.height = plan.height;
  paintPoster(ctx, plan);
  return plan;
}

/** The canvas as a PNG file's bytes; null where the browser cannot make them. */
export function posterPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}
