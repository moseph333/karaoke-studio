/**
 * The host screen's clock: a deadline still fires when time moves, and a repeating
 * job catches up after a late tick.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterShowMs, everyShowMs } from '../../utils/showClock';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the host screen clock', () => {
  it('runs a deadline once the time has passed', () => {
    const ran = vi.fn();
    afterShowMs(3000, ran);
    vi.advanceTimersByTime(2999);
    expect(ran).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(ran).toHaveBeenCalledTimes(1);
  });

  it('catches up a repeating job after a late tick', () => {
    const ran = vi.fn();
    everyShowMs(1000, ran);
    vi.advanceTimersByTime(2500);
    expect(ran.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('runs what is due when the page becomes visible again', () => {
    const ran = vi.fn();
    afterShowMs(3000, ran);
    vi.advanceTimersByTime(3000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ran).toHaveBeenCalledTimes(1);
  });
});
