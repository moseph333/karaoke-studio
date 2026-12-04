/**
 * Songs to start with, for somebody who does not know what to sing (`GET
 * /api/search/picks`): songs other people made here, a page of the studio's list of songs
 * everybody knows, and Deezer's chart. Nothing is asked for until the lists are opened, so
 * the home screen sends nothing to Deezer by itself. "Show others" asks for the next page of
 * the list; the songs on screen stay until the new ones arrive.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import type { ReadySongPick, SongPick, SongPicksResponse } from '../types';
import { coverArt } from '../utils/coverArt';

/** Lists older than this are asked for again when they are opened: a preview link stops
 * working a quarter of an hour after the server got it. */
export const PICKS_FRESH_MS = 5 * 60_000;

export type PicksPhase = 'idle' | 'loading' | 'done' | 'error';

export interface SongPicksState {
  open: boolean;
  phase: PicksPhase;
  /** Made here by other people: each opens at once. */
  ready: SongPick[];
  /** A page of the songs everybody knows. */
  standards: SongPick[];
  /** Deezer's chart. */
  popular: SongPick[];
  page: number;
  pages: number;
}

export interface UseSongPicks extends SongPicksState {
  show: () => void;
  hide: () => void;
  /** The next page of the songs everybody knows. */
  showOthers: () => void;
  /** Asks again for what did not arrive. */
  retry: () => void;
}

const EMPTY: SongPicksState = {
  open: false,
  phase: 'idle',
  ready: [],
  standards: [],
  popular: [],
  page: 0,
  pages: 1,
};

const list = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);

function readySong(song: ReadySongPick): SongPick {
  return {
    id: song.id,
    title: song.title,
    artist: song.artist ?? '',
    duration: song.duration,
    url: '',
    thumbnail: coverArt(song)?.src ?? null,
    project_id: song.project_id,
    project_status: song.project_status,
  };
}

/** The three lists with each song once: a song that is ready here is not offered again
 * further down, and a chart song that is also among the standards is left to them. */
export function arrangePicks(
  data: SongPicksResponse
): Pick<SongPicksState, 'ready' | 'standards' | 'popular'> {
  const ready = list(data.ready).map(readySong);
  const shown = new Set(ready.map((song) => song.id));
  const fresh = (song: SongPick) => {
    if (shown.has(song.id) || (song.project_id && shown.has(song.project_id))) return false;
    shown.add(song.id);
    return true;
  };
  const standards = list(data.standards).filter(fresh);
  return { ready, standards, popular: list(data.popular).filter(fresh) };
}

/** @param user the nickname asking: their own songs and favourites are not offered */
export function useSongPicks(user = ''): UseSongPicks {
  const [state, setState] = useState<SongPicksState>(EMPTY);
  const stateRef = useRef(state);
  stateRef.current = state;
  const request = useRef<AbortController | null>(null);
  const loadedAt = useRef(0);
  const wantedPage = useRef(0);

  const load = useCallback(
    (page: number) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      wantedPage.current = page;
      setState((s) => ({ ...s, open: true, phase: 'loading' }));
      const params = new URLSearchParams({ page: String(page) });
      if (user.trim()) params.set('user', user.trim());
      apiFetch(`/api/search/picks?${params.toString()}`, { signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error('Picks failed');
          const data = (await res.json()) as SongPicksResponse;
          if (controller.signal.aborted) return;
          loadedAt.current = Date.now();
          setState((s) => ({
            ...s,
            phase: 'done',
            ...arrangePicks(data),
            page: typeof data.page === 'number' ? data.page : page,
            pages: typeof data.pages === 'number' && data.pages > 0 ? data.pages : 1,
          }));
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          // The songs already listed stay; the failure is said above them
          setState((s) => ({ ...s, phase: 'error' }));
        });
    },
    [user]
  );

  const show = useCallback(() => {
    const current = stateRef.current;
    const isFresh = current.phase === 'done' && Date.now() - loadedAt.current < PICKS_FRESH_MS;
    if (isFresh) setState((s) => ({ ...s, open: true }));
    else if (!(current.open && current.phase === 'loading')) load(current.page);
  }, [load]);

  const hide = useCallback(() => {
    request.current?.abort();
    setState((s) => ({ ...s, open: false, phase: s.phase === 'loading' ? 'idle' : s.phase }));
  }, []);

  const showOthers = useCallback(() => {
    const { page, pages } = stateRef.current;
    load((page + 1) % pages);
  }, [load]);

  const retry = useCallback(() => load(wantedPage.current), [load]);

  useEffect(() => () => request.current?.abort(), []);

  return { ...state, show, hide, showOthers, retry };
}
