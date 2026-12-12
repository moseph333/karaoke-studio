/**
 * A show's roulette, on the host screen (`utils/showRoulette`): drawing a song for a singer
 * who lets the wheel pick, and spinning the wheel for the room when that singer is up.
 *
 * The draw is the server's (`drawRoulette`). The spin is this screen's alone and needs no
 * server: the song was drawn when the singer joined the line. `spinFor` puts the wheel on
 * the stage (`scene`, which the player shows in place of its card), keeps the time, and when
 * the wheel stops marks the song as told (`reveal`), which is when the TV's cards, the
 * phones and this screen start naming it. `spinAgain` draws another song first, for a room
 * that will not have the one that came up.
 *
 * A spin is for the first singer waiting while nobody is on. It ends without telling the
 * song when that changes under it (the singer is moved or taken off); a singer started
 * during it has their song told by being on.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { apiFetch, readApiError } from '../api';
import {
  billedName,
  nextEntry,
  playingEntry,
  validShowQueue,
  type ShowAction,
  type ShowEntry,
  type ShowQueue,
  type ShowSource,
} from '../utils/showQueue';
import { showRoom } from '../utils/showRoom';
import {
  DEFAULT_WHEEL,
  SPIN_MS,
  SPIN_REDUCED_MS,
  reelRows,
  rouletteTaken,
  type RouletteWheel,
  type ShowRoulette,
} from '../utils/showRoulette';
import type { StageScene } from '../utils/stageLink';
import type { RequestBody } from '../apiSchema';

export const ROULETTE_AWAY = 'The wheel did not answer. Try again in a moment.';

/** A song the wheel drew, as a queue entry holds it: untold. */
export interface RouletteDraw {
  source: ShowSource;
  roulette: ShowRoulette;
}

/**
 * Draws a song for a singer. `taken` is what tonight's queue already holds
 * (`rouletteTaken`), which is not drawn, and `wheel` is what the wheel holds: karaoke
 * videos, the library, or both. Rejects with the reason in words: nothing is left to draw,
 * no video was found this time, or the server could not be reached.
 */
export async function drawRoulette(
  taken: readonly string[],
  wheel: RouletteWheel = DEFAULT_WHEEL
): Promise<RouletteDraw> {
  const res = await apiFetch('/api/show/roulette', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room: showRoom(), exclude: [...taken], wheel } satisfies RequestBody<
      '/api/show/roulette',
      'post'
    >),
  });
  if (!res.ok) throw new Error(await readApiError(res, ROULETTE_AWAY));
  const data = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  // Read as a queue entry is: the same checks apply to its song and to what the wheel says
  const [entry] = validShowQueue([
    {
      id: 'drawn',
      singer: 'drawn',
      status: 'waiting',
      source: data.source,
      roulette: { shown: false, key: data.key, song: data.song, reel: data.reel },
    },
  ]);
  if (!entry?.roulette) throw new Error(ROULETTE_AWAY);
  return { source: entry.source, roulette: entry.roulette };
}

/** The wheel as it turns for an entry. */
export interface RouletteSpin {
  entryId: string;
  /** Tells one spin from the next. */
  n: number;
  /** The wheel has stopped and the song is told. */
  landed: boolean;
}

export interface UseShowRouletteOptions {
  queue: ShowQueue;
  dispatch: React.Dispatch<ShowAction>;
  /** The night's name, shown with the wheel on the stage. */
  title: string;
  /** What the wheel holds, for a song drawn again. */
  wheel?: RouletteWheel;
}

export interface UseShowRoulette {
  /** The spin the room is watching, or has just watched: the first waiting singer's. */
  spin: RouletteSpin | null;
  /** Another song is being drawn for the singer who is up. */
  drawing: boolean;
  /** Why another song could not be drawn. */
  error: string | null;
  /** Spins the wheel for an entry the wheel drew a song for. */
  spinFor: (entry: ShowEntry) => void;
  /** Draws another song for the entry, then spins the wheel for it. */
  spinAgain: (entry: ShowEntry) => void;
  /** What the stage shows while the wheel is on it; null otherwise. */
  scene: StageScene | null;
}

const prefersReducedMotion = (): boolean =>
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

export function useShowRoulette({
  queue,
  dispatch,
  title,
  wheel = DEFAULT_WHEEL,
}: UseShowRouletteOptions): UseShowRoulette {
  const [spin, setSpin] = useState<RouletteSpin | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counter = useRef(0);
  const timer = useRef<number | null>(null);
  const queueNow = useRef(queue);
  queueNow.current = queue;
  const wheelNow = useRef(wheel);
  wheelNow.current = wheel;

  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const run = useCallback(
    (entryId: string) => {
      stop();
      const n = ++counter.current;
      setSpin({ entryId, n, landed: false });
      timer.current = window.setTimeout(
        () => {
          timer.current = null;
          setSpin((now) => (now && now.n === n ? { ...now, landed: true } : now));
          dispatch({ type: 'reveal', id: entryId });
        },
        prefersReducedMotion() ? SPIN_REDUCED_MS : SPIN_MS
      );
    },
    [dispatch, stop]
  );

  const spinFor = useCallback(
    (entry: ShowEntry) => {
      if (!entry.roulette) return;
      setError(null);
      run(entry.id);
    },
    [run]
  );

  const busy = useRef(false);
  const spinAgain = useCallback(
    (entry: ShowEntry) => {
      if (!entry.roulette || busy.current) return;
      busy.current = true;
      setDrawing(true);
      setError(null);
      drawRoulette(rouletteTaken(queueNow.current), wheelNow.current)
        .then((draw) => {
          // The singer may have been started or taken off while the wheel was asked
          const now = queueNow.current.find((e) => e.id === entry.id);
          if (now?.status !== 'waiting' || !now.roulette) return;
          dispatch({ type: 'redraw', id: entry.id, ...draw });
          run(entry.id);
        })
        .catch((err: unknown) => setError(err instanceof Error ? err.message : ROULETTE_AWAY))
        .finally(() => {
          busy.current = false;
          setDrawing(false);
        });
    },
    [dispatch, run]
  );

  // The singer the wheel is on stage for: the first one waiting, while nobody is on
  const next = playingEntry(queue) ? null : nextEntry(queue);
  const spun = spin && next?.id === spin.entryId && next.roulette ? next : null;
  // The line changed under the spin: it is over, and tells nothing
  const over = spin !== null && spun === null;
  useEffect(() => {
    if (!over) return;
    stop();
    setSpin(null);
  }, [over, stop]);

  const scene = useMemo<StageScene | null>(() => {
    if (!spin || !spun?.roulette) return null;
    return {
      kind: 'roulette',
      title,
      singer: billedName(spun),
      reel: reelRows(spun.roulette),
      spin: spin.n,
      landed: spin.landed,
    };
  }, [spin, spun, title]);

  return { spin: over ? null : spin, drawing, error, spinFor, spinAgain, scene };
}
