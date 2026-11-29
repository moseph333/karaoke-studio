/**
 * Practice on a phone: its panel opens under the stage, which there sits below the song's
 * header and behind the player, so the stage is brought to the top of the screen. Side by
 * side, on a wider screen, the stage is already in view and the page stays where it is.
 */
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../App';
import { loadDeferredScreens } from '../../deferredScreens';
import { STAGE_SCROLL_MARGIN } from '../../components/studio/workspacePanels';
import { PRACTICE_SONG, mockPracticeFetch } from '../helpers/practiceFixtures';

beforeAll(() => loadDeferredScreens());

/** A screen that answers media queries the way one of this width would. */
function screenWidth(width: number, reducedMotion = false) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
    const min = /\(min-width:\s*(\d+)px\)/.exec(query);
    const matches = min
      ? width >= Number(min[1])
      : query.includes('prefers-reduced-motion')
        ? reducedMotion
        : false;
    return {
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList;
  });
}

async function openSong() {
  window.history.pushState({}, '', `/?project=${PRACTICE_SONG.id}`);
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: PRACTICE_SONG.title });
}

/** The elements script scrolled to, with what it asked for. */
function scrolls(spy: ReturnType<typeof vi.spyOn>) {
  return spy.mock.contexts.map((element, index) => ({
    id: (element as HTMLElement).id,
    options: spy.mock.calls[index][0] as ScrollIntoViewOptions,
  }));
}

describe('opening practice on a phone', () => {
  let scrollIntoView: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.clear();
    mockPracticeFetch();
    scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.pushState({}, '', '/');
  });

  it('brings the stage to the top of the screen, with the panel under it', async () => {
    screenWidth(390);
    await openSong();
    scrollIntoView.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Practice' }));

    await waitFor(() =>
      expect(scrolls(scrollIntoView)).toEqual([
        { id: 'workspace-panel-stage', options: { block: 'start', behavior: 'smooth' } },
      ])
    );
    expect(screen.getByTestId('practice-panel')).toBeInTheDocument();
  });

  it('stops the stage under the header and the tabs, not behind them', async () => {
    screenWidth(390);
    await openSong();

    // 6.5rem is the header and the tab list; a short screen pins only the tab list
    expect(STAGE_SCROLL_MARGIN.split(' ')).toEqual([
      'scroll-mt-[calc(6.5rem+env(safe-area-inset-top,0px))]',
      'short:scroll-mt-12',
    ]);
    const classes = screen.getByTestId('studio-panel-stage').className.split(/\s+/);
    for (const margin of STAGE_SCROLL_MARGIN.split(' ')) expect(classes).toContain(margin);
  });

  it('moves at once for someone who asked for less motion', async () => {
    screenWidth(390, true);
    await openSong();
    scrollIntoView.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Practice' }));

    await waitFor(() =>
      expect(scrolls(scrollIntoView)).toEqual([
        { id: 'workspace-panel-stage', options: { block: 'start', behavior: 'auto' } },
      ])
    );
  });

  it('leaves the page where it is when practice is closed again', async () => {
    screenWidth(390);
    await openSong();
    fireEvent.click(screen.getByRole('button', { name: 'Practice' }));
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    scrollIntoView.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Practice' }));
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does not move the page where the stage is beside the mix', async () => {
    screenWidth(1280);
    await openSong();
    scrollIntoView.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Practice' }));
    expect(screen.getByTestId('practice-panel')).toBeInTheDocument();
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));

    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
