/**
 * What an owner's page shows before its own content: that the server is being asked, that
 * it has no admin passphrase, that it could not be asked, or the field for the passphrase.
 * Shared by Server settings and Server stats, which differ only in what the page is for.
 */

import React, { useEffect, useRef, useState } from 'react';
import type { AdminPagePhase } from '../../hooks/useAdminPage';
import { Button } from '../ui/Button';
import { Field, Input } from '../ui/Field';
import { Spinner } from '../ui/Spinner';

export interface AdminGateProps {
  /** Whether the page is open: a page opened again starts with an empty field. */
  open: boolean;
  phase: AdminPagePhase;
  error: string | null;
  busy: boolean;
  onUnlock: (passphrase: string) => Promise<void>;
  onRetry: () => void;
  /** The id of the passphrase field: each page has its own. */
  fieldId: string;
  /** What only the owner can do here: "change its settings", "read its stats". */
  ownerCan: string;
  /** What cannot be done without an admin passphrase: "its settings cannot be changed". */
  without: string;
}

export const AdminGate: React.FC<AdminGateProps> = ({
  open,
  phase,
  error,
  busy,
  onUnlock,
  onRetry,
  fieldId,
  ownerCan,
  without,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const fieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) setPassphrase('');
  }, [open]);

  // The passphrase field appears after the server has answered, so the dialog's own first
  // focus (taken when it opened) cannot be it
  useEffect(() => {
    if (open && phase === 'locked') fieldRef.current?.focus();
  }, [open, phase]);

  const handleUnlock = (event: React.FormEvent) => {
    event.preventDefault();
    if (!passphrase.trim() || busy) return;
    void onUnlock(passphrase).then(() => setPassphrase(''));
  };

  if (phase === 'loading') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-theme-text-muted">
        <Spinner /> Asking the server…
      </p>
    );
  }
  if (phase === 'off') {
    return (
      <p className="text-sm text-theme-text-muted">
        This server has no admin passphrase, so {without} here. Set{' '}
        <code className="font-mono text-theme-text">ADMIN_PASSWORD</code> on the server to turn this
        page on.
      </p>
    );
  }
  if (phase === 'failed') {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-theme-danger">
          {error}
        </p>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }
  if (phase === 'locked') {
    return (
      <form onSubmit={handleUnlock} className="max-w-sm space-y-4">
        <p className="text-sm text-theme-text-muted">
          Only this server&apos;s owner can {ownerCan}.
        </p>
        <Field label="Admin passphrase" htmlFor={fieldId} error={error}>
          <Input
            id={fieldId}
            ref={fieldRef}
            type="password"
            autoComplete="current-password"
            value={passphrase}
            disabled={busy}
            aria-invalid={Boolean(error)}
            onChange={(event) => setPassphrase(event.target.value)}
          />
        </Field>
        <Button
          type="submit"
          variant="primary"
          loading={busy}
          loadingLabel="Unlocking"
          disabled={!passphrase.trim()}
        >
          Unlock
        </Button>
      </form>
    );
  }
  return null;
};
