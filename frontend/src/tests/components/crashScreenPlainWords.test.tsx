/**
 * The screen shown when the studio breaks: plain words on what happened and what to do, the
 * keyboard on its heading (the page that broke took the focus with it), and only that
 * summary announced. The whole page used to be one assertive alert, raw error and buttons
 * included, in words like "runtime error" and "state recovery".
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ErrorBoundary } from '../../components/ErrorBoundary';

const Broken = (): React.ReactElement => {
  throw new Error('Cannot read properties of undefined');
};

describe('the screen for a studio that broke', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('says what happened in plain words, with the keyboard on its heading', () => {
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>
    );
    const summary = screen.getByRole('alert');
    expect(summary).toHaveTextContent(
      'Something went wrong and the studio stopped. Try again, or reload the page.'
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(document.body).not.toHaveTextContent(/runtime|exception|state recovery/i);
  });

  it('announces the summary alone: the raw error and the buttons are not part of it', () => {
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>
    );
    const summary = screen.getByRole('alert');
    expect(within(summary).queryByRole('button')).toBeNull();
    expect(summary).not.toHaveTextContent('Cannot read properties of undefined');
    // Both are still on the page, under it
    expect(screen.getByText('Cannot read properties of undefined')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument();
  });
});
