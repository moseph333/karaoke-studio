/**
 * A key or vocal change that fails used to leave the panel saying "Applying…" for good: the
 * key read the new value, the song played the old one, and the only word of it was a notice
 * that left after eight seconds. The panel now says the change was not applied and offers
 * to apply it again.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AudioControls } from '../../components/AudioControls';

const panel = (props: Partial<React.ComponentProps<typeof AudioControls>> = {}) => (
  <AudioControls projectId="song" semitones={3} guideVolume={0} {...props} />
);

describe('a change to the mix that failed', () => {
  it('is said in the panel, with a way to apply it again', async () => {
    const user = userEvent.setup();
    const onRequestRemix = vi.fn();
    render(panel({ mixFailed: true, isMixPending: false, onRequestRemix }));

    const note = screen.getByRole('alert');
    expect(note).toHaveTextContent(
      'The last change was not applied. The song still plays as it was.'
    );
    // Not on its way any more
    expect(screen.queryByTestId('pitch-pending-mix-badge')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Apply it again' }));
    expect(onRequestRemix).toHaveBeenCalledTimes(1);
  });

  it('is not shown while changes apply as usual', () => {
    render(panel({ isMixPending: true, onRequestRemix: vi.fn() }));
    expect(screen.queryByTestId('mix-not-applied')).toBeNull();
    expect(screen.getByTestId('pitch-pending-mix-badge')).toBeInTheDocument();
  });
});
