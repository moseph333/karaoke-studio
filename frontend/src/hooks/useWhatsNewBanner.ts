/**
 * Whether to show the What's new banner, and how to put it away.
 *
 * The running version comes from GET /api/health. A first visit stores it and shows
 * nothing. A later visit whose stored version is older fetches GET /api/whats-new for the
 * features the banner names. Dismissing the banner or opening the page stores the running
 * version.
 */

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import type { WhatsNewNotes } from '../types';
import { bannerMessage, releaseForBanner } from '../utils/whatsNewBanner';
import {
  bannerShouldShow,
  markWhatsNewSeen,
  readWhatsNewSeen,
  versionCore,
} from '../utils/whatsNewSeen';

export interface WhatsNewBannerState {
  visible: boolean;
  message: string;
  dismiss: () => void;
}

export function useWhatsNewBanner(enabled: boolean, pageOpen = false): WhatsNewBannerState {
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState('');
  const [running, setRunning] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    (async () => {
      try {
        const health = await apiFetch('/api/health', { cache: 'no-store' });
        if (!health.ok) return;
        const status = (await health.json()) as { version?: unknown };
        const healthVersion = typeof status.version === 'string' ? status.version.trim() : '';
        if (!healthVersion || !active) return;
        let notes: WhatsNewNotes | null = null;
        try {
          const res = await apiFetch('/api/whats-new', { cache: 'no-store' });
          if (res.ok) notes = (await res.json()) as WhatsNewNotes;
        } catch {
          notes = null;
        }
        if (!active) return;
        // A checkout without tags reports a commit hash. The changelog's newest release is
        // the version a singer is running.
        const version = versionCore(healthVersion) ?? notes?.releases[0]?.version ?? '';
        if (!version) return;
        setRunning(version);
        const seen = readWhatsNewSeen();
        if (seen === null || pageOpen) {
          markWhatsNewSeen(version);
          setVisible(false);
          return;
        }
        if (!bannerShouldShow(version, seen)) return;
        const release = notes ? releaseForBanner(notes.releases, version) : null;
        setMessage(bannerMessage(version, release));
        setVisible(true);
      } catch {
        // Offline: no banner
      }
    })();
    return () => {
      active = false;
    };
  }, [enabled, pageOpen]);

  const dismiss = useCallback(() => {
    if (running) markWhatsNewSeen(running);
    setVisible(false);
  }, [running]);

  return { visible, message, dismiss };
}
