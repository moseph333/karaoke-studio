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
  saveHouseChoice,
  searchHouseMusic,
  setHouseClosing,
  type HouseAddAllResult,
  type HouseFade,
  type HouseMusic,
  type HouseMusicResult,
  type HouseSearchResult,
  type HouseSong,
  type HouseTrack,
  type SongToSing,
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
}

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
  fetchAgain: (id: string) => Promise<HouseMusicResult>;
  /** The song has the wrong recording: the server looks for another. */
  another: (id: string) => Promise<HouseMusicResult>;
  setClosing: (id: string | null) => Promise<HouseMusicResult>;
  /** For the host screen's `<audio>` element; null while the player has no song. */
  audioProps:
    | (Pick<
        React.AudioHTMLAttributes<HTMLAudioElement>,
        'src' | 'onEnded' | 'onError' | 'onPlaying'
      > & { ref: React.RefObject<HTMLAudioElement> })
    | null;
}

export function useHouseMusic({
  room,
  reloadKey,
  onStage,
  countingIn,
  waitingForSong,
  credits,
  songs,
}: UseHouseMusicOptions): UseHouseMusic {
  // --- The list ---------------------------------------------------------------------------
  const [music, setMusic] = useState<HouseMusic>(NO_HOUSE_MUSIC);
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
  const fetching = music.tracks.some((track) => track.status === 'fetching');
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
  const remove = useCallback((id: string) => removeHouseMusic(room, id).then(keep), [room, keep]);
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

  // A fetch the server did not finish (it restarted) is asked for again, once a song
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!music.downloads) return;
    for (const track of music.tracks) {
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
  /** How loud the music is before the host's volume: 0 silent, 1 full. */
  const level = useRef(0);
  const fade = useRef<HouseFade | null>(null);
  const fadeTimer = useRef<ReturnType<typeof setInterval> | null>(null);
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
  const wanted = houseWanted({ on, onStage, waitingForSong }) && music.downloads;
  const latest = useRef({ music, songs, trackId, wanted, countingIn, onStage });
  latest.current = { music, songs, trackId, wanted, countingIn, onStage };

  const applyLevel = useCallback(() => {
    const element = audioRef.current;
    if (element) element.volume = Math.min(1, Math.max(0, level.current * volumeNow.current));
  }, []);

  const stopFade = useCallback(() => {
    if (fadeTimer.current) clearInterval(fadeTimer.current);
    fadeTimer.current = null;
    fade.current = null;
  }, []);

  const fadeTo = useCallback(
    (to: number, ms: number) => {
      stopFade();
      const settle = () => {
        level.current = to;
        applyLevel();
        if (to === 0) {
          audioRef.current?.pause();
          setSounding(false);
        }
      };
      if (level.current === to || ms <= 0) {
        settle();
        return;
      }
      fade.current = { from: level.current, to, startedAt: performance.now(), ms };
      fadeTimer.current = setInterval(() => {
        const running = fade.current;
        if (!running) return;
        const now = performance.now();
        level.current = fadeLevel(running, now);
        applyLevel();
        if (now >= running.startedAt + running.ms) {
          stopFade();
          settle();
        }
      }, FADE_STEP_MS);
    },
    [applyLevel, stopFade]
  );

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

  // The music comes when it is wanted and goes when it is not
  const hasSong = current !== null;
  useEffect(() => {
    if (!wanted) {
      if (latest.current.onStage) applause.current = true;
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
  }, [wanted, hasSong, trackId, fadeTo, play]);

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

  const setVolume = useCallback(
    (next: number) => {
      const cleaned = cleanHouseVolume(next);
      volumeNow.current = cleaned;
      setChoice((c) => ({ ...c, volume: cleaned }));
      applyLevel();
    },
    [applyLevel]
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
      if (fadeTimer.current) clearInterval(fadeTimer.current);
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
    fetchAgain,
    another,
    setClosing,
    audioProps,
  };
}
