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
 *
 * It then keeps asking, and the server's late answer is taken up without the host screen
 * being mounted anew wherever that could cost something (`adopt`): a mount stops the song on
 * stage. Sign-up by phone, the remote and the stats, which need the server's copy, used to
 * stay away for the whole night after one slow answer.
 *
 * A browser that has never run a show here and opens the main one (`hostsForTheFirstTime`)
 * first reads what the server keeps, without saying it is the host. When that is a night
 * somebody saved, the screen asks whose show this is (`whose`, `show/ShowWhichShow`) before
 * it touches it: a friend hosting at home used to land in the owner's night, and a
 * heartbeat alone would have taken the room from a host between two songs.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadShowQueue, loadShowSavedAt, loadShowTitle, type ShowQueue } from '../utils/showQueue';
import {
  hostBeat,
  hostsForTheFirstTime,
  loadShowSync,
  readNight,
  showHostId,
  startsFromServer,
  type ShowNight,
  type ShowSignupSettings,
} from '../utils/showNight';
import type { RouletteWheel } from '../utils/showRoulette';
import { MAIN_ROOM, rememberRoom, showRoom } from '../utils/showRoom';

/** How long the screen waits for the server before opening on its own copy. */
export const NIGHT_WAIT_MS = 2500;
/** How often a screen that is not the host asks whether the host is still there. */
export const ELSEWHERE_POLL_MS = 5000;
/** How often a screen that opened without the server asks for it again. */
export const NIGHT_RETRY_MS = 5000;

/** `reading`: asking the server. `here`: this screen runs the show. `elsewhere`: another
 *  device does. `whose`: the server keeps a main show and this browser has never run one
 *  here, so it is asked whether that show is its own to run. */
export type NightTurn = 'reading' | 'here' | 'elsewhere' | 'whose';

/** The main show as the server keeps it, for a browser that is asked whether to run it. */
export interface KeptShow {
  title: string;
  /** When it was last saved, in milliseconds; 0 when nobody knows. */
  savedAt: number;
  waiting: number;
  sung: number;
}

function keptShow(night: ShowNight): KeptShow {
  return {
    title: night.title,
    savedAt: night.savedAt * 1000,
    waiting: night.queue.filter((entry) => entry.status === 'waiting').length,
    sung: night.queue.filter((entry) => entry.status === 'done').length,
  };
}

/** What the host screen opens with. */
export interface NightStart {
  hostId: string;
  /** The server's revision, which the first save is made on top of; null when the server
   *  did not answer. */
  rev: number | null;
  /** The sign-up settings as the server holds them; null when it did not answer. */
  signup: ShowSignupSettings | null;
  /** `rev` and `signup` came after the screen had opened without them: the night as it
   *  stands on this screen is the one to save, whatever this browser last noted. */
  late?: boolean;
  /** The server answered late with a night of its own while this screen had been changed:
   *  neither is written over the other, so this screen stays on its own copy. When the
   *  server's was saved, in milliseconds. */
  differs?: number;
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
  /** The main show the server keeps, while `turn` is `whose`. */
  kept: KeptShow | null;
  /** The answer to `whose`: this browser runs the main show, now and from now on. */
  runMainShow: () => void;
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
  const [kept, setKept] = useState<KeptShow | null>(null);
  // Tells an answer that arrives late from the one being waited for
  const asked = useRef(0);
  // What this browser held when the screen opened without the server: a late answer may
  // replace it only while it is still that
  const opened = useRef('');

  const begin = useCallback(async (take: boolean) => {
    const mine = ++asked.current;
    const hostId = showHostId();
    // Never ran a show here: what the server keeps is read first, which claims nothing.
    // With no answer the screen opens on its own copy and asks again (`adopt`)
    const firstTime = !take && hostsForTheFirstTime();
    const found = firstTime ? await soon(readNight(hostId), null) : null;
    if (asked.current !== mine) return;
    if (found && found.rev > 0) {
      setStart(null);
      setKept(keptShow(found));
      setTurn('whose');
      return;
    }
    const beat = firstTime && !found ? null : await soon(hostBeat(hostId, false, take), null);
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
    opened.current = JSON.stringify([local.queue, loadShowTitle()]);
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
    // The room "Run a show" opens from now on. Not while the server has not answered: a
    // browser new to the main show is still to be asked
    if (server) rememberRoom(showRoom());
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

  // Opened without the server: ask again until it answers, and take its answer up
  const unanswered = turn === 'here' && start !== null && start.rev === null && !start.differs;
  useEffect(() => {
    if (!enabled || !unanswered) return;
    const mine = asked.current;
    let asking = false;
    const adopt = async () => {
      if (asking) return;
      asking = true;
      try {
        const hostId = showHostId();
        const queue = loadShowQueue();
        if (hostsForTheFirstTime()) {
          // As at opening: asked before the heartbeat that would make it the host
          const found = await readNight(hostId);
          if (asked.current !== mine || !found) return;
          if (found.rev > 0) {
            asked.current += 1;
            setStart(null);
            setKept(keptShow(found));
            setTurn('whose');
            return;
          }
        }
        const playing = queue.some((entry) => entry.status === 'playing');
        const beat = await hostBeat(hostId, playing, false);
        if (asked.current !== mine || !beat) return;
        if (!beat.hostHere) {
          // Another screen has the show on the server: one host, as when a save says so
          asked.current += 1;
          setStart(null);
          setOther({ playing: beat.hostPlaying, quiet: beat.hostQuiet });
          setTurn('elsewhere');
          return;
        }
        const server = await readNight(hostId);
        if (asked.current !== mine || !server) return;
        const local = { queue: loadShowQueue(), savedAt: loadShowSavedAt(), sync: loadShowSync() };
        const untouched = JSON.stringify([local.queue, loadShowTitle()]) === opened.current;
        if (!startsFromServer(server, local)) {
          // The same night on both sides, or this browser's is the later one: the screen
          // stays as it is and starts saving
          setStart((now) => now && { ...now, rev: server.rev, signup: server.signup, late: true });
          rememberRoom(showRoom());
          return;
        }
        if (!untouched) {
          setStart((now) => now && { ...now, differs: server.savedAt * 1000 });
          return;
        }
        // The server's night is ahead and nothing was done here: nothing is on stage and
        // nothing typed is lost, so the screen opens on it as it would have at first
        setStart(
          (now) =>
            now && {
              ...now,
              rev: server.rev,
              signup: server.signup,
              fromServer: {
                queue: server.queue,
                title: server.title,
                theme: server.theme,
                turns: server.turns,
                wheel: server.wheel,
                savedAt: server.savedAt * 1000,
                interrupted: server.interrupted === true,
              },
            }
        );
        setEpoch((count) => count + 1);
        rememberRoom(showRoom());
      } finally {
        asking = false;
      }
    };
    const timer = setInterval(() => void adopt(), NIGHT_RETRY_MS);
    return () => clearInterval(timer);
  }, [enabled, unanswered]);

  const takeOver = useCallback(() => void begin(true), [begin]);
  const runMainShow = useCallback(() => {
    rememberRoom(MAIN_ROOM);
    setTurn('reading');
    void begin(false);
  }, [begin]);
  return {
    turn,
    other: turn === 'elsewhere' ? other : null,
    start,
    epoch,
    takeOver,
    kept: turn === 'whose' ? kept : null,
    runMainShow,
  };
}
