/**
 * The time left of a song being made, as the processing screen writes it.
 *
 * The server sends seconds; shown to the second they would change on every update and jump
 * back and forth with the separation's own estimate. So the figure is rounded (to five
 * seconds under a minute, to fifteen above) and held: the figure on screen stays until the
 * time left has moved clearly past the halfway point to the next one, so an estimate that
 * wavers around a boundary does not flip the text.
 */

import { formatTimer } from './format';

const MINUTE = 60;
const STEP_UNDER_A_MINUTE = 5;
const STEP_ABOVE = 15;
// How far past a figure the time left must be before the figure changes, in steps. Half a
// step is plain rounding; more than that is the hold.
const HOLD = 0.75;

const stepAt = (seconds: number): number => (seconds < MINUTE ? STEP_UNDER_A_MINUTE : STEP_ABOVE);

/** Seconds rounded to the figure the screen shows; never below zero. */
export function roundTimeLeft(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  const step = stepAt(seconds);
  return Math.round(seconds / step) * step;
}

/**
 * The figure to show for `seconds` left when `shown` is on screen now: `shown` again while
 * the time left is still near it, else the rounded time. `shown` is null when nothing is
 * shown yet.
 */
export function settleTimeLeft(shown: number | null, seconds: number): number {
  const rounded = roundTimeLeft(seconds);
  if (shown === null || rounded === shown) return rounded;
  const step = stepAt(Math.min(shown, seconds));
  return Math.abs(seconds - shown) <= step * HOLD ? shown : rounded;
}

/** "About 1:15 left", or "Almost done" once there is nothing left to count. */
export function timeLeftLabel(shown: number): string {
  return shown <= 0 ? 'Almost done' : `About ${formatTimer(shown)} left`;
}
