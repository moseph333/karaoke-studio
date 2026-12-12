/**
 * A host new to the host screen is offered its tour once: a line at the top of the screen,
 * not a dialog, so the screen's keys keep working. Either button puts it away for good in
 * this browser.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { isModalActive } from '../../hooks/useKeyboardShortcuts';
import { ToastProvider } from '../../hooks/useToast';
import { SHOW_WELCOME_KEY } from '../../utils/showWelcome';
import { expectTouchTarget } from '../helpers/responsiveTestUtils';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  // As on the first visit: `tests/setup.ts` marks every test's host as offered already
  localStorage.removeItem(SHOW_WELCOME_KEY);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({}))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openHost() {
  return render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>
  );
}

const welcome = () => screen.queryByRole('region', { name: 'First time running a show here?' });

describe('the host screen’s welcome', () => {
  it('offers the tour on a first visit, without taking the keys', () => {
    openHost();
    const line = welcome();
    expect(line).not.toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isModalActive()).toBe(false);
    for (const button of within(line!).getAllByRole('button')) expectTouchTarget(button);
  });

  it('starts the tour and is not offered again', () => {
    const first = openHost();
    fireEvent.click(within(welcome()!).getByRole('button', { name: 'Take the tour' }));

    expect(welcome()).toBeNull();
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Your night');
    expect(localStorage.getItem(SHOW_WELCOME_KEY)).not.toBeNull();

    first.unmount();
    openHost();
    expect(welcome()).toBeNull();
  });

  it('goes away for good on No thanks', () => {
    const first = openHost();
    fireEvent.click(within(welcome()!).getByRole('button', { name: 'No thanks' }));

    expect(welcome()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    first.unmount();
    openHost();
    expect(welcome()).toBeNull();
    // Help still has the tour
    fireEvent.click(screen.getByRole('button', { name: 'Help' }));
    expect(screen.getByRole('button', { name: 'Show me around' })).toBeInTheDocument();
  });
});
