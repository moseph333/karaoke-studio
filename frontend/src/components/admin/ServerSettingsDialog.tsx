/**
 * Server Settings
 *
 * The owner's page: which options this server offers everyone (song loops and their video
 * models, the stem qualities, the cloud, limits, the song search) and their defaults. It
 * opens locked; the admin passphrase (the server's ADMIN_PASSWORD) unlocks it for this
 * browser. Changes are saved together and apply at once, without a restart.
 */

import React, { useEffect, useState } from 'react';
import { useServerSettings } from '../../hooks/useServerSettings';
import { useToast } from '../../hooks/useToast';
import type { ServerSettingValue } from '../../types';
import {
  SETTING_GROUPS,
  SettingDraft,
  changeCount,
  withChange,
  withReset,
} from '../../utils/serverSettings';
import { Button } from '../ui/Button';
import { Dialog, DialogFooter, DialogHeader } from '../ui/Dialog';
import { AdminGate } from './AdminGate';
import { SettingRow } from './SettingRow';

export interface ServerSettingsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Goes to the owner's other page, Server stats. */
  onOpenStats?: () => void;
}

export const ServerSettingsDialog: React.FC<ServerSettingsDialogProps> = ({
  isOpen,
  onClose,
  onOpenStats,
}) => {
  const { toast } = useToast();
  const { phase, state, error, busy, unlock, save, reload } = useServerSettings(isOpen);
  const [draft, setDraft] = useState<SettingDraft>({});
  const changes = changeCount(draft);

  // A page opened again starts from what the server has, not from an old draft
  useEffect(() => {
    if (!isOpen) setDraft({});
  }, [isOpen]);

  const handleSave = async () => {
    if (!changes || busy) return;
    if (await save(draft)) {
      setDraft({});
      toast.success('Server settings saved');
    }
  };

  const handleChange = (id: string, value: ServerSettingValue) => {
    if (state) setDraft((current) => withChange(state, current, id, value));
  };
  const handleReset = (id: string) => {
    if (state) setDraft((current) => withReset(state, current, id));
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      titleId="server-settings-title"
      descriptionId="server-settings-desc"
      size="3xl"
      dataModal="server-settings"
      showDragHandle
      testId="server-settings-dialog"
    >
      <DialogHeader
        title="Server settings"
        titleId="server-settings-title"
        description="What this server offers everyone who uses it. Changes apply at once."
        descriptionId="server-settings-desc"
        onClose={onClose}
        closeLabel="Close server settings"
      />

      <AdminGate
        open={isOpen}
        phase={phase}
        error={error}
        busy={busy}
        onUnlock={unlock}
        onRetry={() => void reload()}
        fieldId="server-settings-passphrase"
        ownerCan="change its settings"
        without="its settings cannot be changed"
      />

      {phase === 'ready' && state && (
        <>
          <div className="space-y-6">
            {SETTING_GROUPS.map((group) => (
              <section key={group.id} aria-labelledby={`server-settings-${group.id}`}>
                <h3
                  id={`server-settings-${group.id}`}
                  className="ks-display border-b-2 border-theme-border pb-1 text-[24px] text-theme-text"
                >
                  {group.title}
                </h3>
                <ul className="divide-y divide-theme-border-subtle">
                  {group.settings
                    .filter((setting) => state.settings[setting.id])
                    .map((setting) => (
                      <SettingRow
                        key={setting.id}
                        setting={setting}
                        state={state}
                        draft={draft}
                        disabled={busy}
                        onChange={handleChange}
                        onReset={handleReset}
                      />
                    ))}
                </ul>
              </section>
            ))}
          </div>
          {error && (
            <p role="alert" className="mt-4 text-sm text-theme-danger">
              {error}
            </p>
          )}
        </>
      )}

      <DialogFooter>
        {phase === 'ready' && changes > 0 && (
          <p className="self-center text-sm text-theme-text-muted tabular-nums sm:mr-auto">
            {changes === 1 ? '1 change not saved yet' : `${changes} changes not saved yet`}
          </p>
        )}
        {onOpenStats && (
          <Button variant="ghost" fullWidth="mobile" onClick={onOpenStats}>
            Server stats
          </Button>
        )}
        <Button variant="secondary" fullWidth="mobile" onClick={onClose}>
          Close
        </Button>
        {phase === 'ready' && (
          <Button
            variant="primary"
            fullWidth="mobile"
            loading={busy}
            loadingLabel="Saving"
            disabled={changes === 0}
            onClick={() => void handleSave()}
          >
            Save changes
          </Button>
        )}
      </DialogFooter>
    </Dialog>
  );
};

export default ServerSettingsDialog;
