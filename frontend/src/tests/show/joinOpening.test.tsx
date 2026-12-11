/**
 * A guest's phone before the sign-up page is there, and when it never arrives. The page is
 * a chunk of its own: while it loads the phone says that the page is opening (it was a
 * black screen), and when it fails the phone says so in plain words with one button (it
 * was the studio's error screen, with the error's own text).
 */

import React, { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { JoinDidNotOpen, JoinOpening } from '../../components/join/JoinOpening';
import { readFrontendFile } from '../helpers/frontendFiles';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('while a guest’s page loads', () => {
  it('says that the sign-up page is opening, where the page’s head will be', () => {
    const NeverThere = React.lazy(() => new Promise<never>(() => {}));

    render(
      <Suspense fallback={<JoinOpening />}>
        <NeverThere />
      </Suspense>
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Karaoke night' })).toBeInTheDocument();
    expect(screen.getByText('Sign up to sing')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Opening the sign-up page…');
    // Nothing to press before there is a page
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('a guest’s page that did not arrive', () => {
  const Broken = (): React.ReactElement => {
    throw new TypeError('Failed to fetch dynamically imported module: /assets/JoinApp-abc.js');
  };

  it('says so in plain words, with none of the studio’s error screen', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <ErrorBoundary fallback={({ reloadPage }) => <JoinDidNotOpen onRetry={reloadPage} />}>
        <Broken />
      </ErrorBoundary>
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('This page did not open');
    expect(alert).toHaveTextContent(
      'The connection may have dropped on the way. Try again, or scan the venue’s code once more.'
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This page did not open');
    expect(screen.queryByText(/Karaoke Studio Error/)).toBeNull();
    expect(screen.queryByText(/Runtime Exception/)).toBeNull();
    expect(screen.queryByText(/dynamically imported module/)).toBeNull();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Try again',
    ]);
  });

  it('loads the page again from its one button, which a thumb can hit', () => {
    const retry = vi.fn();
    render(<JoinDidNotOpen onRetry={retry} />);

    const button = screen.getByRole('button', { name: 'Try again' });
    expect(button.className).toContain('min-h-[44px]');
    fireEvent.click(button);

    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe('the entry script', () => {
  const main = readFrontendFile('src/main.tsx');

  it('shows the opening line while the guest’s page loads', () => {
    expect(main).toMatch(/<Suspense fallback={<JoinOpening \/>}>\s*<JoinApp code={guestCode} \/>/);
  });

  it('answers a guest’s page that broke with the plain screen, and the studio with its own', () => {
    expect(main).toMatch(
      /isGuestPage \? \(\{ reloadPage \}\) => <JoinDidNotOpen onRetry={reloadPage} \/> : undefined/
    );
  });

  it('takes both from the entry itself, not from the chunk that may not arrive', () => {
    expect(main).toContain(
      "import { JoinDidNotOpen, JoinOpening } from './components/join/JoinOpening';"
    );
    const opening = readFrontendFile('src/components/join/JoinOpening.tsx');
    // Only React and the button: whatever it imports is in every page's first script
    expect(opening.match(/^import .*$/gm)).toEqual([
      "import React from 'react';",
      "import { Button } from '../ui/Button';",
    ]);
  });
});
