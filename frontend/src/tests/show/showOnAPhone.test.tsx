/**
 * "Run a show" on a phone. The host screen is built for the computer beside the TV: a
 * karaoke video plays in a stage window, which a phone cannot keep open beside the queue.
 * A host who opened it on a phone was told none of that. The host screen now says so first,
 * with the way to use the phone as the computer's remote, and the home screen's row says it
 * before the button is pressed.
 */

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { PHONE_SCREEN } from '../../utils/showPhoneNote';
import { RunShowBand } from '../../components/track-search/RunShowBand';
import { ToastProvider } from '../../hooks/useToast';

/** A browser whose screen answers these media queries with yes. */
function screenMatches(...queries: string[]) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: queries.includes(query),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList
  );
}

const openHostScreen = () =>
  render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>
  );

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('the host screen opened on a phone', () => {
  it('says a show runs from a computer, and offers the phone as its remote', () => {
    window.history.replaceState(null, '', '/?show=1&room=home');
    screenMatches(PHONE_SCREEN);
    openHostScreen();

    const note = screen.getByRole('region', { name: 'A show runs from a computer' });
    expect(note).toHaveTextContent('with the TV as its second screen');
    expect(note).toHaveTextContent('Library songs do play on this phone');
    // The remote of this room, not of the main one
    expect(screen.getByRole('link', { name: 'Use this phone as the remote' })).toHaveAttribute(
      'href',
      expect.stringMatching(/remote=1.*room=home/)
    );
  });

  it('is put away for good with Got it', () => {
    screenMatches(PHONE_SCREEN);
    const first = openHostScreen();

    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByTestId('show-phone-note')).toBeNull();

    first.unmount();
    openHostScreen();
    expect(screen.queryByTestId('show-phone-note')).toBeNull();
  });

  it('says nothing of the kind on a computer', () => {
    screenMatches('(min-width: 1024px)');
    openHostScreen();

    expect(screen.queryByTestId('show-phone-note')).toBeNull();
  });
});

describe('Run a show on a phone’s home screen', () => {
  it('says a show runs from a computer before the button is pressed', () => {
    render(<RunShowBand onRunShow={vi.fn()} />);

    // Drawn under the width where the longer sentence is hidden
    const said = screen.getByTestId('run-show-on-a-phone');
    expect(said).toHaveTextContent(
      'A show runs from a computer, with the TV as its second screen.'
    );
    expect(said.className).toContain('sm:hidden');
  });
});
