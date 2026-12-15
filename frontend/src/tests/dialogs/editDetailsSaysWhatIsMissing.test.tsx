/**
 * Editing a song's details with the title or the artist emptied: Save used to be switched
 * off with nothing to say why, and the messages the dialog had for an empty field could
 * never be shown. Save can now be pressed, and what is missing is said under its field,
 * with the keyboard put there.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditMetadataModal } from '../../components/EditMetadataModal';

const open = () =>
  render(
    <EditMetadataModal
      isOpen
      project={{ id: 'song', title: 'City Lights', artist: 'Night Bus' }}
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />
  );

afterEach(() => vi.restoreAllMocks());

describe('saving a song’s details with something missing', () => {
  it('says the title is missing under its field and puts the keyboard there', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    open();
    const title = screen.getByLabelText('Track Title');
    await user.clear(title);

    const save = screen.getByRole('button', { name: /save changes/i });
    expect(save).toBeEnabled();
    await user.click(save);

    expect(screen.getByRole('alert')).toHaveTextContent('Give the song a title.');
    expect(title).toHaveFocus();
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(title).toHaveAccessibleDescription('Give the song a title.');
    expect(fetchSpy).not.toHaveBeenCalled();

    // Typing in it takes the note away
    await user.type(title, 'C');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(title).not.toHaveAttribute('aria-invalid');
  });

  it('says the artist is missing under its field', async () => {
    const user = userEvent.setup();
    open();
    const artist = screen.getByLabelText('Artist Name');
    await user.clear(artist);
    await user.keyboard('{Enter}');

    expect(screen.getByRole('alert')).toHaveTextContent('Say who the artist is.');
    expect(artist).toHaveFocus();
    expect(artist).toHaveAccessibleDescription('Say who the artist is.');
  });
});
