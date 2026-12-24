/**
 * Help on the host screen: a button in the header opens how a night runs, the screen's keys
 * and the fixes for what goes wrong most, and the screen's keys rest while it is open.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { SHOW_PROBLEMS, SHOW_STEPS } from '../../utils/showHelp';
import { isModalActive } from '../../hooks/useKeyboardShortcuts';
import { ToastProvider } from '../../hooks/useToast';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({}))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function openHost() {
  render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>
  );
}

describe('help on the host screen', () => {
  it('opens from the header with the night’s steps and the common fixes', () => {
    openHost();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Help' }));

    const dialog = screen.getByRole('dialog', { name: 'Running a show' });
    const help = within(dialog);
    expect(isModalActive()).toBe(true);
    const steps = within(help.getByRole('region', { name: 'How a night runs' })).getAllByRole(
      'listitem'
    );
    expect(steps).toHaveLength(SHOW_STEPS.length);
    expect(steps[0]).toHaveTextContent(SHOW_STEPS[0].title);
    const fixes = help.getByRole('region', { name: 'Fix a problem' });
    for (const problem of SHOW_PROBLEMS) {
      expect(within(fixes).getByText(problem.title)).toBeInTheDocument();
    }
    expect(help.getByRole('region', { name: 'Keys' })).toHaveTextContent('Space');
    expect(
      help.getByRole('link', { name: 'A one-page guide for a host running a night alone' })
    ).toHaveAttribute('href', '/hosting-a-night.md');

    fireEvent.click(help.getByRole('button', { name: 'Close help' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isModalActive()).toBe(false);
  });

  it('names the controls of the screen as the screen shows them', () => {
    openHost();
    // The steps and fixes send the host to these by name
    expect(screen.getByRole('button', { name: 'Open stage window' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Add a singer' })).toBeInTheDocument();
    for (const named of ['Open stage window', 'Add a singer']) {
      expect(
        [...SHOW_STEPS, ...SHOW_PROBLEMS].some((row) => row.text.includes(named)),
        named
      ).toBe(true);
    }
  });
});
