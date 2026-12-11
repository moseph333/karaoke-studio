/**
 * The timeline's line list is one stop for Tab, and the arrow keys move inside it. Every
 * row has a dozen controls, so before this the list stood hundreds of presses of Tab
 * between the toolbar and what follows it.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LyricTimelineEditor } from '../../components/LyricTimelineEditor';
import { recalculateWordTimings } from '../../utils/lyrics';
import type { LyricLine } from '../../types';

const line = (id: number, text: string, start: number): LyricLine => ({
  id,
  text,
  start_time: start,
  end_time: start + 3,
  words: recalculateWordTimings(text, start, start + 3),
});
const lines = [line(1, 'City lights', 2), line(2, 'All night long', 7), line(3, 'Home again', 12)];

function renderEditor(currentTime = 0) {
  const onSeek = vi.fn();
  render(
    <>
      <LyricTimelineEditor
        lines={lines}
        currentTime={currentTime}
        duration={60}
        onSeek={onSeek}
        onSaveLines={vi.fn()}
      />
      <button type="button">After the editor</button>
    </>
  );
  return { onSeek, list: screen.getByTestId('timeline-scroll-container') };
}

const lineButton = (text: string) =>
  screen.getByRole('button', { name: new RegExp(`${text}: jump to this line$`) });
const named = (name: string) => screen.getByRole('button', { name });
/** The controls of the list that Tab stops on. */
const stops = (list: HTMLElement) =>
  Array.from(list.querySelectorAll<HTMLElement>('[data-row-item]')).filter(
    (el) => el.tabIndex === 0
  );

describe('the timeline’s line list and Tab', () => {
  it('is one stop: the first line, and then what follows the list', async () => {
    const user = userEvent.setup();
    const { list } = renderEditor();

    expect(stops(list)).toEqual([lineButton('City lights')]);
    // Every other control of every row is still there to be reached
    expect(list.querySelectorAll('[data-row-item]').length).toBeGreaterThan(30);

    act(() => lineButton('City lights').focus());
    await user.tab();
    expect(named('Add Lyric Line')).toHaveFocus();
    await user.tab({ shift: true });
    expect(lineButton('City lights')).toHaveFocus();
  });

  it('stops on the line being sung in a list nobody has been in yet', () => {
    const { list } = renderEditor(8);

    expect(stops(list)).toEqual([lineButton('All night long')]);
  });

  it('is a group that says how it is moved through', () => {
    const { list } = renderEditor();

    expect(list).toHaveAttribute('role', 'group');
    expect(list).toHaveAccessibleName('Lyric lines');
    expect(list).toHaveAccessibleDescription(
      'The arrow keys move between the lines and their controls.'
    );
    expect(list).not.toHaveAttribute('tabindex');
  });
});

describe('the arrow keys in the line list', () => {
  const enter = async () => {
    const user = userEvent.setup();
    const rendered = renderEditor();
    // By keyboard, as Tab would bring it: a click is another matter (below)
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => lineButton('City lights').focus());
    return { user, ...rendered };
  };

  it('move down and up to the same control of the next row', async () => {
    const { user, list } = await enter();

    await user.keyboard('{ArrowDown}');
    expect(lineButton('All night long')).toHaveFocus();
    expect(stops(list)).toEqual([lineButton('All night long')]);

    await user.keyboard('{ArrowRight}');
    expect(named('Edit text for line 2')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(named('Edit text for line 3')).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(named('Edit text for line 1')).toHaveFocus();
  });

  it('move left and right through a row’s controls, in the order they are shown', async () => {
    const { user } = await enter();
    const row = screen.getByTestId('timeline-line-1');
    const order = Array.from(row.querySelectorAll<HTMLElement>('[data-row-item]'));
    expect(order.map((el) => el.dataset.rowItem)).toEqual([
      'singer',
      'line',
      'edit',
      'nudge-0',
      'nudge-1',
      'nudge-2',
      'nudge-3',
      'insert-above',
      'insert-below',
      'delete',
      'more',
      'expand',
    ]);

    await user.keyboard('{ArrowLeft}');
    expect(order[0]).toHaveFocus();
    for (const control of order.slice(1)) {
      await user.keyboard('{ArrowRight}');
      expect(control).toHaveFocus();
    }
  });

  it('stay put at the ends of the list, without seeking or scrolling', async () => {
    const { user, onSeek } = await enter();

    await user.keyboard('{ArrowUp}');
    expect(lineButton('City lights')).toHaveFocus();
    await user.keyboard('{Home}');
    expect(
      within(screen.getByTestId('timeline-line-1')).getByTestId('toggle-singer-1')
    ).toHaveFocus();
    // The key is taken: the song is not moved five seconds back as well
    expect(fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })).toBe(false);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('go to the ends of a row with Home and End, and of the list with Ctrl', async () => {
    const { user } = await enter();

    await user.keyboard('{End}');
    expect(named('Expand word timings for line 1')).toHaveFocus();
    await user.keyboard('{Control>}{End}{/Control}');
    expect(named('Expand word timings for line 3')).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByTestId('toggle-singer-3')).toHaveFocus();
    await user.keyboard('{Control>}{Home}{/Control}');
    expect(screen.getByTestId('toggle-singer-1')).toHaveFocus();
  });

  it('leave Tab’s stop where they went, for coming back to', async () => {
    const { user, list } = await enter();
    await user.keyboard('{ArrowDown}{ArrowRight}{ArrowRight}');
    const nudge = named('Nudge line 2 0.2s earlier');
    expect(nudge).toHaveFocus();

    await user.tab();
    expect(named('Add Lyric Line')).toHaveFocus();
    expect(stops(list)).toEqual([nudge]);
    await user.tab({ shift: true });
    expect(nudge).toHaveFocus();
  });

  it('reach a line’s words after its controls, and fall back to the line when they are gone', async () => {
    const user = userEvent.setup();
    const { list } = renderEditor(8);
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => lineButton('All night long').focus());

    await user.keyboard('{End}');
    const lastWord = screen.getByRole('button', { name: /^Jump to word long/ });
    expect(lastWord).toHaveFocus();
    // A row without words shown: the same place is its line
    await user.keyboard('{ArrowDown}');
    expect(lineButton('Home again')).toHaveFocus();

    // Left on a word, the stop waits on the line: the words go when the song moves on
    await user.keyboard('{ArrowUp}{End}');
    expect(lastWord).toHaveFocus();
    await user.tab();
    expect(stops(list)).toEqual([lineButton('All night long')]);
  });

  it('are left alone in a line’s text field', async () => {
    const { user } = await enter();
    await user.keyboard('{ArrowRight}{Enter}');
    const field = screen.getByRole('textbox', { name: 'Edit text for line 1' });
    expect(field).toHaveFocus();

    expect(fireEvent.keyDown(field, { key: 'ArrowLeft' })).toBe(true);
    expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(true);
    expect(field).toHaveFocus();
  });

  it('are the menu’s while a row’s More menu is open', async () => {
    const { user } = await enter();
    await user.keyboard('{End}{ArrowLeft}');
    const more = named('More actions for line 1');
    expect(more).toHaveFocus();

    // Open, and a key arrives before the menu has taken focus
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    act(() => more.focus());
    fireEvent.keyDown(more, { key: 'ArrowDown' });

    expect(named('More actions for line 2')).not.toHaveFocus();
    expect(screen.getByRole('menu', { name: 'Line 1 actions' })).toBeInTheDocument();
  });

  it('keep seeking and scrolling on a control that was clicked', async () => {
    const user = userEvent.setup();
    renderEditor();

    await user.click(named('Nudge line 1 0.2s later'));
    expect(named('Nudge line 1 0.2s later')).toHaveFocus();

    // Not taken: the studio's own Left and Right still move the song
    expect(fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })).toBe(true);
    expect(fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })).toBe(true);
    expect(named('Nudge line 1 0.2s later')).toHaveFocus();
  });

  it('leave Shift, Alt and Ctrl with an arrow to the studio’s own shortcuts', async () => {
    const { user } = await enter();
    await user.keyboard('{ArrowDown}');
    const here = document.activeElement!;

    expect(fireEvent.keyDown(here, { key: 'ArrowLeft', shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(here, { key: 'ArrowRight', altKey: true })).toBe(true);
    expect(fireEvent.keyDown(here, { key: 'ArrowDown', ctrlKey: true })).toBe(true);
    expect(here).toHaveFocus();
  });
});
