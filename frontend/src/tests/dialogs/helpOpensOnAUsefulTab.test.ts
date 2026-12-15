/**
 * Help's button opened on the keyboard shortcuts everywhere, a phone included, where there
 * are no keys to press and the other tabs start off the edge of the screen.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { helpOpeningTab } from '../../utils/guideActions';

const pointer = (coarse: boolean) =>
  vi
    .spyOn(window, 'matchMedia')
    .mockImplementation(
      (query: string) =>
        ({ matches: coarse && query === '(pointer: coarse)', media: query }) as MediaQueryList
    );

describe('the tab Help opens on', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is the shortcut list where there is a keyboard', () => {
    pointer(false);
    expect(helpOpeningTab()).toBe('shortcuts');
  });

  it('is what the studio can do on a touch screen', () => {
    pointer(true);
    expect(helpOpeningTab()).toBe('features');
  });
});
