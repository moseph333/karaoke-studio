/**
 * After too many wrong passphrases the server refuses every try for a while, the right
 * passphrase included, and says how long in a header. The sign-in said only "try again
 * later", which leaves somebody typing the right passphrase sure that it is wrong.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthModal } from '../../components/AuthModal';
import { tooManyTries } from '../../utils/tooManyTries';

const refused = (retryAfter?: string) =>
  new Response(
    JSON.stringify({ detail: 'Too many failed login attempts. Please try again later.' }),
    { status: 429, headers: retryAfter ? { 'Retry-After': retryAfter } : {} }
  );

afterEach(() => vi.restoreAllMocks());

describe('the wait after too many wrong tries', () => {
  it('is said in seconds, in minutes, or as a minute when the server does not say', () => {
    expect(tooManyTries(refused('45'))).toBe(
      'Too many wrong tries. Every try is refused for the next 45 seconds, the right passphrase too.'
    );
    expect(tooManyTries(refused('600'))).toMatch(/for the next 10 minutes,/);
    expect(tooManyTries(refused())).toMatch(/refused for about a minute,/);
    expect(tooManyTries(new Response('{}', { status: 401 }))).toBeNull();
  });

  it('is what the sign-in shows, in place of "try again later"', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => refused('60'));
    render(<AuthModal isOpen requirePassword onSuccess={vi.fn()} />);

    const fields = screen.getAllByRole('textbox');
    await user.type(fields[0], 'Ana');
    await user.type(screen.getByLabelText(/passphrase/i), 'wrong-again');
    await user.click(screen.getByRole('button', { name: /enter|sign in|continue/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Too many wrong tries. Every try is refused for the next 60 seconds, the right passphrase too.'
    );
    expect(alert).not.toHaveTextContent('try again later');
  });
});
