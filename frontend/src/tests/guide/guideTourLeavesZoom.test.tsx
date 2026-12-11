/**
 * A tour holds the page still so the control it points at stays under its ring, but zooming
 * is the reader's: two fingers, Ctrl + wheel (a trackpad's pinch) and moving about a page
 * that is zoomed in are let through. Before, a tour on a phone could not be zoomed at all.
 */
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { loadDeferredScreens } from '../../deferredScreens';
import { GUIDE_SONG, mockGuideFetch } from '../helpers/guideFixtures';
import { resetTestViewport, setTestViewport } from '../helpers/responsiveTestUtils';

const finger = (id: number, target: Element) => ({
  identifier: id,
  target,
  clientX: 0,
  clientY: 0,
});
/** True when the page was allowed to answer the gesture (it was not cancelled). */
const moveFingers = (target: Element, count: number) =>
  fireEvent.touchMove(target, {
    touches: Array.from({ length: count }, (_, i) => finger(i, target)),
  });
const zoomTo = (scale: number | undefined) =>
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: scale === undefined ? undefined : { scale },
  });

beforeAll(() => loadDeferredScreens());

describe('a tour and zooming', () => {
  let page: HTMLElement;
  let note: HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    mockGuideFetch();
    setTestViewport(375, 812);
    window.history.pushState({}, '', `/?project=${GUIDE_SONG.id}`);
    render(<App />);
    page = await screen.findByRole('heading', { level: 1, name: GUIDE_SONG.title });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show me around' }));
    note = await screen.findByRole('dialog');
  });

  afterEach(() => {
    cleanup();
    zoomTo(undefined);
    resetTestViewport();
    vi.restoreAllMocks();
    window.history.pushState({}, '', '/');
  });

  it('still holds the page under one finger and under the wheel', () => {
    expect(moveFingers(page, 1)).toBe(false);
    expect(fireEvent.wheel(page, { deltaY: 100 })).toBe(false);
  });

  it('lets two fingers pinch', () => {
    expect(moveFingers(page, 2)).toBe(true);
  });

  it('lets Ctrl + wheel zoom, which is also how a trackpad pinches', () => {
    expect(fireEvent.wheel(page, { deltaY: -100, ctrlKey: true })).toBe(true);
  });

  it('lets one finger move about a page that is zoomed in', () => {
    zoomTo(2);
    expect(moveFingers(page, 1)).toBe(true);

    // Zoomed back out, the page is held again
    zoomTo(1);
    expect(moveFingers(page, 1)).toBe(false);
  });

  it('never held the note itself, which scrolls when it is long', () => {
    expect(moveFingers(note, 1)).toBe(true);
    expect(fireEvent.wheel(note, { deltaY: 100 })).toBe(true);
  });
});
