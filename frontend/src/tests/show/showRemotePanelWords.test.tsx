/**
 * "Run it from your phone" on the host screen says who the remote's address is for. On a
 * studio with no passphrase it used to say the phone "asks for the passphrase this screen
 * was opened with", and a host went looking for one.
 */

import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ShowRemotePanel } from '../../components/show/ShowRemotePanel';

function openPanel(openToAll: boolean) {
  render(<ShowRemotePanel room="main" connected={false} openToAll={openToAll} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show the code for your phone' }));
  return screen.getByTestId('show-remote-who');
}

describe('who the phone remote’s address is for', () => {
  it('says the phone asks for the passphrase where the studio has one', () => {
    expect(openPanel(false)).toHaveTextContent(
      'It asks for the passphrase this screen was opened with.'
    );
  });

  it('says the phone opens straight in where the studio has none', () => {
    const said = openPanel(true);

    expect(said).toHaveTextContent('This studio has no passphrase, so the phone opens straight in');
    expect(said).not.toHaveTextContent('asks for the passphrase');
    // Either way it is not the guests' code
    expect(said).toHaveTextContent('not for guests');
  });
});
