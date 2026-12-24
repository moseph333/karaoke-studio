/**
 * A show's house music: the room's list as the server holds it, and the player that puts
 * it on while nobody is singing (`utils/houseMusic` has the rules).
 *
 * **The list** is read when the host screen opens and again when `reloadKey` changes (the
 * host signed in again), every few seconds while a song's copy is being fetched, and when
 * the window is come back to. A song whose fetch the server never finished (`missing`) is
 * asked for once more by itself. A list that cannot be read stays as it was.
 *
 * **The player** is one `<audio>` element on the host screen (the screen renders it with
 * `audioProps`): this window is the one somebody has clicked in, so the browser lets it
 * make sound, and the sound leaves the same computer as the stage window's. It plays while
 * `houseWanted` says so. It comes up a moment after a song ends and goes down under the
 * next singer's count-in; once silent it is paused, not stopped, so it picks up where it
 * left off rather than playing the same opening bars after every singer. When the credits
 * roll it plays the closing song from the top, if the venue chose one.
 *
 * **A walk-up song** has an `<audio>` element of its own (`walkAudioProps`). "Call up"
 * starts the song the host picked for the singer who is next, from the top, and the house
 * music makes way for it. It plays until the host starts a song (it goes down under the
 * count-in, as the house music would), stops it, or the singer is no longer the one who is
 * next; when it is over without a song starting, the house music comes back.
 *
 * The level is set by a timer, not by animation frames: the host screen may be behind
 * another window, where frames stop and timers only slow down, and each step reads the
 * clock, so a slow timer still ends the fade on time.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import {
  HOUSE_APPLAUSE_MS,
  HOUSE_COUNT_FADE_MS,
  HOUSE_FADE_IN_MS,
  HOUSE_FADE_OUT_MS,
  HOUSE_POLL_MS,
  NO_HOUSE_MUSIC,
  WALK_UP_FADE_IN_MS,
  addAllHouseMusic,
  addHouseMusic,
  cleanHouseVolume,
  fadeLevel,
  fetchHouseMusic,
  fetchHouseTrackAgain,
  findAnotherHouseTrack,
  heardAfter,
  houseWanted,
  loadHouseChoice,
  nextHouseTrack,
  removeHouseMusic,
  removeWalkUp as removeWalkUpSong,
  saveHouseChoice,
  searchHouseMusic,
  setHouseClosing,
  setWalkUp as setWalkUpSong,
  walkUpOf,
  type HouseAddAllResult,
  type HouseFade,
  type HouseMusic,
  type HouseMusicResult,
  type HouseSearchResult,
  type HouseSong,
  type HouseTrack,
  type SongToSing,
  type WalkUp,
} from '../utils/houseMusic';

/** The list is not read again on focus sooner than this after it was last read. */
export const HOUSE_FRESH_MS = 30_000;
/** How often the level is set while the music comes or goes. */
const FADE_STEP_MS = 50;
/** A copy that will not play is given this long before the next song is tried. */
export const HOUSE_RETRY_MS = 5000;

export interface UseHouseMusicOptions {
  room: string;
  /** Changes when the list should be read again (the host signed in again). */
  reloadKey?: unknown;
  /** Somebody is on stage: called, counted in, singing or paused. */
  onStage: boolean;
  /** The stage window is counting the singer in. */
  countingIn: boolean;
  /** The song on stage has not started and cannot yet: its video is being copied. */
  waitingForSong: boolean;
  /** Which rolling of the credits is up, or null while none is. */
  credits: number | null;
  /** The songs people are about to sing, which the music leaves alone. */
  songs: SongToSing[];
  /** The singer who is next, whom "Call up" calls; null when nobody waits. */
  next?: { id: string; singer: string; partners?: readonly string[] } | null;
  /** The applause meter is still listening: the music stays down until it has finished. */
  listening?: boolean;
}

type AudioProps = Pick<
  React.AudioHTMLAttributes<HTMLAudioElement>,
  'src' | 'onEnded' | 'onError' | 'onPlaying'
> & { ref: React.RefObject<HTMLAudioElement> };

export interface UseHouseMusic {
  music: HouseMusic;
  /** The list has been read at least once. */
  loaded: boolean;
  on: boolean;
  setOn: (on: boolean) => void;
  volume: number;
  setVolume: (volume: number) => void;
  /** The song the player has, playing or waiting to pick up. */
  track: HouseTrack | null;
  /** The room hears it now. */
  sounding: boolean;
  /** It is about to: nobody is on stage, and the applause is being left its moment. */
  due: boolean;
  /** The browser would not start the sound, because nobody has clicked in this window
   *  since it opened. The next click or key press anywhere on the screen starts it. */
  held: boolean;
  /** Goes to another song of the list. */
  skip: () => void;
  /** Plays that song of the list from the top, now; nothing while the music may not sound. */
  playNow: (id: string) => void;
  search: (query: string) => Promise<HouseSearchResult>;
  add: (song: Pick<HouseSong, 'title' | 'artist' | 'duration'>) => Promise<HouseMusicResult>;
  /** A playlist's songs in one go. */
  addAll: (songs: Pick<HouseSong, 'title' | 'artist' | 'duration'>[]) => Promise<HouseAddAllResult>;
  remove: (id: string) => Promise<HouseMusicResult>;
  /** Takes a song of either list off this screen (and out of the player) without telling
   *  the server yet, or puts it back: a removal that can still be undone. */
  setAside: (id: string, on: boolean) => void;
  fetchAgain: (id: string) => Promise<HouseMusicResult>;
  /** The song has the wrong recording: the server looks for another. */
  another: (id: string) => Promise<HouseMusicResult>;
  setClosing: (id: string | null) => Promise<HouseMusicResult>;
  /** For the host screen's `<audio>` element; null while the player has no song. */
  audioProps: AudioProps | null;
  /** The walk-up song that has the room: whose it is, and the queue entry it was called
   *  for (null when the host only wanted to hear it). */
  walkUp: { track: WalkUp; entryId: string | null } | null;
  /** A walk-up song can start: nobody is on stage. */
  canWalkUp: boolean;
  /** Plays the walk-up song of the singer who is next, from the top. */
  callUp: (entry: { id: string; singer: string; partners?: readonly string[] }) => void;
  /** Plays a walk-up song for the host to hear which recording it is. */
  hearWalkUp: (id: string) => void;
  /** Takes the walk-up song down; the house music comes back. */
  stopWalkUp: () => void;
  setWalkUp: (
    singer: string,
    song: Pick<HouseSong, 'title' | 'artist' | 'duration'>
  ) => Promise<HouseMusicResult>;
  removeWalkUp: (id: string) => Promise<HouseMusicResult>;
  /** For the host screen's second `<audio>` element; null while no walk-up song is up. */
  walkAudioProps: AudioProps | null;
}

const NOTHING_ASIDE: ReadonlySet<string> = new Set();

/** The lists without the songs set aside. */
function withoutAside(music: HouseMusic, aside: ReadonlySet<string>): HouseMusic {
  if (aside.size === 0) return music;
  return {
    ...music,
    tracks: music.tracks.filter((track) => !aside.has(track.id)),
    walkUps: music.walkUps.filter((track) => !aside.has(track.id)),
    closing: music.closing !== null && aside.has(music.closing) ? null : music.closing,
  };
}

/**
 * An `<audio>` element's level, moved in a straight line over a time. `level` is how loud it
 * is before the host's volume (0 silent, 1 full). Once it reaches 0 the element is paused
 * and `onSilent` is told.
 */
function useFader(
  audioRef: React.RefObject<HTMLAudioElement>,
  volumeNow: React.MutableRefObject<number>,
  onSilent: () => void
) {
  const level = useRef(0);
  const fade = useRef<HouseFade | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const silent = useRef(onSilent);
  silent.current = onSilent;

  const apply = useCallback(() => {
    const element = audioRef.current;
    if (element) element.volume = Math.min(1, Math.max(0, level.current * volumeNow.current));
  }, [audioRef, volumeNow]);

  const stop = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    fade.current = null;
  }, []);

  const fadeTo = useCallback(
    (to: number, ms: number) => {
      stop();
      const settle = () => {
        level.current = to;
        apply();
        if (to === 0) {
          audioRef.current?.pause();
          silent.current();
        }
      };
      if (level.current === to || ms <= 0) {
        settle();
        return;
      }
      fade.current = { from: level.current, to, startedAt: performance.now(), ms };
      timer.current = setInterval(() => {
        const running = fade.current;
        if (!running) return;
        const now = performance.now();
        level.current = fadeLevel(running, now);
        apply();
        if (now >= running.startedAt + running.ms) {
          stop();
          settle();
        }
      }, FADE_STEP_MS);
    },
    [apply, stop, audioRef]
  );

  /** Silent at once, with nothing told: the element is gone or about to start over. */
  const reset = useCallback(() => {
    stop();
    level.current = 0;
  }, [stop]);

  useEffect(() => stop, [stop]);

  // One object for as long as the element is the same: effects depend on it
  return useMemo(() => ({ apply, fadeTo, reset }), [apply, fadeTo, reset]);
}

export function useHouseMusic({
  room,
  reloadKey,
  onStage,
  countingIn,
  waitingForSong,
  credits,
  songs,
  next = null,
  listening = false,
}: UseHouseMusicOptions): UseHouseMusic {
  // --- The list ---------------------------------------------------------------------------
  const [kept, setMusic] = useState<HouseMusic>(NO_HOUSE_MUSIC);
  // Songs the host removed a moment ago, while the notice that offers Undo is up: to this
  // screen and its player they are off the list already, and the server is told when the
  // notice leaves (`remove`, `removeWalkUp`)
  const [aside, setAsideIds] = useState<ReadonlySet<string>>(NOTHING_ASIDE);
  const music = useMemo(() => withoutAside(kept, aside), [kept, aside]);
  const setAside = useCallback((id: string, on: boolean) => {
    setAsideIds((current) => {
      if (current.has(id) === on) return current;
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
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
    void fetchHouseMusic(room).then((list) => {
      if (!list || !mounted.current || asked !== version.current) return;
      setMusic(list);
      setLoaded(true);
    });
  }, [room, reloadKey, look]);

  useEffect(() => {
    const seen = () => {
      if (Date.now() - readAt.current >= HOUSE_FRESH_MS) setLook((n) => n + 1);
    };
    window.addEventListener('focus', seen);
    return () => window.removeEventListener('focus', seen);
  }, []);

  // While the server is fetching a song the list is read again, to see it arrive
  const fetching = [...music.tracks, ...music.walkUps].some((t) => t.status === 'fetching');
  useEffect(() => {
    if (!fetching) return;
    const timer = setInterval(() => setLook((n) => n + 1), HOUSE_POLL_MS);
    return () => clearInterval(timer);
  }, [fetching]);

  const keep = useCallback((result: HouseMusicResult): HouseMusicResult => {
    if (result.ok && mounted.current) {
      version.current += 1;
      readAt.current = Date.now();
      setMusic(result.music);
      setLoaded(true);
    }
    return result;
  }, []);

  const search = useCallback((query: string) => searchHouseMusic(room, query), [room]);
  const add = useCallback(
    (song: Pick<HouseSong, 'title' | 'artist' | 'duration'>) =>
      addHouseMusic(room, song).then(keep),
    [room, keep]
  );
  const addAll = useCallback(
    (songs: Pick<HouseSong, 'title' | 'artist' | 'duration'>[]) =>
      addAllHouseMusic(room, songs).then((result) => {
        if (result.ok) keep(result);
        return result;
      }),
    [room, keep]
  );
  // Removed for good: the list the server answers with has it no more, or still has it
  // (the server refused) and it is shown again
  const gone = useCallback(
    (id: string) => (result: HouseMusicResult) => {
      keep(result);
      if (mounted.current) setAside(id, false);
      return result;
    },
    [keep, setAside]
  );
  const remove = useCallback(
    (id: string) => removeHouseMusic(room, id).then(gone(id)),
    [room, gone]
  );
  const another = useCallback(
    (id: string) => findAnotherHouseTrack(room, id).then(keep),
    [room, keep]
  );
  const fetchAgain = useCallback(
    (id: string) => fetchHouseTrackAgain(room, id).then(keep),
    [room, keep]
  );
  const setClosing = useCallback(
    (id: string | null) => setHouseClosing(room, id).then(keep),
    [room, keep]
  );
  const setWalkUp = useCallback(
    (singer: string, song: Pick<HouseSong, 'title' | 'artist' | 'duration'>) =>
      setWalkUpSong(room, singer, song).then(keep),
    [room, keep]
  );
  const removeWalkUp = useCallback(
    (id: string) => removeWalkUpSong(room, id).then(gone(id)),
    [room, gone]
  );

  // A fetch the server did not finish (it restarted) is asked for again, once a song
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!music.downloads) return;
    for (const track of [...music.tracks, ...music.walkUps]) {
      if (track.status !== 'missing' || asked.current.has(track.id)) continue;
      asked.current.add(track.id);
      void fetchAgain(track.id);
    }
  }, [music, fetchAgain]);

  // --- What the host chose ----------------------------------------------------------------
  const [choice, setChoice] = useState(loadHouseChoice);
  useEffect(() => saveHouseChoice(choice), [choice]);
  const { on, volume } = choice;
  const setOn = useCallback((next: boolean) => setChoice((c) => ({ ...c, on: next })), []);

  // --- The player -------------------------------------------------------------------------
  const audioRef = useRef<HTMLAudioElement>(null);
  const [trackId, setTrackId] = useState<string | null>(null);
  const [sounding, setSounding] = useState(false);
  const [held, setHeld] = useState(false);
  const heard = useRef<string[]>([]);
  /** A song was on stage since the music last played: it comes back after the applause. */
  const applause = useRef(false);
  const volumeNow = useRef(volume);
  volumeNow.current = volume;

  const current = useMemo(
    () =>
      music.tracks.find((track) => track.id === trackId && track.status === 'ready' && track.url) ??
      null,
    [music.tracks, trackId]
  );
  /** The walk-up song that is up: `n` tells one calling from the next. */
  const [walk, setWalk] = useState<{ id: string; entryId: string | null; n: number } | null>(null);
  const wanted =
    houseWanted({ on, onStage, waitingForSong, walkingUp: walk !== null }) && music.downloads;
  const latest = useRef({ music, songs, trackId, wanted, countingIn, onStage });
  latest.current = { music, songs, trackId, wanted, countingIn, onStage };

  const { apply: applyLevel, fadeTo } = useFader(audioRef, volumeNow, () => setSounding(false));

  const play = useCallback(() => {
    const element = audioRef.current;
    if (!element) return;
    applyLevel();
    // An old browser's `play` answers nothing: it has started, or says so with an event
    const started = element.play() as Promise<void> | undefined;
    if (!started) {
      setHeld(false);
      return;
    }
    started.then(
      () => setHeld(false),
      (error: unknown) => {
        // Anything else (the song was changed while it loaded) sorts itself out
        if (error instanceof DOMException && error.name === 'NotAllowedError') setHeld(true);
      }
    );
  }, [applyLevel]);

  /** Picks a song and makes it the player's; with `after`, another than that one. */
  const pick = useCallback((after?: string | null): HouseTrack | null => {
    const { music: list, songs: toSing } = latest.current;
    const next = nextHouseTrack({
      tracks: list.tracks,
      closing: list.closing,
      heard: after ? [...heard.current.filter((id) => id !== after), after] : heard.current,
      songs: toSing,
    });
    if (!next) {
      setTrackId(null);
      return null;
    }
    heard.current = heardAfter(heard.current, next.id, list.tracks);
    setTrackId(next.id);
    return next;
  }, []);

  /** The next song, now: the one playing ended, would not play, or was skipped. */
  const advance = useCallback(() => {
    const before = latest.current.trackId;
    const next = pick(before);
    // A list of one song plays it again; the element has it already
    if (next && next.id === before && audioRef.current) {
      audioRef.current.currentTime = 0;
      if (latest.current.wanted) play();
    }
  }, [pick, play]);

  /** That song from the top, now: the host wants to hear which recording it is. */
  const playNow = useCallback(
    (id: string) => {
      const { music: list, trackId: now, wanted: sounds } = latest.current;
      const chosen = list.tracks.find((t) => t.id === id && t.status === 'ready' && t.url);
      if (!chosen || !sounds) return;
      heard.current = heardAfter(heard.current, id, list.tracks);
      if (id === now && audioRef.current) {
        audioRef.current.currentTime = 0;
        play();
      } else {
        setTrackId(id);
      }
    },
    [play]
  );

  // With no song of its own (none yet, or the one it had left the list) the player takes one
  const ready = music.tracks.some((track) => track.status === 'ready');
  useEffect(() => {
    if (wanted && !current && ready) pick();
  }, [wanted, current, ready, pick]);

  // A song that has the stage is owed its applause, whatever the music was doing when it
  // started (a walk-up song had already taken it down). Before the effect that brings the
  // music back, which reads this
  useEffect(() => {
    if (!wanted && onStage) applause.current = true;
  }, [wanted, onStage]);

  // The music comes when it is wanted and goes when it is not
  const hasSong = current !== null;
  useEffect(() => {
    if (!wanted || listening) {
      fadeTo(0, latest.current.countingIn ? HOUSE_COUNT_FADE_MS : HOUSE_FADE_OUT_MS);
      return;
    }
    if (!hasSong) return;
    const begin = () => {
      applause.current = false;
      setSounding(true);
      play();
      fadeTo(1, HOUSE_FADE_IN_MS);
    };
    if (!applause.current) {
      begin();
      return;
    }
    const timer = setTimeout(begin, HOUSE_APPLAUSE_MS);
    return () => clearTimeout(timer);
    // `trackId`: a new song starts as the old one did
  }, [wanted, hasSong, trackId, fadeTo, play, listening]);

  // The credits roll to the closing song, from the top
  const rolled = useRef<number | null>(null);
  useEffect(() => {
    if (credits === null || credits === rolled.current) return;
    rolled.current = credits;
    const { music: list, wanted: playing, trackId: now } = latest.current;
    const closing = list.tracks.find(
      (track) => track.id === list.closing && track.status === 'ready' && track.url
    );
    if (!closing || !playing) return;
    heard.current = heardAfter(heard.current, closing.id, list.tracks);
    if (closing.id === now && audioRef.current) {
      audioRef.current.currentTime = 0;
      play();
    } else {
      setTrackId(closing.id);
    }
  }, [credits, play]);

  // Nobody had clicked here when the music was to start: the first click or key starts it
  useEffect(() => {
    if (!held) return;
    const start = () => {
      if (latest.current.wanted) play();
      else setHeld(false);
    };
    window.addEventListener('pointerdown', start, true);
    window.addEventListener('keydown', start, true);
    return () => {
      window.removeEventListener('pointerdown', start, true);
      window.removeEventListener('keydown', start, true);
    };
  }, [held, play]);

  // --- A singer's walk-up song --------------------------------------------------------------
  const walkRef = useRef<HTMLAudioElement>(null);
  const walkFader = useFader(walkRef, volumeNow, () => setWalk(null));
  const walkTrack = useMemo(
    () =>
      (walk && music.walkUps.find((w) => w.id === walk.id && w.status === 'ready' && w.url)) ||
      null,
    [music.walkUps, walk]
  );
  const calls = useRef(0);
  const startWalk = useCallback((id: string, entryId: string | null) => {
    if (latest.current.onStage) return;
    calls.current += 1;
    setWalk({ id, entryId, n: calls.current });
  }, []);
  const callUp = useCallback(
    (entry: { id: string; singer: string; partners?: readonly string[] }) => {
      const song = walkUpOf(latest.current.music.walkUps, entry);
      if (song?.status === 'ready' && song.url) startWalk(song.id, entry.id);
    },
    [startWalk]
  );
  const hearWalkUp = useCallback(
    (id: string) => {
      const song = latest.current.music.walkUps.find((w) => w.id === id);
      if (song?.status === 'ready' && song.url) startWalk(id, null);
    },
    [startWalk]
  );
  const stopWalkUp = useCallback(() => walkFader.fadeTo(0, HOUSE_FADE_OUT_MS), [walkFader]);

  // Called: it starts from the top and comes up fast
  const calling = walk?.n ?? null;
  const walkReady = walkTrack !== null;
  useEffect(() => {
    if (calling === null) return;
    const element = walkRef.current;
    if (!walkReady || !element) {
      // Its copy went while it was up (the song was changed or taken away)
      setWalk(null);
      return;
    }
    walkFader.reset();
    element.currentTime = 0;
    walkFader.apply();
    const started = element.play() as Promise<void> | undefined;
    started?.catch(() => {
      // The browser would not start it, or it was taken down before it began
    });
    walkFader.fadeTo(1, WALK_UP_FADE_IN_MS);
  }, [calling, walkReady, walkFader]);

  // It goes down under the count-in of the song that starts, and when the singer it was
  // called for is no longer the one who is next
  const nextId = next?.id ?? null;
  const calledFor = walk?.entryId ?? null;
  useEffect(() => {
    if (calling === null) return;
    if (onStage) {
      walkFader.fadeTo(0, latest.current.countingIn ? HOUSE_COUNT_FADE_MS : HOUSE_FADE_OUT_MS);
    } else if (calledFor !== null && calledFor !== nextId) {
      walkFader.fadeTo(0, HOUSE_FADE_OUT_MS);
    }
  }, [calling, onStage, calledFor, nextId, walkFader]);

  const setVolume = useCallback(
    (to: number) => {
      const cleaned = cleanHouseVolume(to);
      volumeNow.current = cleaned;
      setChoice((c) => ({ ...c, volume: cleaned }));
      applyLevel();
      walkFader.apply();
    },
    [applyLevel, walkFader]
  );

  // A copy that will not play (the server is restarting, the sign-in ended) is left a
  // moment, then the next song is tried
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onError = useCallback(() => {
    if (retry.current) clearTimeout(retry.current);
    retry.current = setTimeout(() => {
      retry.current = null;
      if (latest.current.wanted) advance();
    }, HOUSE_RETRY_MS);
  }, [advance]);

  useEffect(
    () => () => {
      if (retry.current) clearTimeout(retry.current);
    },
    []
  );

  const audioProps = useMemo(
    () =>
      current?.url
        ? {
            ref: audioRef,
            src: current.url,
            onEnded: advance,
            onError,
            onPlaying: () => setHeld(false),
          }
        : null,
    [current, advance, onError]
  );
  const walkAudioProps = useMemo(
    () =>
      walk && walkTrack?.url
        ? {
            ref: walkRef,
            src: walkTrack.url,
            // Over without a song starting: the house music comes back
            onEnded: () => setWalk(null),
            onError: () => setWalk(null),
          }
        : null,
    [walk, walkTrack]
  );

  return {
    music,
    loaded,
    on,
    setOn,
    volume,
    setVolume,
    track: current,
    sounding: sounding && current !== null,
    due: wanted && current !== null && !sounding,
    held: held && wanted,
    skip: advance,
    playNow,
    search,
    add,
    addAll,
    remove,
    setAside,
    fetchAgain,
    another,
    setClosing,
    audioProps,
    walkUp: walk && walkTrack ? { track: walkTrack, entryId: walk.entryId } : null,
    canWalkUp: !onStage && music.downloads,
    callUp,
    hearWalkUp,
    stopWalkUp,
    setWalkUp,
    removeWalkUp,
    walkAudioProps,
  };
}
