/**
 * The studio's passphrase is a word somebody else chose, typed once and often on a phone,
 * and every wrong try counts against the address. The sign-in had no way to see what was
 * typed. Show, beside the field, shows it.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthModal } from '../../components/AuthModal';

const open = (props: Partial<React.ComponentProps<typeof AuthModal>> = {}) =>
  render(<AuthModal isOpen requirePassword onSuccess={vi.fn()} {...props} />);

const field = () => document.getElementById('auth-password') as HTMLInputElement;

describe('Show, beside the passphrase', () => {
  it('shows what was typed, and hides it again', async () => {
    const user = userEvent.setup();
    open();

    await user.type(field(), 'sing along');
    expect(field()).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: 'Show passphrase' }));
    expect(field()).toHaveAttribute('type', 'text');
    expect(field()).toHaveValue('sing along');

    await user.click(screen.getByRole('button', { name: 'Hide passphrase' }));
    expect(field()).toHaveAttribute('type', 'password');
    expect(field()).toHaveValue('sing along');
  });

  it('is named by the word it shows', () => {
    open();

    const button = screen.getByRole('button', { name: 'Show passphrase' });
    expect(button.textContent).toBe('Show passphrase');
    expect(button).not.toHaveAttribute('aria-label');
    // The field is still the only thing labelled as the passphrase
    expect(screen.getByLabelText(/passphrase/i)).toBe(field());
  });

  it('does not send the form', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    open();
    await user.type(field(), 'sing along');
    await user.type(screen.getByLabelText('Your nickname'), 'Ana');

    await user.click(screen.getByRole('button', { name: 'Show passphrase' }));

    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('starts hidden again each time the sign-in opens', async () => {
    const user = userEvent.setup();
    const view = open();
    await user.click(screen.getByRole('button', { name: 'Show passphrase' }));
    expect(field()).toHaveAttribute('type', 'text');

    view.rerender(<AuthModal isOpen={false} requirePassword onSuccess={vi.fn()} />);
    view.rerender(<AuthModal isOpen requirePassword onSuccess={vi.fn()} />);

    expect(field()).toHaveAttribute('type', 'password');
  });

  it('is not there on a server without a passphrase', () => {
    open({ requirePassword: false });

    expect(screen.queryByRole('button', { name: 'Show passphrase' })).toBeNull();
  });
});
