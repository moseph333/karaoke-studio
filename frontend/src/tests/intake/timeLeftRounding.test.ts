/**
 * How the processing screen writes the time left of a song: rounded so it does not change
 * every second, held so it does not flip at a boundary, and "Almost done" in place of 0:00.
 */

import { describe, expect, it } from 'vitest';
import { roundTimeLeft, settleTimeLeft, timeLeftLabel } from '../../utils/timeLeft';

describe('rounding the time left', () => {
  it('rounds to five seconds under a minute', () => {
    expect(roundTimeLeft(42)).toBe(40);
    expect(roundTimeLeft(43)).toBe(45);
    expect(roundTimeLeft(7)).toBe(5);
    expect(roundTimeLeft(59)).toBe(60);
  });

  it('rounds to fifteen seconds from a minute on', () => {
    expect(roundTimeLeft(60)).toBe(60);
    expect(roundTimeLeft(67)).toBe(60);
    expect(roundTimeLeft(68)).toBe(75);
    expect(roundTimeLeft(200)).toBe(195);
    expect(roundTimeLeft(1536)).toBe(1530);
  });

  it('never grows as the time left shrinks', () => {
    let last = Infinity;
    for (let seconds = 300; seconds >= -5; seconds -= 0.5) {
      const rounded = roundTimeLeft(seconds);
      expect(rounded).toBeLessThanOrEqual(last);
      last = rounded;
    }
    expect(last).toBe(0);
  });

  it('is zero for nothing left, less than nothing and what is no number', () => {
    expect(roundTimeLeft(0)).toBe(0);
    expect(roundTimeLeft(2)).toBe(0);
    expect(roundTimeLeft(-30)).toBe(0);
    expect(roundTimeLeft(Number.NaN)).toBe(0);
  });
});

describe('holding the figure on screen', () => {
  it('shows the rounded time when nothing is shown yet', () => {
    expect(settleTimeLeft(null, 42)).toBe(40);
  });

  it('does not flip when the estimate wavers around a boundary', () => {
    // 67 rounds to 1:00 and 68 to 1:15: an estimate moving between them stays put
    expect(settleTimeLeft(60, 68)).toBe(60);
    expect(settleTimeLeft(60, 67)).toBe(60);
    expect(settleTimeLeft(75, 67)).toBe(75);
    expect(settleTimeLeft(40, 43)).toBe(40);
    expect(settleTimeLeft(45, 42)).toBe(45);
  });

  it('moves once the time left is clearly past the figure', () => {
    expect(settleTimeLeft(60, 72)).toBe(75);
    expect(settleTimeLeft(75, 63)).toBe(60);
    expect(settleTimeLeft(60, 56)).toBe(55);
    expect(settleTimeLeft(40, 44)).toBe(45);
    expect(settleTimeLeft(60, 300)).toBe(300);
  });

  it('counts down through every figure, one step at a time', () => {
    const figures: number[] = [];
    let shown: number | null = null;
    for (let seconds = 100; seconds >= -3; seconds -= 1) {
      shown = settleTimeLeft(shown, seconds);
      if (figures[figures.length - 1] !== shown) figures.push(shown);
    }
    expect(figures).toEqual([105, 90, 75, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0]);
  });

  it('reaches zero when the countdown runs out', () => {
    expect(settleTimeLeft(5, 1)).toBe(0);
    expect(settleTimeLeft(5, -4)).toBe(0);
    expect(settleTimeLeft(0, -60)).toBe(0);
  });
});

describe('the words', () => {
  it('says about how long is left', () => {
    expect(timeLeftLabel(75)).toBe('About 1:15 left');
    expect(timeLeftLabel(5)).toBe('About 0:05 left');
    expect(timeLeftLabel(1530)).toBe('About 25:30 left');
  });

  it('says almost done in place of 0:00', () => {
    expect(timeLeftLabel(0)).toBe('Almost done');
  });
});
