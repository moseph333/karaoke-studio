/**
 * A browser that blocks the stage window: the host screen says so beside the button and
 * keeps saying so until a window opens. It used to be a notice that left after four
 * seconds, which a host looking at the room never saw.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { ToastProvider } from '../../hooks/useToast';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json({}))
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a stage window the browser blocked', () => {
  it('is said beside the button, and stays said', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    render(
      <ToastProvider>
        <ShowScreen />
      </ToastProvider>
    );
    expect(screen.queryByTestId('show-stage-blocked')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open stage window' }));

    const said = screen.getByTestId('show-stage-blocked');
    expect(said).toHaveAttribute('role', 'alert');
    expect(said).toHaveTextContent(/blocked the stage window/);
    // Long after a notice would have left
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByTestId('show-stage-blocked')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open stage window' })).toBeEnabled();
  });
});
