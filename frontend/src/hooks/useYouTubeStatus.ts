/**
 * Whether YouTube is failing on this server now (GET /api/youtube/status), for the home
 * screen's heads-up. Asked when the home screen opens and again every few minutes while it
 * stays open; a request that fails says nothing, so the notice only shows when the server
 * itself says downloads are failing.
 */

import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import type { YouTubeStatus } from '../types';

export const YOUTUBE_STATUS_EVERY_MS = 3 * 60 * 1000;

function isYouTubeStatus(value: unknown): value is YouTubeStatus {
  if (!value || typeof value !== 'object') return false;
  const status = value as Record<string, unknown>;
  return (
    typeof status.downloads_failing === 'boolean' && typeof status.search_failing === 'boolean'
  );
}

export async function loadYouTubeStatus(): Promise<YouTubeStatus | null> {
  try {
    const res = await apiFetch('/api/youtube/status');
    if (!res.ok) return null;
    const data: unknown = await res.json();
    return isYouTubeStatus(data) ? data : null;
  } catch {
    return null;
  }
}

/** The server's last answer, or null before it answered or when it could not be asked. */
export function useYouTubeStatus(enabled = true): YouTubeStatus | null {
  const [status, setStatus] = useState<YouTubeStatus | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const ask = () => {
      void loadYouTubeStatus().then((value) => {
        if (active && value) setStatus(value);
      });
    };
    ask();
    const timer = window.setInterval(ask, YOUTUBE_STATUS_EVERY_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [enabled]);

  return status;
}
