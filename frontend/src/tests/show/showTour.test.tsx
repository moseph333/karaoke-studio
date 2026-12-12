/**
 * The tour of the host screen: started from Help, it walks the screen's parts in order,
 * passes over a part this screen does not have (sign-up by phone, on a screen the server
 * does not keep), and every part it names is a control the host screen really renders.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowScreen } from '../../components/show/ShowScreen';
import { isModalActive } from '../../hooks/useKeyboardShortcuts';
import { ToastProvider } from '../../hooks/useToast';
import { anchorOnPage } from '../../utils/guideAnchors';
import { tourStops } from '../../utils/guideStops';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({}))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openHost() {
  render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>
  );
}

async function startTour(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Help' }));
  const help = screen.getByRole('dialog', { name: 'Running a show' });
  await user.click(within(help).getByRole('button', { name: 'Show me around' }));
  return screen.findByRole('dialog');
}

describe('the tour of the host screen', () => {
  it('names only controls the host screen renders', () => {
    openHost();
    for (const stop of tourStops('show')) {
      if (stop.optional) continue;
      expect(anchorOnPage(stop.anchors), `${stop.id}: ${stop.anchors}`).toBe(true);
    }
  });

  it('starts from Help, walks the parts in order and ends on Done', async () => {
    const user = userEvent.setup();
    openHost();
    // Sign-up by phone needs the server's copy of the night, which this screen has not
    const stops = tourStops('show').filter((stop) => anchorOnPage(stop.anchors));
    expect(stops.map((stop) => stop.id)).not.toContain('show-signup');
    expect(stops.map((stop) => stop.id)).toContain('show-stage-window');

    const tour = await startTour(user);
    expect(screen.queryByRole('dialog', { name: 'Running a show' })).toBeNull();
    expect(tour).toHaveAccessibleName('Your night');
    expect(isModalActive()).toBe(true);

    for (const [i, stop] of stops.entries()) {
      const current = screen.getByRole('dialog');
      expect(current).toHaveAccessibleName(stop.title);
      expect(within(current).getByText(`${i + 1} of ${stops.length}`)).toBeInTheDocument();
      const last = i === stops.length - 1;
      await user.click(within(current).getByRole('button', { name: last ? 'Done' : 'Next' }));
    }
    expect(screen.queryByTestId('guide-pointer')).toBeNull();
    expect(isModalActive()).toBe(false);
  });
});
