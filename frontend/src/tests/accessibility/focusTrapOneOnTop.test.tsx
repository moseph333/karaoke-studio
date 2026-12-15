/**
 * Two dialogs can be open at once: the sign-in question comes up over Export, Help or an
 * edit when a session ends. Each dialog used to pull Tab into itself, so the focus jumped
 * between them, and Escape closed the one underneath. Only the dialog on top answers the
 * keys now. The notices stay in Tab's reach while a dialog is open: their Undo and dismiss
 * buttons were behind the trap until it closed.
 */
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useFocusTrap } from '../../hooks/useFocusTrap';

function Trap({ name, onClose }: { name: string; onClose: () => void }) {
  // A new onClose on every draw, as dialogs in the app pass
  const ref = useFocusTrap<HTMLDivElement>({ isOpen: true, onClose: () => onClose() });
  const [, redraw] = useState(0);
  return (
    <div ref={ref} role="dialog" aria-label={name}>
      <button type="button" onClick={() => redraw((n) => n + 1)}>{`${name} one`}</button>
      <button type="button">{`${name} two`}</button>
    </div>
  );
}

describe('the dialog on top', () => {
  it('keeps Tab to itself when it opened over another dialog', async () => {
    const user = userEvent.setup();
    const closeUnder = vi.fn();
    const closeTop = vi.fn();
    const Page = () => {
      const [gate, setGate] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setGate(true)}>
            End the session
          </button>
          <Trap name="Export" onClose={closeUnder} />
          {gate && <Trap name="Sign in" onClose={closeTop} />}
        </>
      );
    };
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'End the session' }));
    // The dialog underneath draws again, which must not put it back on top
    await user.click(screen.getByRole('button', { name: 'Export one' }));

    screen.getByRole('button', { name: 'Sign in two' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Sign in one' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Sign in two' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(closeTop).toHaveBeenCalledTimes(1);
    expect(closeUnder).not.toHaveBeenCalled();
  });

  it('gives the keys back to the dialog underneath once it closes', async () => {
    const user = userEvent.setup();
    const closeUnder = vi.fn();
    const Page = () => {
      const [gate, setGate] = useState(true);
      return (
        <>
          <Trap name="Export" onClose={closeUnder} />
          {gate && <Trap name="Sign in" onClose={() => setGate(false)} />}
        </>
      );
    };
    render(<Page />);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Sign in' })).toBeNull();

    screen.getByRole('button', { name: 'Export two' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Export one' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(closeUnder).toHaveBeenCalledTimes(1);
  });
});

describe('notices while a dialog is open', () => {
  const Page = ({ inert = false }: { inert?: boolean }) => (
    <>
      <Trap name="Export" onClose={vi.fn()} />
      <div {...(inert ? { inert: '' } : {})}>
        <section aria-label="Notifications">
          <button type="button">Undo</button>
          <button type="button">Dismiss notification</button>
        </section>
      </div>
    </>
  );

  it('are reached by Tab after the dialog’s last control, and lead back to its first', async () => {
    const user = userEvent.setup();
    render(<Page />);
    screen.getByRole('button', { name: 'Export two' }).focus();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Dismiss notification' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Export one' })).toHaveFocus();

    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Dismiss notification' })).toHaveFocus();
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Export two' })).toHaveFocus();
  });

  it('are left out when the page they are on is inert', async () => {
    const user = userEvent.setup();
    render(<Page inert />);
    screen.getByRole('button', { name: 'Export two' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Export one' })).toHaveFocus();
  });
});
