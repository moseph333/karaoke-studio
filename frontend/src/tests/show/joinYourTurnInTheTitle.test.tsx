/**
 * "You are next" on a guest's phone stood on the page alone. With another tab or app in
 * front, the tab's title is what shows, and it never changed.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { JoinYourTurn } from '../../components/join/JoinYourTurn';
import type { ShowLine } from '../../utils/showJoin';

const line = (yours: boolean): ShowLine =>
  ({
    now: { singer: 'Ana', title: 'Halo', yours: false },
    waiting: [{ id: 'b', title: 'Jolene', yours, hold: false }],
  }) as unknown as ShowLine;

describe('the tab’s title when a guest’s turn comes', () => {
  beforeEach(() => {
    document.title = 'Sign up · The Anchor';
  });
  afterEach(() => {
    document.title = '';
  });

  it('says "You are next" in front of the page’s own title, and gives it back afterwards', () => {
    const { rerender, unmount } = render(<JoinYourTurn line={line(false)} />);
    expect(document.title).toBe('Sign up · The Anchor');

    rerender(<JoinYourTurn line={line(true)} />);
    expect(document.title).toBe('You are next · Sign up · The Anchor');

    rerender(<JoinYourTurn line={line(false)} />);
    expect(document.title).toBe('Sign up · The Anchor');

    rerender(<JoinYourTurn line={line(true)} />);
    unmount();
    expect(document.title).toBe('Sign up · The Anchor');
  });
});
