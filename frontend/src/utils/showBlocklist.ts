/**
 * A venue's do-not-play list: the artists and songs its show does not take
 * (`/api/show/blocklist`, a list per room).
 *
 * The host keeps the list on the host screen. The server holds guests to it: a phone is not
 * offered a karaoke video or a library song that matches, and cannot sign up or ask for
 * one. The host is told, not stopped: the host screen marks what matches (`blockedBy`) and
 * still takes it.
 *
 * The rule that decides a match is written twice, here and in
 * `backend/services/show_blocklist.py` (where it is described in full), from the same data
 * (`@shared/show_blocklist_rule.json`); both run `show_blocklist_cases.json`. In short: an
 * entry of one word must be a whole name in the title ("Queen" is not "Dancing Queen"), a
 * longer one is also found wherever the title has its words in a row, and capitals,
 * accents, apostrophes, dots and a leading "The" do not count. A song is looked for in the
 * title; an artist in the title and in the artist beside it.
 */

import rule from '@shared/show_blocklist_rule.json';
import { apiFetch, readApiError } from '../api';
import type { RequestBody } from '../apiSchema';

export type BlockKind = 'artist' | 'song';

export interface BlockEntry {
  id: string;
  kind: BlockKind;
  /** The artist or the song, as typed. */
  words: string;
  /** When it was added, in seconds since 1970. */
  added_at: number;
}

/** What a guest's search ran into: an entry without what only the host needs. */
export type BlockedNote = Pick<BlockEntry, 'kind' | 'words'>;

export const BLOCK_WORDS_MAX: number = rule.limits.words;
export const BLOCK_ENTRIES_MAX: number = rule.limits.entries;

// --- The rule ------------------------------------------------------------------------------

const REMOVED = new Set(Array.from(rule.removed));
const SPOKEN: Record<string, string> = rule.spoken;
const SEPARATORS = new Set(Array.from(rule.separators));
const CUTS: string[][] = rule.cut_at;
const BETWEEN_ARTISTS = new Set(rule.between_artists);
const VERSION_WORDS = new Set(rule.version_words);
const BREAK = '|';
const COMMA = ',';
const MARK = /\p{M}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Lower case, without accents, apostrophes or dots, and with "&", "+" and "$" as said. */
function plain(text: string): string[] {
  const out: string[] = [];
  for (const ch of text.toLowerCase().normalize('NFKD')) {
    if (REMOVED.has(ch) || MARK.test(ch)) continue;
    out.push(...Array.from(SPOKEN[ch] ?? ch));
  }
  return out;
}

/** The text's letters and digits with single marks between them: `|` where the title starts
 *  another part, a comma where it has one, a space for anything else. A hyphen inside a
 *  word ("Jay-Z") is a space; one that stands alone starts another part. */
function marked(text: string): string {
  const chars = plain(text);
  let out = '';
  chars.forEach((ch, index) => {
    if (LETTER_OR_DIGIT.test(ch)) out += ch;
    else if (SEPARATORS.has(ch)) out += BREAK;
    else if (ch === '-') {
      const inside =
        index > 0 &&
        index < chars.length - 1 &&
        LETTER_OR_DIGIT.test(chars[index - 1]) &&
        LETTER_OR_DIGIT.test(chars[index + 1]);
      out += inside ? ' ' : BREAK;
    } else if (ch === COMMA) out += COMMA;
    else out += ' ';
  });
  return out;
}

function wordsOf(text: string): string[] {
  return text.split(/\s+/u).filter(Boolean);
}

function allWords(text: string): string[] {
  return wordsOf(marked(text).split(BREAK).join(' ').split(COMMA).join(' '));
}

/** A part's words, divided where it says "by", "feat" or "style of". */
function cut(words: string[]): string[][] {
  const pieces: string[][] = [[]];
  let index = 0;
  while (index < words.length) {
    const at = index;
    const found = CUTS.find((phrase) => phrase.every((word, i) => words[at + i] === word));
    if (found) {
      pieces.push([]);
      index += found.length;
    } else {
      pieces[pieces.length - 1].push(words[index]);
      index += 1;
    }
  }
  return pieces.filter((piece) => piece.length > 0);
}

/** A part of a title as a name: without the version words at its ends (unless it is made
 *  of nothing else) and without a leading "the". */
function nameOf(words: string[]): string {
  let kept = [...words];
  while (kept.length > 0 && VERSION_WORDS.has(kept[0])) kept.shift();
  while (kept.length > 0 && VERSION_WORDS.has(kept[kept.length - 1])) kept.pop();
  if (kept.length === 0) kept = [...words];
  if (kept.length > 1 && kept[0] === 'the') kept = kept.slice(1);
  return kept.join(' ');
}

/** The whole names a title is made of. With `artists`, also each of several artists a part
 *  names together ("elton john and kiki dee", "future, drake"). */
function namesIn(text: string, artists: boolean): Set<string> {
  const names = new Set<string>();
  for (const part of marked(text).split(BREAK)) {
    for (const piece of cut(wordsOf(part.split(COMMA).join(' ')))) names.add(nameOf(piece));
    if (!artists) continue;
    for (const chunk of part.split(COMMA)) {
      for (const piece of cut(wordsOf(chunk))) {
        let one: string[] = [];
        for (const word of [...piece, null]) {
          if (word === null || BETWEEN_ARTISTS.has(word)) {
            if (one.length > 0) names.add(nameOf(one));
            one = [];
          } else one.push(word);
        }
      }
    }
  }
  names.delete('');
  return names;
}

/** An entry's words as they are compared: plain, and without a leading "the". Empty for
 *  words with no letter or digit in them, which match nothing. */
export function blockKeyWords(words: string): string[] {
  const all = allWords(words);
  return all.length > 1 && all[0] === 'the' ? all.slice(1) : all;
}

/** What a title and the artist beside it say, read once for every entry of a list. */
function read(title: string, artist: string): (kind: BlockKind, words: string) => boolean {
  const songNames = namesIn(title, false);
  const artistNames = new Set([...namesIn(title, true), ...namesIn(artist, true)]);
  const titleWords = ` ${allWords(title).join(' ')} `;
  const artistWords = ` ${allWords(artist).join(' ')} `;
  return (kind, words) => {
    const key = blockKeyWords(words);
    if (key.length === 0) return false;
    const name = key.join(' ');
    if ((kind === 'artist' ? artistNames : songNames).has(name)) return true;
    if (key.length < 2) return false;
    if (titleWords.includes(` ${name} `)) return true;
    return kind === 'artist' && artistWords.includes(` ${name} `);
  };
}

/** Whether an entry (`kind` and its `words`) is what this title, and the artist beside it,
 *  name. */
export function blockMatches(kind: BlockKind, words: string, title: string, artist = ''): boolean {
  return read(title, artist)(kind, words);
}

/** The first entry of a list that the title and artist match, or null. */
export function blockedBy<T extends BlockedNote>(
  entries: readonly T[],
  title: string,
  artist = ''
): T | null {
  if (entries.length === 0) return null;
  const has = read(title, artist);
  return entries.find((entry) => has(entry.kind, entry.words)) ?? null;
}

/** What the host screen says of a song the list names: "Do not play: Wagon Wheel". */
export function doNotPlayNote(entry: BlockedNote): string {
  return `Do not play: ${entry.words}`;
}

/** What a guest is told of something their search ran into. */
export function notTakenNote(entry: BlockedNote): string {
  return entry.kind === 'artist'
    ? `This venue does not take songs by ${entry.words}.`
    : `This venue does not take “${entry.words}”.`;
}

/** Typed words as an entry keeps them: one line, single spaces, cut to length. */
export function cleanBlockWords(words: string): string {
  return words.replace(/\s+/g, ' ').trim().slice(0, BLOCK_WORDS_MAX).trim();
}

// --- The list on the server ----------------------------------------------------------------

function asEntry(value: unknown): BlockEntry | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (raw.kind !== 'artist' && raw.kind !== 'song') return null;
  if (typeof raw.words !== 'string' || !raw.words.trim()) return null;
  return {
    id: raw.id,
    kind: raw.kind,
    words: raw.words,
    added_at: typeof raw.added_at === 'number' ? raw.added_at : 0,
  };
}

/** The entries in a response's body, or null when it is not a list of them. */
export function parseBlocklist(body: unknown): BlockEntry[] | null {
  const list = (body as { blocked?: unknown } | null)?.blocked;
  if (!Array.isArray(list)) return null;
  return list.map(asEntry).filter((entry): entry is BlockEntry => entry !== null);
}

/** What a guest's search ran into, from its answer; anything else in it is dropped. */
export function parseBlockedNotes(body: unknown): BlockedNote[] {
  const list = (body as { blocked?: unknown } | null)?.blocked;
  if (!Array.isArray(list)) return [];
  const notes: BlockedNote[] = [];
  for (const item of list as Array<Record<string, unknown> | null>) {
    if (!item || (item.kind !== 'artist' && item.kind !== 'song')) continue;
    if (typeof item.words !== 'string' || !item.words.trim()) continue;
    notes.push({ kind: item.kind, words: item.words });
  }
  return notes;
}

export type BlocklistResult =
  { ok: true; blocked: BlockEntry[]; entry?: BlockEntry } | { ok: false; error: string };

const UNREACHABLE = 'Could not reach the server. Try again in a moment.';

async function answer(response: Response, fallback: string): Promise<BlocklistResult> {
  if (!response.ok) return { ok: false, error: await readApiError(response, fallback) };
  const body: unknown = await response.json();
  const blocked = parseBlocklist(body);
  if (!blocked) return { ok: false, error: fallback };
  const entry = asEntry((body as { entry?: unknown } | null)?.entry) ?? undefined;
  return { ok: true, blocked, ...(entry ? { entry } : {}) };
}

/** The room's list, or null when the server did not give one. */
export async function fetchBlocklist(room: string): Promise<BlockEntry[] | null> {
  try {
    const response = await apiFetch(`/api/show/blocklist?room=${encodeURIComponent(room)}`);
    if (!response.ok) return null;
    return parseBlocklist(await response.json());
  } catch {
    return null;
  }
}

/** Puts an artist or a song on the room's list. */
export async function addToBlocklist(
  room: string,
  kind: BlockKind,
  words: string
): Promise<BlocklistResult> {
  try {
    const response = await apiFetch('/api/show/blocklist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room, kind, words: cleanBlockWords(words) } satisfies RequestBody<
        '/api/show/blocklist',
        'post'
      >),
    });
    return await answer(response, 'That could not be saved.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}

/** Takes an entry off the room's list. */
export async function removeFromBlocklist(room: string, id: string): Promise<BlocklistResult> {
  try {
    const response = await apiFetch(
      `/api/show/blocklist/${encodeURIComponent(id)}?room=${encodeURIComponent(room)}`,
      { method: 'DELETE' }
    );
    return await answer(response, 'That could not be removed.');
  } catch {
    return { ok: false, error: UNREACHABLE };
  }
}
