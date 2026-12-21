/**
 * Enter Studio is dimmed until the passphrase and a nickname are typed. Nothing said why,
 * and somebody who typed the passphrase alone was left pressing a button that did nothing.
 * A line under it now says what is missing.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthModal } from '../../components/AuthModal';

const open = (props: Partial<React.ComponentProps<typeof AuthModal>> = {}) =>
  render(<AuthModal isOpen requirePassword onSuccess={vi.fn()} {...props} />);

const passphrase = () => document.getElementById('auth-password') as HTMLInputElement;
const nickname = () => screen.getByLabelText('Your nickname');
const enter = () => screen.getByRole('button', { name: 'Enter Studio' });

describe('the line under a dimmed Enter Studio', () => {
  it('says both are missing on a fresh sign-in', () => {
    open();

    expect(enter()).toBeDisabled();
    expect(screen.getByText('Type the passphrase and a nickname to enter.')).toBeInTheDocument();
  });

  it('says the nickname is missing once the passphrase is typed', async () => {
    const user = userEvent.setup();
    open();

    await user.type(passphrase(), 'sing along');

    expect(enter()).toBeDisabled();
    expect(screen.getByText('Type a nickname to enter.')).toBeInTheDocument();
  });

  it('says the passphrase is missing once the nickname is typed', async () => {
    const user = userEvent.setup();
    open();

    await user.type(nickname(), 'Ana');

    expect(screen.getByText('Type the passphrase to enter.')).toBeInTheDocument();
  });

  it('counts spaces alone as nothing typed', async () => {
    const user = userEvent.setup();
    open();

    await user.type(passphrase(), 'sing along');
    await user.type(nickname(), '   ');

    expect(screen.getByText('Type a nickname to enter.')).toBeInTheDocument();
  });

  it('goes when the button lights, and describes the button until then', async () => {
    const user = userEvent.setup();
    open();
    const line = screen.getByText('Type the passphrase and a nickname to enter.');
    expect(enter()).toHaveAttribute('aria-describedby', line.id);

    await user.type(passphrase(), 'sing along');
    await user.type(nickname(), 'Ana');

    expect(enter()).toBeEnabled();
    expect(enter()).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText(/^Type .* to enter\.$/)).toBeNull();
  });

  it('asks for a nickname alone on a server without a passphrase', () => {
    open({ requirePassword: false });

    expect(screen.getByText('Type a nickname to enter.')).toBeInTheDocument();
  });

  it('speaks of switching while the profile is being switched', () => {
    open({ dismissable: true, onClose: vi.fn() });

    expect(screen.getByRole('button', { name: 'Switch Profile' })).toBeDisabled();
    expect(screen.getByText('Type the passphrase and a nickname to switch.')).toBeInTheDocument();
  });
});
