/**
 * Cheers from the room: the shapes guests tap on their phones while somebody sings, which
 * float up the edges of the stage window.
 *
 * A cheer has a kind and nothing else: a heart, a star, fire or a note (`CHEER_KINDS`, shared
 * with the server). The phone counts taps and sends them about once a second (`takeCheers`
 * is what one send carries); the host screen collects what has come in while a song is on
 * stage (`hooks/useShowCheers`), passes it to the stage window and counts it for the singer
 * (`utils/showCrowd`). The stage window draws a batch as a few pieces (`piecesOf`), each
 * placed by its number alone (`cheerPiece`): along the two edges, never across the middle,
 * where a karaoke video has its words.
 *
 * Whether the host screen collects at all is the host's choice, kept in this browser like
 * the count-in's (`loadShowCheers`). A phone learns of it from the line (`ShowLine.cheers`):
 * the server says cheers are shown only while a host screen is collecting them.
 */

import rules from '@shared/show_cheers.json';
import { roomKey } from './showRoom';

export type CheerKind = 'heart' | 'star' | 'fire' | 'note';

/** The kinds a phone offers, in the order it shows them. */
export const CHEER_KINDS = rules.kinds as CheerKind[];
/** The most one send carries; the server takes no more of one request. */
export const CHEERS_PER_SEND: number = rules.per_send;

/** How many of each kind; a kind nobody tapped is left out. */
export type Cheers = Partial<Record<CheerKind, number>>;

/** What each shape is called, on the button that sends it. */
export const CHEER_NAMES: Record<CheerKind, string> = {
  heart: 'Heart',
  star: 'Star',
  fire: 'Fire',
  note: 'Note',
};

/** Cheers as they came over the wire: whole counts above zero of the kinds there are. */
export function asCheers(raw: unknown): Cheers {
  const cheers: Cheers = {};
  if (!raw || typeof raw !== 'object') return cheers;
  for (const kind of CHEER_KINDS) {
    const count = (raw as Record<string, unknown>)[kind];
    if (typeof count === 'number' && Number.isFinite(count) && count >= 1) {
      cheers[kind] = Math.floor(count);
    }
  }
  return cheers;
}

export function cheerCount(cheers: Cheers): number {
  return CHEER_KINDS.reduce((sum, kind) => sum + (cheers[kind] ?? 0), 0);
}

export function addCheers(to: Cheers, more: Cheers): Cheers {
  const sum: Cheers = { ...to };
  for (const kind of CHEER_KINDS) {
    const count = (to[kind] ?? 0) + (more[kind] ?? 0);
    if (count > 0) sum[kind] = count;
  }
  return sum;
}

/** What a phone sends next of the taps waiting, and what waits for the send after: at most
 *  `most` in one send, the kinds taking turns so that none is left behind. */
export function takeCheers(
  waiting: Cheers,
  most: number = CHEERS_PER_SEND
): { send: Cheers; left: Cheers } {
  const send: Cheers = {};
  const left: Cheers = { ...asCheers(waiting) };
  let room = most;
  while (room > 0 && cheerCount(left) > 0) {
    for (const kind of CHEER_KINDS) {
      if (room <= 0) break;
      const have = left[kind] ?? 0;
      if (have <= 0) continue;
      send[kind] = (send[kind] ?? 0) + 1;
      if (have === 1) delete left[kind];
      else left[kind] = have - 1;
      room -= 1;
    }
  }
  return { send, left };
}

// --- On the stage window ----------------------------------------------------------------------

/** A batch is drawn as at most this many pieces: a room that taps a hundred times in a
 *  second fills the edges, not the screen. */
export const CHEER_PIECES_PER_BATCH = 14;
/** And this many are up at once: a batch that would go over is drawn short. */
export const CHEER_PIECES_MAX = 48;

/** The pieces a batch is drawn as: one for each cheer up to `most`, and for a bigger batch
 *  each kind in proportion (a kind that was tapped at all keeps one), the kinds mixed. */
export function piecesOf(cheers: Cheers, most: number = CHEER_PIECES_PER_BATCH): CheerKind[] {
  const total = cheerCount(cheers);
  if (total <= 0 || most <= 0) return [];
  const share = (kind: CheerKind): number => {
    const count = cheers[kind] ?? 0;
    if (count <= 0) return 0;
    return total <= most ? count : Math.max(1, Math.round((count * most) / total));
  };
  const left = new Map(CHEER_KINDS.map((kind) => [kind, share(kind)]));
  const pieces: CheerKind[] = [];
  while (pieces.length < most) {
    let drew = false;
    for (const kind of CHEER_KINDS) {
      const have = left.get(kind) ?? 0;
      if (have <= 0 || pieces.length >= most) continue;
      pieces.push(kind);
      left.set(kind, have - 1);
      drew = true;
    }
    if (!drew) break;
  }
  return pieces;
}

/** How wide each edge's strip is, in hundredths of the screen's width. */
export const CHEER_STRIP = 8;

export interface CheerPlace {
  /** Which edge the piece rises along. */
  side: 'left' | 'right';
  /** How far in from that edge, in hundredths of the screen's width. */
  inset: number;
  /** Its size, in hundredths of the screen's height. */
  size: number;
  /** How long it takes to rise, in seconds. */
  seconds: number;
  /** How long it waits first, in seconds: a batch does not leave in one line. */
  delay: number;
}

/** Where piece number `serial` rises, how big it is and how long it takes: the same for a
 *  number every time, and far from its neighbours' (multiples of primes). */
export function cheerPiece(serial: number): CheerPlace {
  const n = Math.max(0, Math.floor(serial));
  const size = 5 + ((n * 5) % 4);
  return {
    side: n % 2 === 0 ? 'right' : 'left',
    inset: 1 + ((n * 7) % (CHEER_STRIP - 5)),
    size,
    seconds: 3.2 + ((n * 3) % 5) * 0.35,
    delay: ((n * 11) % 9) * 0.12,
  };
}

// --- The host's choice ------------------------------------------------------------------------

export const SHOW_CHEERS_STORAGE_KEY = 'karaoke_show_cheers_v1';

/** Whether the host screen collects cheers and shows them: yes, until the host turns it off. */
export function loadShowCheers(): boolean {
  try {
    return window.localStorage.getItem(roomKey(SHOW_CHEERS_STORAGE_KEY)) !== 'off';
  } catch {
    return true;
  }
}

export function saveShowCheers(on: boolean): void {
  try {
    window.localStorage.setItem(roomKey(SHOW_CHEERS_STORAGE_KEY), on ? 'on' : 'off');
  } catch {
    // Storage is full or blocked: the choice lasts until the page is reloaded
  }
}
