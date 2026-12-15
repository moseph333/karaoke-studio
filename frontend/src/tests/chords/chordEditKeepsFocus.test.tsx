/**
 * Ending a chord edit puts the keyboard back on the pencil that opened it. The field and its
 * two buttons leave the page when the edit ends, and the focus used to leave with them.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChordBar } from '../../components/ChordBar';

const CHORDS = [
  { start: 0, end: 4, chord: 'C' },
  { start: 4, end: 8, chord: 'G' },
];

async function openEditor() {
  const user = userEvent.setup();
  render(<ChordBar chords={CHORDS} currentTime={1} onEditChord={vi.fn()} />);
  await user.click(screen.getByTestId('edit-active-chord-btn'));
  expect(screen.getByTestId('chord-edit-input')).toHaveFocus();
  return user;
}

describe('focus after a chord edit', () => {
  it('returns to the pencil when Enter keeps the edit', async () => {
    const user = await openEditor();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('edit-active-chord-btn')).toHaveFocus();
    // The press that ended the edit did not land on the pencil and open it again
    expect(screen.queryByTestId('chord-edit-input')).toBeNull();
  });

  it('returns to the pencil when Escape drops the edit', async () => {
    const user = await openEditor();
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('edit-active-chord-btn')).toHaveFocus();
  });

  it('returns to the pencil from the confirm and cancel buttons', async () => {
    let user = await openEditor();
    await user.click(screen.getByTestId('save-chord-edit-btn'));
    expect(screen.getByTestId('edit-active-chord-btn')).toHaveFocus();

    await user.click(screen.getByTestId('edit-active-chord-btn'));
    user = userEvent.setup();
    await user.click(screen.getByTestId('cancel-chord-edit-btn'));
    expect(screen.getByTestId('edit-active-chord-btn')).toHaveFocus();
  });
});
