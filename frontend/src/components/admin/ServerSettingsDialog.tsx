/**
 * Server Settings
 *
 * The owner's page: which options this server offers everyone (song loops and their video
 * models, the stem qualities, the cloud, limits, the song search) and their defaults. It
 * opens locked; the admin passphrase (the server's ADMIN_PASSWORD) unlocks it for this
 * browser. Changes are saved together and apply as soon as they are saved, without a
 * restart. Leaving with changes that are not saved asks first: closing used to drop them
 * without a word.
 */

import React, { useEffect, useRef, useState } from 'react';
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

  // Where the owner asked to go with changes not saved: the footer asks before it happens
  const [leaving, setLeaving] = useState<'close' | 'stats' | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const askedFromRef = useRef<HTMLElement | null>(null);

  // A page opened again starts from what the server has, not from an old draft
  useEffect(() => {
    if (isOpen) return;
    setDraft({});
    setLeaving(null);
  }, [isOpen]);

  useEffect(() => {
    if (leaving) keepRef.current?.focus();
  }, [leaving]);

  const go = (to: 'close' | 'stats') => {
    setLeaving(null);
    if (to === 'stats') onOpenStats?.();
    else onClose();
  };
  const keepEditing = () => {
    setLeaving(null);
    const from = askedFromRef.current;
    // After the question has gone, so the press that answered it lands nowhere else
    // (the footer's own buttons are drawn anew, so its Close stands in for either of them)
    window.setTimeout(() => {
      (from?.isConnected ? from : closeRef.current)?.focus();
    }, 0);
  };
  /** Close, Escape, the backdrop and Server stats all come through here. */
  const leave = (to: 'close' | 'stats') => {
    if (leaving) return keepEditing();
    if (changes === 0 || phase !== 'ready') return go(to);
    askedFromRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLeaving(to);
  };

  const handleSave = async () => {
    if (!changes || busy) return;
    // A number out of range stays in its field as typed, while the draft still holds the last
    // number that was in range ("450" on the way to "4500"). Saving then kept a number the
    // field did not show. Nothing is saved while a field is marked wrong: the keyboard goes
    // to it, and its note says what it takes.
    const wrong = document.querySelector<HTMLElement>(
      '[data-testid="server-settings-dialog"] [aria-invalid="true"]'
    );
    if (wrong) {
      wrong.focus();
      return;
    }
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
      onClose={() => leave('close')}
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
        description="What this server offers everyone who uses it. Changes apply as soon as you save them."
        descriptionId="server-settings-desc"
        onClose={() => leave('close')}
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

      {leaving ? (
        <DialogFooter>
          <div
            role="alertdialog"
            aria-labelledby="server-settings-leave"
            data-testid="server-settings-leave"
            className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-end"
          >
            <p id="server-settings-leave" className="text-sm text-theme-text sm:mr-auto">
              {changes === 1 ? '1 change is not saved.' : `${changes} changes are not saved.`}{' '}
              {leaving === 'stats' ? 'Go to Server stats without saving?' : 'Close without saving?'}
            </p>
            <Button variant="danger" fullWidth="mobile" onClick={() => go(leaving)}>
              Discard changes
            </Button>
            <Button ref={keepRef} variant="secondary" fullWidth="mobile" onClick={keepEditing}>
              Keep editing
            </Button>
          </div>
        </DialogFooter>
      ) : (
        <DialogFooter>
          {phase === 'ready' && changes > 0 && (
            <p className="self-center text-sm text-theme-text-muted tabular-nums sm:mr-auto">
              {changes === 1 ? '1 change not saved yet' : `${changes} changes not saved yet`}
            </p>
          )}
          {onOpenStats && (
            <Button variant="ghost" fullWidth="mobile" onClick={() => leave('stats')}>
              Server stats
            </Button>
          )}
          <Button
            ref={closeRef}
            variant="secondary"
            fullWidth="mobile"
            onClick={() => leave('close')}
          >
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
      )}
    </Dialog>
  );
};

export default ServerSettingsDialog;
