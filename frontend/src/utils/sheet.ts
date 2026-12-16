/**
 * A song's chord and lyric sheet as the server makes it (`GET /api/project/{id}/sheet`,
 * `backend/services/sheet.py`): the one model the sheet page draws and the text download
 * writes. Nothing here works a sheet out; it asks for one with the reader's options.
 */

import { apiFetch, readApiError } from '../api';
import type { ApiSchema } from '../apiSchema';

export type Sheet = ApiSchema<'SheetResponse'>;
export type SheetSection = ApiSchema<'SheetSection'>;
export type SheetLine = ApiSchema<'SheetLine'>;
export type SheetWord = ApiSchema<'SheetWord'>;
export type SheetChord = ApiSchema<'SheetChord'>;
export type SheetMode = Sheet['mode'];

export interface SheetOptions {
  /** How far the sheet is moved from the song's own key; null is the key set in Audio mix. */
  semitones: number | null;
  capo: number;
  mode: SheetMode;
}

export const DEFAULT_SHEET_OPTIONS: SheetOptions = { semitones: null, capo: 0, mode: 'plain' };

export const CAPO_MAX = 7;
export const SEMITONES_MAX = 12;

function query(options: SheetOptions): string {
  const params = new URLSearchParams();
  if (options.semitones !== null) params.set('semitones', String(options.semitones));
  if (options.capo) params.set('capo', String(options.capo));
  if (options.mode !== 'plain') params.set('chords', options.mode);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** The address of a song's sheet model with these options. */
export function sheetPath(songId: string, options: SheetOptions): string {
  return `/api/project/${encodeURIComponent(songId)}/sheet${query(options)}`;
}

/** The address of the same sheet as a plain-text download. */
export function sheetTextPath(songId: string, options: SheetOptions): string {
  return `/api/project/${encodeURIComponent(songId)}/export/chord-sheet${query(options)}`;
}

/** Why a sheet could not be had: `status` is the server's, 0 when it was not reached. */
export class SheetError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

/** A song's sheet with these options. Throws a SheetError. */
export async function fetchSheet(
  songId: string,
  options: SheetOptions,
  signal?: AbortSignal
): Promise<Sheet> {
  let res: Response;
  try {
    res = await apiFetch(sheetPath(songId, options), { signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new SheetError(err instanceof Error ? err.message : 'The server did not answer', 0);
  }
  if (!res.ok) {
    throw new SheetError(await readApiError(res, 'The sheet could not be opened'), res.status);
  }
  return (await res.json()) as Sheet;
}

/** What a capo's fret is called in the list: "No capo", "1st fret", "2nd fret"… */
export function fretName(fret: number): string {
  if (fret <= 0) return 'No capo';
  const ending = fret === 1 ? 'st' : fret === 2 ? 'nd' : fret === 3 ? 'rd' : 'th';
  return `${fret}${ending} fret`;
}

/** The name of an intro, a break or an outro on the sheet. */
export const PASSAGE_NAMES: Record<'intro' | 'break' | 'outro', string> = {
  intro: 'Intro',
  break: 'Break',
  outro: 'Outro',
};

/** Every word of a sheet in the order it is sung: what moving a chord by a word steps over. */
export function wordsInOrder(sheet: Sheet): SheetWord[] {
  return sheet.sections.flatMap((section) =>
    section.kind === 'lines' ? section.lines.flatMap((line) => line.words) : []
  );
}
