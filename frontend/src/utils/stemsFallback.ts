/**
 * Why a song's stems were made with a simpler model than the one asked for, in plain words.
 * The server records the reason as it happened (`separation.fallback_reason`: each skipped
 * model with the engine's or the cloud's own message), which names settings and error
 * classes; this says what that means to somebody looking at the song.
 */

import type { SeparationPreset } from '../types';

export type FallbackCause = 'cloud' | 'not-set-up' | 'failed';

const CLOUD = /cloud gpu|modal/i;
const NOT_SET_UP = /not installed|not downloaded|credentials are missing/i;

/** What kept the better model from running: the cloud GPU, this server's setup, or a failure. */
export function fallbackCause(reason: string): FallbackCause {
  // A server that was never set up for the cloud says so in the same words every time
  if (NOT_SET_UP.test(reason)) return 'not-set-up';
  if (CLOUD.test(reason)) return 'cloud';
  return 'failed';
}

/** One or two sentences: why the stems fell back, and what making them again would do. */
export function fallbackInWords(reason: string, asked?: string | null): string {
  const again = asked ? `Make the stems again to get ${asked}.` : 'Make the stems again.';
  switch (fallbackCause(reason)) {
    case 'cloud':
      return `The cloud GPU did not take this song when it was made, so the server’s own model made the stems. That usually passes within minutes. ${again}`;
    case 'not-set-up':
      return 'The better models are not set up on this server, so its basic model made the stems. Making them again gives the same until the person who runs the server sets them up.';
    default:
      return `The better model failed on this song, so a simpler one made the stems. ${again}`;
  }
}

/** The quality the re-make dialog opens on: the one asked for, when the stems fell back. */
export function askedPreset(
  separation?: {
    requested?: SeparationPreset | 'custom' | null;
    fallback_reason?: string | null;
  } | null
): SeparationPreset | null {
  const asked = separation?.fallback_reason ? separation.requested : null;
  return asked && asked !== 'custom' ? asked : null;
}
