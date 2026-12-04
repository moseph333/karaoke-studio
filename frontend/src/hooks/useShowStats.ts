/**
 * A venue's numbers for the host screen's stats page (`utils/showStats`): read when the page
 * opens, when another stretch of nights is picked, and when `reloadKey` changes (a song was
 * just sung while the page is open). Nothing is asked for while the page is closed.
 *
 * The numbers of the stretch before stay up while the next are on their way, so the page
 * does not empty and fill again each time a singer finishes.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchShowStats, type ShowStats, type StatStretch } from '../utils/showStats';

export interface UseShowStats {
  /** The numbers as last read, for the stretch they were read for; null before the first. */
  stats: ShowStats | null;
  /** Why they could not be read, when they could not. */
  error: string | null;
  loading: boolean;
  reload: () => void;
}

export function useShowStats(
  open: boolean,
  room: string,
  stretch: StatStretch,
  reloadKey?: unknown
): UseShowStats {
  const [stats, setStats] = useState<ShowStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [again, setAgain] = useState(0);
  // An answer that arrives after a newer question, or after the page closed, is dropped
  const asked = useRef(0);

  useEffect(() => {
    const id = ++asked.current;
    if (!open) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void fetchShowStats(room, stretch).then((result) => {
      if (id !== asked.current) return;
      setLoading(false);
      if (result.ok) {
        setStats(result.stats);
        setError(null);
      } else {
        setError(result.error);
      }
    });
  }, [open, room, stretch, reloadKey, again]);

  const reload = useCallback(() => setAgain((n) => n + 1), []);
  return { stats, error, loading, reload };
}
