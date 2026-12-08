/**
 * A show's host screen and a newer build (`useShowUpdatePrompt`): the reload is offered
 * between songs and never over one.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider } from '../../hooks/useToast';
import { SHOW_UPDATE_MESSAGE, useShowUpdatePrompt } from '../../hooks/useShowUpdatePrompt';
import { UPDATE_CHECK_INTERVAL_MS } from '../../utils/build';
import {
  NEWER_BUILD,
  NEW_BUILD,
  OLD_BUILD,
  holdVisibility,
  leaveBuiltPage,
  releaseVisibility,
  runBuild,
  servedPage,
} from '../helpers/builtPage';

let served = OLD_BUILD;
const fetchMock = vi.fn(async () => servedPage(served));

function Host({ onStage }: { onStage: boolean }) {
  useShowUpdatePrompt(onStage);
  return null;
}

function openHost(onStage = false) {
  const view = render(
    <ToastProvider>
      <Host onStage={onStage} />
    </ToastProvider>
  );
  return (next: boolean) =>
    view.rerender(
      <ToastProvider>
        <Host onStage={next} />
      </ToastProvider>
    );
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
/** The host screen reads the served build again, as it does every few minutes. */
async function nextReading() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(UPDATE_CHECK_INTERVAL_MS);
  });
  await settle();
}
const offer = () => screen.queryByText(SHOW_UPDATE_MESSAGE);

beforeEach(() => {
  vi.useFakeTimers();
  served = OLD_BUILD;
  vi.stubGlobal('fetch', fetchMock);
  holdVisibility();
  runBuild(OLD_BUILD);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  leaveBuiltPage();
  releaseVisibility();
});

describe('a host screen on an updated server', () => {
  it('says nothing while the server serves the build it runs', async () => {
    openHost();

    await nextReading();

    expect(offer()).toBeNull();
  });

  it('offers a reload between songs, and says the night is kept', async () => {
    const reload = vi.fn();
    const location = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...location, reload },
    });
    try {
      openHost();
      served = NEW_BUILD;

      await nextReading();

      expect(offer()).toBeInTheDocument();
      expect(SHOW_UPDATE_MESSAGE).toContain('the night and its queue are kept');
      fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: location });
    }
  });

  it('waits for the song on stage to end', async () => {
    const stageIs = openHost(true);
    served = NEW_BUILD;

    await nextReading();
    expect(offer()).toBeNull();

    stageIs(false);
    expect(offer()).toBeInTheDocument();
  });

  it('takes an unanswered offer down when a song starts and makes it again after', async () => {
    const stageIs = openHost();
    served = NEW_BUILD;
    await nextReading();
    expect(offer()).toBeInTheDocument();

    stageIs(true);
    await settle();
    expect(offer()).toBeNull();

    stageIs(false);
    await settle();
    expect(offer()).toBeInTheDocument();
  });

  it('does not make an offer again that the host closed', async () => {
    const stageIs = openHost();
    served = NEW_BUILD;
    await nextReading();
    fireEvent.click(screen.getByRole('button', { name: /dismiss|close/i }));
    await settle();
    expect(offer()).toBeNull();

    stageIs(true);
    await settle();
    stageIs(false);
    await nextReading();

    expect(offer()).toBeNull();
  });

  it('offers again for a build newer still', async () => {
    openHost();
    served = NEW_BUILD;
    await nextReading();
    fireEvent.click(screen.getByRole('button', { name: /dismiss|close/i }));
    await settle();

    served = NEWER_BUILD;
    await nextReading();

    expect(screen.getAllByText(SHOW_UPDATE_MESSAGE)).toHaveLength(1);
  });
});
