/**
 * Says when a song this browser is waiting for has ended (`utils/readyNotice`).
 *
 * While the list holds a song, the server is asked about each every few seconds: in the
 * library, in another song's studio and in a background tab alike, which is where the
 * progress screen's own polling stops. A song that is ready, failed or turned out to be a
 * whole album leaves the list and is announced once:
 *
 * - the song on screen, in a tab that is being looked at: nothing, the screen itself changes;
 * - any other song: a toast with a button that opens it (kept up until it is read when the
 *   tab was in the background);
 * - a tab in the background: its title says so until it is looked at, and the browser shows
 *   a notice when the person asked for one.
 *
 * A song that was cancelled or deleted leaves the list quietly.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { useToast } from './useToast';
import {
  OPEN_SONG_MESSAGE,
  SONG_FINISHED_EVENT,
  WATCH_CHANGED_EVENT,
  outcomeKind,
  outcomeText,
  showSystemNotice,
  stillBeingMade,
  unwatchSong,
  watchedSongs,
  type SongOutcome,
} from '../utils/readyNotice';

/** How often the awaited songs are asked about. */
export const READY_POLL_MS = 5000;
const SEEN_TOAST_MS = 10_000;

export interface UseReadyNoticeOptions {
  /** The song on screen, which shows its own progress and its own ending. */
  openSongId?: string;
  /** False while nobody is signed in: the server would only turn the questions away. */
  enabled?: boolean;
  /** Opens a song from its toast or its notice. */
  onOpenSong: (songId: string) => void;
  /** The song on screen ended while its tab was in the background: fetch it now. */
  onOpenSongFinished?: () => void;
}

export interface UseReadyNoticeReturn {
  /** What the tab is called until it is looked at again, after a song ended behind it. */
  tabNote: string | null;
}

export function useReadyNotice({
  openSongId,
  enabled = true,
  onOpenSong,
  onOpenSongFinished,
}: UseReadyNoticeOptions): UseReadyNoticeReturn {
  const { toast } = useToast();
  const [waiting, setWaiting] = useState(() => watchedSongs().length > 0);
  const [tabNote, setTabNote] = useState<string | null>(null);
  const busyRef = useRef(false);
  const latest = useRef({ openSongId, onOpenSong, onOpenSongFinished });
  useEffect(() => {
    latest.current = { openSongId, onOpenSong, onOpenSongFinished };
  });

  // The list changes from elsewhere (a song started, the list cleared at sign-out, another tab)
  useEffect(() => {
    const sync = () => setWaiting(watchedSongs().length > 0);
    window.addEventListener(WATCH_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(WATCH_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const announce = useCallback(
    (outcome: SongOutcome) => {
      const {
        openSongId: open,
        onOpenSong: openSong,
        onOpenSongFinished: refresh,
      } = latest.current;
      const text = outcomeText(outcome);
      const onScreen = outcome.id === open;
      const hidden = document.hidden;
      window.dispatchEvent(new CustomEvent(SONG_FINISHED_EVENT, { detail: { id: outcome.id } }));
      if (onScreen) {
        // Its own screen shows the ending; behind another tab it has stopped asking
        refresh?.();
        if (!hidden) return;
      }
      if (hidden) {
        setTabNote(text.tab);
        void showSystemNotice(outcome, () => openSong(outcome.id));
      }
      if (!onScreen) {
        toast.show(
          text.toast,
          outcome.kind === 'failed' ? 'error' : 'success',
          // Raised behind another tab, it waits there to be read
          hidden ? 0 : SEEN_TOAST_MS,
          { label: 'Open the song', onClick: () => openSong(outcome.id) }
        );
      }
    },
    [toast]
  );

  const check = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      for (const id of watchedSongs()) {
        let res: Response;
        try {
          res = await apiFetch(`/api/project/${encodeURIComponent(id)}/status`);
        } catch {
          return; // The server cannot be reached: the next round asks again
        }
        if (res.status === 401) return; // Signed out: the sign-in dialog is showing
        if (res.status === 404) {
          unwatchSong(id); // Deleted meanwhile
          continue;
        }
        if (!res.ok) continue;
        const status: { status?: string; title?: string | null } | null = await res
          .json()
          .catch(() => null);
        if (!status?.status || stillBeingMade(status.status)) continue;
        unwatchSong(id);
        const kind = outcomeKind(status.status);
        if (kind) announce({ id, title: status.title ?? '', kind });
      }
    } finally {
      busyRef.current = false;
    }
  }, [announce]);

  useEffect(() => {
    if (!waiting || !enabled) return;
    const timer = window.setInterval(() => void check(), READY_POLL_MS);
    // Browsers slow a background tab's timers down: catch up the moment it is looked at
    const onVisible = () => {
      if (!document.hidden) void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [waiting, enabled, check]);

  // The tab's note goes once the tab has been looked at
  useEffect(() => {
    if (!tabNote) return;
    const clear = () => {
      if (!document.hidden) setTabNote(null);
    };
    clear();
    document.addEventListener('visibilitychange', clear);
    window.addEventListener('focus', clear);
    return () => {
      document.removeEventListener('visibilitychange', clear);
      window.removeEventListener('focus', clear);
    };
  }, [tabNote]);

  // A notice the service worker drew passes its press back to the page
  useEffect(() => {
    const worker = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    if (!worker?.addEventListener) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; song?: unknown } | null;
      if (data?.type === OPEN_SONG_MESSAGE && typeof data.song === 'string') {
        latest.current.onOpenSong(data.song);
      }
    };
    worker.addEventListener('message', onMessage);
    return () => worker.removeEventListener('message', onMessage);
  }, []);

  return { tabNote };
}
