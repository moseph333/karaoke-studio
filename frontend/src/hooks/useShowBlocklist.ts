/**
 * A show's do-not-play list as the server holds it (`utils/showBlocklist`): read when the
 * host screen opens and again when `reloadKey` changes (the host signed in again), then kept
 * in step by what each addition and removal answers.
 *
 * A host screen is open for a whole night, and the list may be changed from another one
 * (the owner at home, the bar's office). It is read again when the window is come back to,
 * at most twice a minute. A list that cannot be read stays as it was: the marks on the host
 * screen are a help, and the server holds guests to the list whatever this screen knows.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addToBlocklist,
  fetchBlocklist,
  removeFromBlocklist,
  type BlockEntry,
  type BlockKind,
  type BlocklistResult,
} from '../utils/showBlocklist';

export interface UseShowBlocklist {
  blocked: BlockEntry[];
  /** Whether the list has been read: until then nothing can be said to be on it or not. */
  loaded: boolean;
  add: (kind: BlockKind, words: string) => Promise<BlocklistResult>;
  remove: (id: string) => Promise<BlocklistResult>;
}

/** The list is not read again on focus sooner than this after it was last read. */
export const BLOCKLIST_FRESH_MS = 30_000;

export function useShowBlocklist(room: string, reloadKey?: unknown): UseShowBlocklist {
  const [blocked, setBlocked] = useState<BlockEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [look, setLook] = useState(0);
  const readAt = useRef(0);
  // A list read before a change must not replace the list that change answered with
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
    void fetchBlocklist(room).then((list) => {
      if (!list || !mounted.current || asked !== version.current) return;
      setBlocked(list);
      setLoaded(true);
    });
  }, [room, reloadKey, look]);

  useEffect(() => {
    const seen = () => {
      if (Date.now() - readAt.current >= BLOCKLIST_FRESH_MS) setLook((n) => n + 1);
    };
    window.addEventListener('focus', seen);
    return () => window.removeEventListener('focus', seen);
  }, []);

  const keep = useCallback((result: BlocklistResult): BlocklistResult => {
    if (result.ok && mounted.current) {
      version.current += 1;
      readAt.current = Date.now();
      setBlocked(result.blocked);
      setLoaded(true);
    }
    return result;
  }, []);

  const add = useCallback(
    (kind: BlockKind, words: string) => addToBlocklist(room, kind, words).then(keep),
    [room, keep]
  );
  const remove = useCallback(
    (id: string) => removeFromBlocklist(room, id).then(keep),
    [room, keep]
  );

  return { blocked, loaded, add, remove };
}
