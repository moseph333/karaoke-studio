/**
 * Help shows where the keyboard is on every stop. Each tab's panel is a tab stop of its own
 * (so its text can be scrolled with the keys), and it used to take the focus without showing
 * it: Tab from the tab list seemed to go nowhere. The tabs sit in a list that scrolls
 * sideways, which cuts off a ring drawn outside them, so theirs is drawn inside.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { HelpModal } from '../../components/HelpModal';
import type { HelpTab } from '../../utils/guideActions';

const TABS: HelpTab[] = ['shortcuts', 'features', 'guide', 'fix'];
const has = (element: HTMLElement, name: string) => element.className.split(/\s+/).includes(name);

describe('focus in the Help dialog', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each(TABS)('rings the %s panel when the keyboard reaches it', (tab) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    render(<HelpModal isOpen onClose={vi.fn()} initialTab={tab} />);
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('tabindex', '0');
    expect(has(panel, 'focus-visible:ring-2')).toBe(true);
    expect(has(panel, 'focus-visible:ring-theme-focus')).toBe(true);
  });

  it('draws a tab’s ring inside the tab, where the scrolling list cannot cut it off', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    render(<HelpModal isOpen onClose={vi.fn()} />);
    expect(has(screen.getByRole('tablist'), 'overflow-x-auto')).toBe(true);
    for (const tab of screen.getAllByRole('tab')) {
      expect(has(tab, 'focus-visible:ring-2')).toBe(true);
      expect(has(tab, 'focus-visible:ring-inset')).toBe(true);
      expect(has(tab, 'focus-visible:ring-offset-0')).toBe(true);
      expect(has(tab, 'focus-visible:ring-offset-2')).toBe(false);
    }
  });
});
