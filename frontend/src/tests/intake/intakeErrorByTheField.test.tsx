/**
 * What went wrong with a link or an upload is said next to what was just used, not below
 * Advanced options, which on a phone is a screen further down.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch, UNSUPPORTED_LINK_MESSAGE } from '../../components/TrackSearch';

const before = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const advanced = () => screen.getByRole('button', { name: /^Advanced options/ });

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
  );
});
afterEach(() => vi.restoreAllMocks());

describe('where an intake error is said', () => {
  it('puts a refused link right under the search box and describes the box with it', async () => {
    const user = userEvent.setup();
    render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Friend" />);

    const box = screen.getByRole('textbox', { name: /Search for a song or artist/ });
    await user.type(box, 'https://music.amazon.com/tracks/B0ABCDEFGH{Enter}');

    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent(UNSUPPORTED_LINK_MESSAGE);
    // Straight after the box, ahead of the hint, the song ideas and Advanced options
    expect(box.closest('form')?.nextElementSibling).toBe(error);
    expect(before(error, advanced())).toBe(true);
    expect(box).toHaveAccessibleDescription(
      new RegExp(`^${UNSUPPORTED_LINK_MESSAGE.slice(0, 40)}`)
    );

    // Typing again takes it away, and the box goes back to its hint alone
    await user.type(box, 'x');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(box).toHaveAccessibleDescription(/^Type a title/);
  });

  it('puts an upload’s error under the upload’s own button', async () => {
    const user = userEvent.setup();
    render(
      <TrackSearch
        onSelectTrack={vi.fn()}
        onUploadTrack={vi.fn()}
        isLoading={false}
        currentUser="Friend"
      />
    );
    await user.click(document.getElementById('toggle-local-mode') as HTMLElement);

    const form = document.querySelector('#panel-local form') as HTMLFormElement;
    fireEvent.submit(form);

    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent('Please select an audio file to upload.');
    expect(before(form, error)).toBe(true);
    expect(before(error, advanced())).toBe(true);
    expect(document.getElementById('panel-local')?.nextElementSibling).toBe(error);
  });
});
