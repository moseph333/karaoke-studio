/**
 * The applause meter: after a song, the stage window asks the room to make some noise and
 * shows how loud it is, measured by the microphone of the karaoke computer.
 *
 * The host screen listens for `LISTEN_MS` (`hooks/useShowApplause`), reading the microphone
 * every `SAMPLE_MS`. Each reading becomes a **level** from 0 to 1 (`levelOf`): how loud the
 * room is on a scale of decibels, between a murmur (`LEVEL_FLOOR_DB`) and a microphone that
 * can take no more (`LEVEL_CEIL_DB`), moved up or down by the host's sensitivity setting,
 * since no two microphones hear a room alike. What the meter shows rises at once and falls
 * slowly (`shownLevel`), as a meter's needle does.
 *
 * The **score** (`applauseScore`, 0 to 100) is the loudest the room stayed for
 * `SUSTAIN_MS`: a cheer that holds, not one clap or a knock on the microphone. A few words
 * go with it (`verdictOf`), and a score from `ENCORE_SCORE` up calls for an encore.
 *
 * The sound is measured in the page and goes nowhere: nothing is recorded or sent
 * (`utils/roomMic`). Whether the meter is on and how sensitive it is are the host's
 * choices, kept in this browser.
 */

import { roomKey } from './showRoom';

/** How long the room is listened to after a song. */
export const LISTEN_MS = 6000;
/** How long the score stays up before the next singer is called. */
export const VERDICT_MS = 5000;
/** Time between readings of the microphone. */
export const SAMPLE_MS = 50;

/** A room this quiet, in decibels below a full-scale signal, reads 0. */
export const LEVEL_FLOOR_DB = -50;
/** And one this loud reads 1. */
export const LEVEL_CEIL_DB = -8;

/** How loud a stretch of sound is: the root of its mean square. */
export function rmsOf(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/** The level, 0 to 1, of sound whose root mean square is `rms`; `sensitivity` (decibels)
 *  is added to what the microphone gives. */
export function levelOf(rms: number, sensitivity = 0): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  const decibels = 20 * Math.log10(rms) + (Number.isFinite(sensitivity) ? sensitivity : 0);
  const level = (decibels - LEVEL_FLOOR_DB) / (LEVEL_CEIL_DB - LEVEL_FLOOR_DB);
  return Math.min(1, Math.max(0, level));
}

/** How much the meter falls from one reading to the next: from full to nothing in about a
 *  second and a half. */
export const METER_FALL = 0.035;

/** What the meter shows for a new reading, given what it showed before: up at once, down
 *  slowly. */
export function shownLevel(before: number, level: number): number {
  return Math.max(level, before - METER_FALL, 0);
}

/** How long the room must hold a level for it to count. */
export const SUSTAIN_MS = 600;

/** The score of a round of applause, 0 to 100, from the levels read during it: the highest
 *  average over any `SUSTAIN_MS` of them. Fewer readings than that are averaged as they
 *  are. */
export function applauseScore(levels: number[], sampleMs: number = SAMPLE_MS): number {
  if (levels.length === 0) return 0;
  const span = Math.min(levels.length, Math.max(1, Math.round(SUSTAIN_MS / sampleMs)));
  let sum = 0;
  let best = 0;
  for (let i = 0; i < levels.length; i += 1) {
    sum += levels[i];
    if (i >= span) sum -= levels[i - span];
    if (i >= span - 1) best = Math.max(best, sum / span);
  }
  return Math.round(Math.min(1, Math.max(0, best)) * 100);
}

/** A score from here up calls for an encore. */
export const ENCORE_SCORE = 90;

/** What a score is worth, in a few words for the room. */
export function verdictOf(score: number): string {
  if (score >= ENCORE_SCORE) return 'Encore!';
  if (score >= 70) return 'The room went wild';
  if (score >= 50) return 'A big cheer';
  if (score >= 25) return 'Warm applause';
  return 'A polite clap';
}

/** How many blocks a meter is drawn with. */
export const METER_BLOCKS = 24;

/** How many of a meter's blocks are lit at `level` (0 to 1). */
export function litBlocks(level: number, blocks: number = METER_BLOCKS): number {
  if (!Number.isFinite(level)) return 0;
  return Math.min(blocks, Math.max(0, Math.round(level * blocks)));
}

// --- The host's choices -----------------------------------------------------------------------

export const SHOW_APPLAUSE_STORAGE_KEY = 'karaoke_show_applause_v1';
/** The sensitivity setting runs between these, in decibels, in steps of `SENSITIVITY_STEP`. */
export const SENSITIVITY_MIN = -24;
export const SENSITIVITY_MAX = 24;
export const SENSITIVITY_STEP = 3;

export interface ApplauseSettings {
  /** The room is measured after each song. Off until the host turns it on: it needs the
   *  microphone, which the browser asks about. */
  on: boolean;
  /** Decibels added to what the microphone gives. */
  sensitivity: number;
}

export const DEFAULT_APPLAUSE: ApplauseSettings = { on: false, sensitivity: 0 };

export function cleanSensitivity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const stepped = Math.round(value / SENSITIVITY_STEP) * SENSITIVITY_STEP;
  return Math.min(SENSITIVITY_MAX, Math.max(SENSITIVITY_MIN, stepped));
}

export function loadShowApplause(): ApplauseSettings {
  try {
    const raw = window.localStorage.getItem(roomKey(SHOW_APPLAUSE_STORAGE_KEY));
    const saved: unknown = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved !== 'object') return DEFAULT_APPLAUSE;
    const { on, sensitivity } = saved as { on?: unknown; sensitivity?: unknown };
    return { on: on === true, sensitivity: cleanSensitivity(sensitivity) };
  } catch {
    return DEFAULT_APPLAUSE;
  }
}

export function saveShowApplause(settings: ApplauseSettings): void {
  try {
    window.localStorage.setItem(roomKey(SHOW_APPLAUSE_STORAGE_KEY), JSON.stringify(settings));
  } catch {
    // Storage is full or blocked: the choices last until the page is reloaded
  }
}
