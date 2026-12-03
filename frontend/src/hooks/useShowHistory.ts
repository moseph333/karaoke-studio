/**
 * What the room's shows have sung, as the server wrote it down (`utils/showHistory`: the
 * nights, the singers and the songs sung most): read
 * when the host screen opens, again when `reloadKey` changes (the host signed in again),
 * a moment after a song is sung (`sung` goes up: the save that says so writes it down), and
 * when the window is come back to, at most twice a minute.
 *
 * A history that cannot be read stays as it was: the night never waits for it.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NO_HISTORY,
  fetchPastNight,
  fetchShowHistory,
  fetchSungBefore,
  removePastNight,
  type PastNightSong,
  type RemoveNightResult,
  type ShowHistory,
  type SungBefore,
} from '../utils/showHistory';

export interface UseShowHistory extends ShowHistory {
  /** One night's songs in the order they were sung; null when they could not be read. */
  readNight: (id: string) => Promise<PastNightSong[] | null>;
  /** What somebody of this name has sung here; null when the server could not say. */
  sungBefore: (name: string) => Promise<SungBefore[] | null>;
  /** Takes a night out of the history. */
  remove: (id: string) => Promise<RemoveNightResult>;
}

/** The history is not read again on focus sooner than this after it was last read. */
export const HISTORY_FRESH_MS = 30_000;
/** How long after a song ends the history is read again: the save that writes the song down
 *  leaves a moment after the queue changes. */
export const AFTER_SONG_MS = 1500;

export function useShowHistory(room: string, reloadKey?: unknown, sung = 0): UseShowHistory {
  const [history, setHistory] = useState<ShowHistory>(NO_HISTORY);
  const [look, setLook] = useState(0);
  const readAt = useRef(0);
  // A history read before a night was removed must not replace what the removal answered
  const version = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const asked = ++version.current;
    readAt.current = Date.now();
    void fetchShowHistory(room).then((read) => {
      if (read && mounted.current && asked === version.current) setHistory(read);
    });
  }, [room, reloadKey, look]);

  const firstSung = useRef(sung);
  useEffect(() => {
    if (sung === firstSung.current) return;
    firstSung.current = sung;
    const timer = setTimeout(() => setLook((n) => n + 1), AFTER_SONG_MS);
    return () => clearTimeout(timer);
  }, [sung]);

  useEffect(() => {
    const seen = () => {
      if (Date.now() - readAt.current >= HISTORY_FRESH_MS) setLook((n) => n + 1);
    };
    window.addEventListener('focus', seen);
    return () => window.removeEventListener('focus', seen);
  }, []);

  const readNight = useCallback((id: string) => fetchPastNight(room, id), [room]);
  const sungBefore = useCallback((name: string) => fetchSungBefore(room, name), [room]);
  const remove = useCallback(
    async (id: string) => {
      const result = await removePastNight(room, id);
      if (result.ok && mounted.current) {
        version.current += 1;
        readAt.current = Date.now();
        setHistory(result.history);
      }
      return result;
    },
    [room]
  );

  return { ...history, readNight, sungBefore, remove };
}
