/**
 * The Server settings page's talk with the server: whether the page is on, unlocking it with
 * the admin passphrase (`useAdminPage`), reading every setting and saving the owner's
 * changes.
 *
 * The admin routes answer 403, never 401, so a refusal here never signs the studio out.
 */

import { useCallback } from 'react';
import { apiFetch, readApiError } from '../api';
import type { ServerSettingsState } from '../types';
import { adminHeaders } from '../utils/adminSession';
import type { SettingDraft } from '../utils/serverSettings';
import { useAdminPage, type AdminPagePhase, type AdminPageSource } from './useAdminPage';
import { refreshCapabilities } from './useCapabilities';
import type { RequestBody } from '../apiSchema';

export type ServerSettingsPhase = AdminPagePhase;

function isSettingsState(value: unknown): value is ServerSettingsState {
  const data = value as Partial<ServerSettingsState> | null;
  return Boolean(
    data &&
    typeof data === 'object' &&
    data.settings &&
    typeof data.settings === 'object' &&
    data.cloud &&
    typeof data.cloud === 'object'
  );
}

const SETTINGS: AdminPageSource<ServerSettingsState> = {
  path: () => '/api/admin/settings',
  isValid: isSettingsState,
  notRead: 'The settings could not be read',
};

export function useServerSettings(open: boolean) {
  const page = useAdminPage(open, SETTINGS);
  const { setData, setError, setBusy, lock } = page;

  /** Saves the draft; true when the server took it. The studio's pickers then ask the server
   * again what it offers. */
  const save = useCallback(
    async (draft: SettingDraft): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const res = await apiFetch('/api/admin/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...adminHeaders() },
          body: JSON.stringify({ values: draft } satisfies RequestBody<
            '/api/admin/settings',
            'put'
          >),
        });
        if (res.status === 403) {
          lock('Enter the admin passphrase again to save your changes.');
          return false;
        }
        if (!res.ok) throw new Error(await readApiError(res, 'The settings could not be saved'));
        const data: unknown = await res.json();
        if (isSettingsState(data)) setData(data);
        void refreshCapabilities();
        return true;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'The settings could not be saved');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [setData, setError, setBusy, lock]
  );

  return {
    phase: page.phase,
    state: page.data,
    error: page.error,
    busy: page.busy,
    unlock: page.unlock,
    save,
    reload: page.reload,
  };
}
