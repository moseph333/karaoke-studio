/**
 * Before the host screen opens: which screen runs the show, and which copy of the night it
 * starts from (`utils/showNight`).
 *
 * Tabs of one browser are told apart by the tab lock (`useShowHostLock`); this tells devices
 * apart. The screen says it is there. When another device is the host it shows that the
 * show is run elsewhere, with a way to take it over (and what the server says of that
 * device: whether a song was on there), and takes over by itself once that device has gone
 * quiet between songs, as a waiting tab does. A device that went quiet in mid-song keeps
 * the show until somebody presses to take it: the server decides (`show_night._holder`). When this screen is the host it reads the
 * night the server holds and starts from it, or from this browser's own copy when that is
 * the same or ahead. A server that does not answer within a moment is not waited for: the
 * screen opens on its own copy, as it did before the server kept one.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadShowQueue, loadShowSavedAt, type ShowQueue } from '../utils/showQueue';
import {
  hostBeat,
  loadShowSync,
  readNight,
  showHostId,
  startsFromServer,
  type ShowSignupSettings,
} from '../utils/showNight';
import type { RouletteWheel } from '../utils/showRoulette';

/** How long the screen waits for the server before opening on its own copy. */
export const NIGHT_WAIT_MS = 2500;
/** How often a screen that is not the host asks whether the host is still there. */
export const ELSEWHERE_POLL_MS = 5000;

/** `reading`: asking the server. `here`: this screen runs the show. `elsewhere`: another
 *  device does. */
export type NightTurn = 'reading' | 'here' | 'elsewhere';

/** What the host screen opens with. */
export interface NightStart {
  hostId: string;
  /** The server's revision, which the first save is made on top of; null when the server
   *  did not answer. */
  rev: number | null;
  /** The sign-up settings as the server holds them; null when it did not answer. */
  signup: ShowSignupSettings | null;
  /** The server's night, when the screen starts from it instead of this browser's copy. */
  fromServer: {
    queue: ShowQueue;
    title: string;
    theme: string;
    turns: boolean;
    /** What the roulette's wheel holds. */
    wheel: RouletteWheel;
    savedAt: number;
    /** That night had a song on stage, which is waiting again in `queue`. */
    interrupted?: boolean;
  } | null;
  /** This screen is no longer the host (the server said so): it steps aside. */
  onLost: () => void;
}

/** What the server says of the device that runs the show, for one that does not. */
export interface OtherHost {
  /** A song was on stage there when it was last heard from. */
  playing: boolean;
  /** Seconds since it was heard from. */
  quiet: number;
}

export interface UseShowNight {
  turn: NightTurn;
  /** The device that has the show, while `turn` is `elsewhere`. */
  other: OtherHost | null;
  /** Null until `turn` is `here`. A new object each time the screen becomes the host. */
  start: NightStart | null;
  /** Counts the times this screen became the host: the host screen is mounted anew. */
  epoch: number;
  /** Takes the show from the device that has it. */
  takeOver: () => void;
}

function soon<T>(work: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), NIGHT_WAIT_MS);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

export function useShowNight(enabled: boolean): UseShowNight {
  const [turn, setTurn] = useState<NightTurn>('reading');
  const [start, setStart] = useState<NightStart | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [other, setOther] = useState<OtherHost | null>(null);
  // Tells an answer that arrives late from the one being waited for
  const asked = useRef(0);

  const begin = useCallback(async (take: boolean) => {
    const mine = ++asked.current;
    const hostId = showHostId();
    const beat = await soon(hostBeat(hostId, false, take), null);
    if (asked.current !== mine) return;
    if (beat && !beat.hostHere) {
      setStart(null);
      setOther({ playing: beat.hostPlaying, quiet: beat.hostQuiet });
      setTurn('elsewhere');
      return;
    }
    const server = beat ? await soon(readNight(hostId), null) : null;
    if (asked.current !== mine) return;
    const local = { queue: loadShowQueue(), savedAt: loadShowSavedAt(), sync: loadShowSync() };
    setStart({
      hostId,
      rev: server ? server.rev : null,
      signup: server ? server.signup : null,
      fromServer:
        server && startsFromServer(server, local)
          ? {
              queue: server.queue,
              title: server.title,
              theme: server.theme,
              turns: server.turns,
              wheel: server.wheel,
              savedAt: server.savedAt * 1000,
              interrupted: server.interrupted === true,
            }
          : null,
      onLost: () => {
        if (asked.current !== mine) return;
        asked.current += 1;
        setStart(null);
        // Told so by a save or a heartbeat that did not say what plays there: the next
        // poll does
        setOther(null);
        setTurn('elsewhere');
      },
    });
    setEpoch((count) => count + 1);
    setTurn('here');
  }, []);

  useEffect(() => {
    if (!enabled) {
      asked.current += 1;
      setStart(null);
      setTurn('reading');
      return;
    }
    void begin(false);
    return () => {
      asked.current += 1;
    };
  }, [enabled, begin]);

  // Waiting its turn: the host that has the show may close, and this screen then runs it
  useEffect(() => {
    if (!enabled || turn !== 'elsewhere') return;
    const timer = setInterval(() => void begin(false), ELSEWHERE_POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, turn, begin]);

  const takeOver = useCallback(() => void begin(true), [begin]);
  return { turn, other: turn === 'elsewhere' ? other : null, start, epoch, takeOver };
}
