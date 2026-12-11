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

describe('an opened line’s word editor', () => {
  const open = async () => {
    const user = userEvent.setup();
    const rendered = renderEditor();
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => lineButton('All night long').focus());
    // Enter on the line opens its words
    await user.keyboard('{Enter}');
    return { user, ...rendered };
  };
  const fields = (list: HTMLElement) => Array.from(list.querySelectorAll('input'));

  it('adds only its time fields to Tab’s stops', async () => {
    const { list } = await open();

    // Three words: a start and an end each
    expect(fields(list)).toHaveLength(6);
    expect(fields(list).every((field) => field.tabIndex === 0)).toBe(true);
    expect(stops(list)).toEqual([lineButton('All night long')]);
    // Its buttons are all still there for the arrows
    expect(list.querySelectorAll('[data-roving-row="2.0"] [data-row-item]')).toHaveLength(10);
  });

  it('is reached with Down from its line, word by word, and left for the next line', async () => {
    const { user, list } = await open();

    await user.keyboard('{ArrowDown}');
    expect(named('All: play from this word')).toHaveFocus();
    expect(stops(list)).toEqual([named('All: play from this word')]);
    await user.keyboard('{ArrowDown}');
    expect(named('night: play from this word')).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(lineButton('Home again')).toHaveFocus();

    // And back up into the last word
    await user.keyboard('{ArrowUp}');
    expect(named('long: play from this word')).toHaveFocus();
  });

  it('goes through a word’s buttons with Left and Right, passing over the time fields', async () => {
    const { user } = await open();
    await user.keyboard('{ArrowDown}');

    const reached: string[] = [];
    for (let i = 0; i < 9; i++) {
      await user.keyboard('{ArrowRight}');
      reached.push(document.activeElement!.getAttribute('aria-label')!);
    }
    expect(reached).toEqual([
      'Split line 2 after word 1, All',
      'Nudge word All 0.05s earlier',
      'Nudge word All 0.05s later',
      'Nudge start of word All 0.05s earlier',
      'Nudge start of word All 0.05s later',
      'Nudge end of word All 0.05s earlier',
      'Nudge end of word All 0.05s later',
      'Start to Playhead: snap the start of word All',
      'End to Playhead: snap the end of word All',
    ]);

    // The same button of the next word
    await user.keyboard('{ArrowDown}');
    expect(named('End to Playhead: snap the end of word night')).toHaveFocus();
  });

  it('keeps Tab’s stop on a word’s button while its time field is typed in', async () => {
    const { user, list } = await open();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    const word = named('night: play from this word');

    // Tab goes on to the fields after the button, and Shift+Tab comes back to it
    await user.tab();
    const start = screen.getByRole('spinbutton', { name: 'Start time for word night' });
    expect(start).toHaveFocus();
    expect(stops(list)).toEqual([word]);
    // In a field the arrows are the field's
    expect(fireEvent.keyDown(start, { key: 'ArrowLeft' })).toBe(true);
    await user.tab({ shift: true });
    expect(word).toHaveFocus();
  });

  it('gives the stop back to the line when it is closed', async () => {
    const { user, list } = await open();
    await user.keyboard('{ArrowDown}');
    expect(stops(list)).toEqual([named('All: play from this word')]);

    // Closed without the keyboard having moved (the palette, a click elsewhere)
    fireEvent.click(named('Collapse word timings for line 2'));

    expect(stops(list)).toEqual([lineButton('All night long')]);
  });
});
