/**
 * What the owner's pages share (Server settings, Server stats): whether the server has an
 * admin passphrase, unlocking with it, and reading the page's own data once unlocked.
 *
 * The admin routes answer 403, never 401, so a refusal here never signs the studio out. The
 * token the passphrase is traded for is kept in this browser (`utils/adminSession`), so a
 * page unlocked once opens unlocked, and so does the other page.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, readApiError } from '../api';
import { adminHeaders, clearAdminToken, setAdminToken } from '../utils/adminSession';
import type { RequestBody } from '../apiSchema';
import { tooManyTries } from '../utils/tooManyTries';

/** loading: asking the server · off: it has no admin passphrase · locked: the passphrase is
 * needed · ready: the page's data is shown · failed: the server could not be asked. */
export type AdminPagePhase = 'loading' | 'off' | 'locked' | 'ready' | 'failed';

export interface AdminPageSource<T> {
  /** Where the page's data is read from, asked afresh on every read. */
  path: () => string;
  /** Whether an answer is the page's data. */
  isValid: (value: unknown) => value is T;
  /** What to say when it could not be read: "The settings could not be read". */
  notRead: string;
}

export function useAdminPage<T>(open: boolean, source: AdminPageSource<T>) {
  const [phase, setPhase] = useState<AdminPagePhase>('loading');
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Answers that arrive after the page closed, or after a newer request, are dropped
  const request = useRef(0);
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const read = useCallback(async (id: number) => {
    const { path, isValid, notRead } = sourceRef.current;
    const res = await apiFetch(path(), { headers: adminHeaders() });
    if (id !== request.current) return;
    if (res.status === 403) {
      // The token ran out (or the passphrase changed): ask for the passphrase again
      clearAdminToken();
      setPhase('locked');
      return;
    }
    if (!res.ok) throw new Error(await readApiError(res, notRead));
    const body: unknown = await res.json();
    if (id !== request.current) return;
    if (!isValid(body)) throw new Error(notRead);
    setData(body);
    setPhase('ready');
  }, []);

  const load = useCallback(async () => {
    const id = ++request.current;
    setPhase('loading');
    setError(null);
    try {
      const res = await apiFetch('/api/admin/status', { headers: adminHeaders() });
      if (id !== request.current) return;
      if (!res.ok) throw new Error(await readApiError(res, 'The server could not be asked'));
      const status = (await res.json()) as { enabled?: boolean; authenticated?: boolean };
      if (id !== request.current) return;
      if (!status.enabled) return setPhase('off');
      if (!status.authenticated) return setPhase('locked');
      await read(id);
    } catch (err: unknown) {
      if (id !== request.current) return;
      setError(err instanceof Error ? err.message : 'The server could not be asked');
      setPhase('failed');
    }
  }, [read]);

  useEffect(() => {
    if (open) void load();
    else request.current += 1;
  }, [open, load]);

  /** Trades the admin passphrase for a token and shows the page. */
  const unlock = useCallback(
    async (password: string) => {
      const id = ++request.current;
      setBusy(true);
      setError(null);
      try {
        const res = await apiFetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password } satisfies RequestBody<'/api/admin/login', 'post'>),
        });
        if (!res.ok) {
          throw new Error(
            tooManyTries(res) ?? (await readApiError(res, 'Incorrect admin passphrase'))
          );
        }
        const body = (await res.json()) as { token?: string };
        if (!body.token) throw new Error('The server did not unlock this page');
        setAdminToken(body.token);
        await read(id);
      } catch (err: unknown) {
        if (id === request.current) {
          setError(err instanceof Error ? err.message : 'Incorrect admin passphrase');
        }
      } finally {
        setBusy(false);
      }
    },
    [read]
  );

  /** The server refused the token mid-page: the passphrase is asked for again, with why. */
  const lock = useCallback((message: string) => {
    clearAdminToken();
    setPhase('locked');
    setError(message);
  }, []);

  /** Reads the page's data again without leaving the page (the data on it stays up). */
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setBusy(true);
    setError(null);
    try {
      await read(id);
    } catch (err: unknown) {
      if (id === request.current) {
        setError(err instanceof Error ? err.message : sourceRef.current.notRead);
      }
    } finally {
      setBusy(false);
    }
  }, [read]);

  return {
    phase,
    data,
    setData,
    error,
    setError,
    busy,
    setBusy,
    unlock,
    lock,
    refresh,
    reload: load,
  };
}
