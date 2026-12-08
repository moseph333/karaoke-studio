/**
 * Which build the server serves (`utils/build`, `useServedBuild`): read when the page is
 * looked at again and every few minutes, at once when asked, and what a show's host screen
 * makes of a stage window that says another build than its own.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useServedBuild, type ServedBuild } from '../../hooks/useUpdatePrompt';
import {
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_CHECK_MIN_GAP_MS,
  stageIsBehind,
  watchServedBuild,
} from '../../utils/build';
import {
  NEW_BUILD,
  OLD_BUILD,
  holdVisibility,
  leaveBuiltPage,
  releaseVisibility,
  runBuild,
  servedPage,
  setVisible,
} from '../helpers/builtPage';

let served = OLD_BUILD;
let down = false;
const fetchMock = vi.fn(async () => {
  if (down) throw new TypeError('Failed to fetch');
  return servedPage(served);
});

/** Lets a reading's fetch and text() settle. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
const wait = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers();
  served = OLD_BUILD;
  down = false;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  holdVisibility();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  leaveBuiltPage();
  releaseVisibility();
});

describe('watchServedBuild', () => {
  it('watches nothing on a page that has no build', () => {
    expect(watchServedBuild(() => {})).toBeNull();
  });

  it('tells what is served and what runs, each time it is read', async () => {
    runBuild(OLD_BUILD);
    const read = vi.fn();
    const watch = watchServedBuild(read);

    await wait(UPDATE_CHECK_INTERVAL_MS);
    served = NEW_BUILD;
    await wait(UPDATE_CHECK_INTERVAL_MS);

    expect(read.mock.calls).toEqual([
      [OLD_BUILD, OLD_BUILD],
      [NEW_BUILD, OLD_BUILD],
    ]);
    watch?.stop();
  });

  it('reads at once when asked, however lately it read', async () => {
    runBuild(OLD_BUILD);
    const read = vi.fn();
    const watch = watchServedBuild(read);
    setVisible(true);
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Coming back again so soon reads nothing; asking does
    await wait(UPDATE_CHECK_MIN_GAP_MS / 2);
    setVisible(true);
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    watch?.check();
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    watch?.stop();
  });

  it('reads nothing while the page is out of sight, asked or not', async () => {
    runBuild(OLD_BUILD);
    const watch = watchServedBuild(() => {});
    setVisible(false);

    watch?.check();
    await wait(UPDATE_CHECK_INTERVAL_MS);

    expect(fetchMock).not.toHaveBeenCalled();
    watch?.stop();
  });

  it('says nothing while the server cannot be read, and nothing after it stopped', async () => {
    runBuild(OLD_BUILD);
    const read = vi.fn();
    const watch = watchServedBuild(read);
    down = true;
    await wait(UPDATE_CHECK_INTERVAL_MS);
    expect(read).not.toHaveBeenCalled();

    down = false;
    watch?.stop();
    await wait(UPDATE_CHECK_INTERVAL_MS);

    expect(read).not.toHaveBeenCalled();
  });
});

describe('useServedBuild', () => {
  let seen: ServedBuild;
  function Probe() {
    seen = useServedBuild();
    return null;
  }

  it('knows nothing on a page that has no build', async () => {
    render(<Probe />);
    await wait(UPDATE_CHECK_INTERVAL_MS);

    expect(seen).toMatchObject({ running: null, served: null, newer: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says what is served, and that it is newer once it is', async () => {
    runBuild(OLD_BUILD);
    render(<Probe />);
    expect(seen).toMatchObject({ running: OLD_BUILD, served: null, newer: null });

    act(() => seen.check());
    await settle();
    expect(seen).toMatchObject({ running: OLD_BUILD, served: OLD_BUILD, newer: null });

    served = NEW_BUILD;
    act(() => seen.check());
    await settle();
    expect(seen).toMatchObject({ running: OLD_BUILD, served: NEW_BUILD, newer: NEW_BUILD });
  });
});

describe('stageIsBehind', () => {
  it('is said only once this screen is known to run what is served', () => {
    // Not read yet: two builds that differ do not say which is the old one
    expect(stageIsBehind(NEW_BUILD, null, OLD_BUILD)).toBe(false);
    expect(stageIsBehind(NEW_BUILD, NEW_BUILD, OLD_BUILD)).toBe(true);
  });

  it('is not said of a stage window newer than this screen', () => {
    expect(stageIsBehind(OLD_BUILD, NEW_BUILD, NEW_BUILD)).toBe(false);
  });

  it('is not said of the same build, of no stage window, or on a page with no build', () => {
    expect(stageIsBehind(NEW_BUILD, NEW_BUILD, NEW_BUILD)).toBe(false);
    expect(stageIsBehind(NEW_BUILD, NEW_BUILD, null)).toBe(false);
    expect(stageIsBehind(null, null, '')).toBe(false);
  });

  it('is said of a stage window that tells no build: it is from before builds were told', () => {
    expect(stageIsBehind(NEW_BUILD, NEW_BUILD, '')).toBe(true);
  });
});
