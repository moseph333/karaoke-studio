/**
 * A guest's page and a newer build (`useGuestPageRefresh`): the page loads again by itself
 * when it is looked at again after being away, never under the guest's thumb, never in the
 * middle of picking a song, and once per build.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import {
  JUST_RETURNED_MS,
  REFRESHED_FOR_KEY,
  useGuestPageRefresh,
} from '../../hooks/useGuestPageRefresh';
import { UPDATE_CHECK_INTERVAL_MS, UPDATE_CHECK_MIN_GAP_MS } from '../../utils/build';
import {
  NEWER_BUILD,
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
/** When set, `GET /` answers only once the test lets it. */
let slow: (() => void) | null = null;
let held: Promise<void> | null = null;
const fetchMock = vi.fn(async () => {
  if (held) await held;
  return servedPage(served);
});

const reload = vi.fn();
const location = window.location;

function Page({ busy = false }: { busy?: boolean }) {
  useGuestPageRefresh(busy);
  return null;
}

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
/** The phone is locked for a while, then the page is looked at again. */
async function awayAndBack(ms = UPDATE_CHECK_MIN_GAP_MS + 1000) {
  setVisible(false);
  await wait(ms);
  setVisible(true);
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  served = OLD_BUILD;
  slow = null;
  held = null;
  reload.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  holdVisibility();
  runBuild(OLD_BUILD);
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...location, reload },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  leaveBuiltPage();
  releaseVisibility();
  Object.defineProperty(window, 'location', { configurable: true, value: location });
});

describe('a guest’s page on an updated server', () => {
  it('stays as it is while the server serves the build it runs', async () => {
    render(<Page />);

    await awayAndBack();

    expect(reload).not.toHaveBeenCalled();
  });

  it('loads again when it is looked at again', async () => {
    render(<Page />);
    served = NEW_BUILD;

    await awayAndBack();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(REFRESHED_FOR_KEY)).toBe(NEW_BUILD);
  });

  it('is not loaded again while the guest is looking at it', async () => {
    render(<Page />);
    served = NEW_BUILD;

    // The page reads the served build every few minutes, in sight all the while
    await wait(3 * UPDATE_CHECK_INTERVAL_MS);
    expect(reload).not.toHaveBeenCalled();

    // What it found waits for the next time the page comes back
    setVisible(false);
    setVisible(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('still loads again when the reading takes a moment after coming back', async () => {
    render(<Page />);
    served = NEW_BUILD;
    held = new Promise<void>((resolve) => {
      slow = resolve;
    });

    await awayAndBack();
    expect(reload).not.toHaveBeenCalled();
    await wait(JUST_RETURNED_MS / 2);
    slow?.();
    await settle();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves a guest alone who is in the middle of picking a song', async () => {
    const view = render(<Page busy />);
    served = NEW_BUILD;

    await awayAndBack();
    expect(reload).not.toHaveBeenCalled();

    // Signed up, or gave up: the next return loads the page again
    view.rerender(<Page />);
    await awayAndBack();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('tries once for a build, and again only for a newer one', async () => {
    render(<Page />);
    served = NEW_BUILD;
    await awayAndBack();
    expect(reload).toHaveBeenCalledTimes(1);

    // The reload did not help (something in between kept serving the old page)
    await awayAndBack();
    await awayAndBack();
    expect(reload).toHaveBeenCalledTimes(1);

    served = NEWER_BUILD;
    await awayAndBack();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does nothing on a page that has no build', async () => {
    leaveBuiltPage();
    render(<Page />);
    served = NEW_BUILD;

    await awayAndBack();

    expect(reload).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
