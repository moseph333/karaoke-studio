/**
 * A show's player: puts the entry that is on stage on, whatever kind of song it is, and
 * decides what the stage window shows around it.
 *
 * - A library song plays here, in the host's window (`useStudioAudio` and the screen's one
 *   `<audio>` element), and its lyrics stage goes to the stage window as in the studio.
 * - A YouTube video plays in the stage window, in YouTube's player, and reports back
 *   (`useShowStage`). One whose uploader does not allow embedding plays from the server's
 *   copy instead; found out only when it is played, it is fetched then and starts once the
 *   copy is ready. The host screen shows the same video without sound, following those
 *   reports (`show/ShowStageMonitor`).
 *
 * Between singers the stage window shows a card: the next singer in line, or the night's
 * name when nobody is waiting. A song that ends is marked done and the card comes back.
 * The cards carry the host's shout-out while one is up, and what the room's history says of
 * the singer called (`noteFor`); with nobody on, the night's credits take their place while
 * the host rolls them. While the roulette's wheel is spun for the next singer, the stage
 * shows that instead of either (`interlude`).
 *
 * A singer is counted in (`walkOn`, `utils/showWalkOn`): started from the top with a stage
 * window open, their song waits `WALK_ON_MS` while that window counts 3, 2, 1. A library
 * song loads meanwhile and starts as the count ends; a video's player is made then. A song
 * that cannot start at once (a video whose copy is still to fetch) is not counted in, and
 * neither is one that is resumed.
 *
 * Where the song on stage is gets written down as it goes (`utils/showResume`), so a song
 * that was cut off (the host's page reloaded, a wrong button undone, a sign-in that ended)
 * can be started again from there: `start(entry, at)`, offered as "Resume" by the screen.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { apiFetch } from '../api';
import { reportClientError } from '../utils/clientErrorBeacon';
import { afterShowMs } from '../utils/showClock';
import type { ProjectState } from '../types';
import {
  billingOf,
  playingEntry,
  calledEntries,
  type ShowAction,
  type ShowEntry,
  type ShowQueue,
} from '../utils/showQueue';
import {
  RESUME_SAVE_SEC,
  loadShowResume,
  resumePlace,
  saveShowResume,
  type ShowResume,
} from '../utils/showResume';
import { stageShout, type ShowShout } from '../utils/showShout';
import { WALK_ON_MS } from '../utils/showWalkOn';
import type { PlayerReport, StageBilling, StageCredits, StageScene } from '../utils/stageLink';
import { getStoredMasterVolume, setStoredMasterVolume } from '../utils/volumeStorage';
import { noteMark } from '../utils/achievementLog';
import { useShowStage, type UseShowStage } from './useShowStage';
import { useStudioAudio, type UseStudioAudioReturn } from './useStudioAudio';
import type { ShowVideoInfo } from './useShowVideos';

/** Why the song on stage is not playing, and what the host can do about it. */
export type ShowTrouble =
  /** A video plays in the stage window, and none is open. */
  | { kind: 'no-stage' }
  /** The browser will not start sound in the stage window until it has been clicked. */
  | { kind: 'blocked' }
  /** The video cannot be embedded; the server is fetching a copy. */
  | { kind: 'fetching'; progress: number }
  | { kind: 'failed'; message: string };

/** How a video gets on stage: YouTube's player, the server's copy, or not (yet). */
export type VideoMode = 'embed' | 'file' | 'copy' | 'failed';

export function videoMode(info: ShowVideoInfo | undefined, foundBlocked: boolean): VideoMode {
  if (!foundBlocked && info?.embeddable !== false) return 'embed';
  if (info?.status === 'ready' && info.url) return 'file';
  if (info && (!info.downloads || info.status === 'failed')) return 'failed';
  return 'copy';
}

interface VideoPlay {
  entryId: string;
  videoId: string;
  /** Tells this playing's reports from an earlier one's. */
  play: number;
  status: PlayerReport['status'];
  time: number;
  duration: number;
  failure: string | null;
  /** Where this playing was asked to start, when not from the top. */
  at?: number;
}

export interface UseShowPlayerOptions {
  queue: ShowQueue;
  dispatch: React.Dispatch<ShowAction>;
  /** The address guests sign up at, while the stage's cards show it; null otherwise. */
  join?: string | null;
  /** When sign-up stops taking new songs (the host's `Date.now()`), while the cards show
   *  the address and the host has called last call; null otherwise. */
  lastCall?: number | null;
  /** The night's name, shown on the stage's cards. */
  title: string;
  /** The night's theme, which the stage's cards are dressed in; '' for none. */
  theme?: string;
  videos: Record<string, ShowVideoInfo>;
  fetchCopy: (videoId: string) => void;
  /** Whether the stage window counts a singer in before their song starts. */
  walkOn?: boolean;
  /** What the room's history says of an entry's singer, for the cards that call them. */
  noteFor?: (entry: ShowEntry) => string | null;
  /** Whether the cards welcome an entry's singer as a first-timer (a first-timers night). */
  welcomes?: (entry: ShowEntry) => boolean;
  /** The host's line on the cards between songs. */
  shout?: ShowShout | null;
  /** The night's credits, on the stage window while nobody is on; `play` tells one rolling
   *  from the next. */
  credits?: { credits: StageCredits; play: number } | null;
  /** What the stage shows in place of its card while nobody is on: the roulette's wheel
   *  (`useShowRoulette`). */
  interlude?: StageScene | null;
}

export interface UseShowPlayer {
  stage: UseShowStage;
  /** The entry on stage. */
  current: ShowEntry | null;
  /** The library song loaded for the entry on stage. */
  project: ProjectState | null;
  /** What the stage window is showing. */
  scene: StageScene;
  audio: UseStudioAudioReturn;
  /** Handlers for the host screen's `<audio>` element. */
  audioEvents: {
    onTimeUpdate: () => void;
    onCanPlay: () => void;
    onPlay: () => void;
    onPause: () => void;
    onEnded: () => void;
    onError: () => void;
  };
  isVideo: boolean;
  isPlaying: boolean;
  /** The song is being loaded or is starting. */
  isLoading: boolean;
  /** The stage window is counting the singer in: the song starts when the count ends. */
  countingIn: boolean;
  /** A video's position; a library song's is on the playback clock (`audio.clock`). */
  videoTime: number;
  duration: number;
  trouble: ShowTrouble | null;
  /** The browser would not start a library song's sound, because nobody has clicked in this
   *  window since it opened. Somebody at this screen presses Play; a remote has to be told. */
  soundHeld: boolean;
  volume: number;
  setVolume: (volume: number) => void;
  /** Puts an entry on stage; with `at`, from that many seconds in. */
  start: (entry: ShowEntry, at?: number) => void;
  /** Where an entry that was cut off would be picked up (seconds), or null. */
  resumeFor: (entry: ShowEntry) => number | null;
  /** Forgets the place kept for an entry (its next start is from the top), or with no
   *  entry, whatever place is kept. */
  forgetPlace: (entryId?: string) => void;
  toggle: () => void;
  seek: (time: number) => void;
  restart: () => void;
  /** Puts the entry on stage on again, after it failed to load or play. */
  retry: () => void;
  /** Ends the song now and marks it sung. Its place is kept, in case that was a mistake. */
  finish: () => void;
  /** Takes the entry off stage without it counting as sung; its place is kept too. */
  skip: () => void;
}

const SONG_FAILED = 'That song could not be loaded.';
const VIDEO_GONE = 'That video is gone or private. Pick another upload of the song.';
const VIDEO_FAILED = 'That video could not be played. Pick another upload of the song.';
const NO_COPIES =
  'That video only plays on YouTube itself, and this server keeps no copies. Pick another upload.';
/** YouTube refuses this server copy after copy (`ShowVideoInfo.copies_failing`). */
export const COPIES_FAILING =
  'YouTube is not letting this server copy videos right now, so this one cannot be played. Pick a video with no note on its row, or a library song.';
/** How long a video may stay loading before it is treated as never started. */
export const VIDEO_START_MS = 20_000;
export const VIDEO_STALLED =
  'That video never started. The server’s copy is tried next, or pick another upload.';

export function useShowPlayer({
  queue,
  dispatch,
  title,
  videos,
  fetchCopy,
  join = null,
  lastCall = null,
  walkOn = false,
  noteFor,
  welcomes,
  shout = null,
  credits = null,
  interlude = null,
  theme = '',
}: UseShowPlayerOptions): UseShowPlayer {
  const current = playingEntry(queue);
  const currentId = current?.id ?? null;
  const [project, setProject] = useState<ProjectState | null>(null);
  const [songFailure, setSongFailure] = useState<string | null>(null);
  const [soundHeld, setSoundHeld] = useState(false);
  const [video, setVideo] = useState<VideoPlay | null>(null);
  /** Videos YouTube refused to play in its embedded player this session. */
  const [foundBlocked, setFoundBlocked] = useState<ReadonlySet<string>>(() => new Set());
  const [volume, setVolumeState] = useState(() => getStoredMasterVolume(1));

  const audio = useStudioAudio(project);
  const { audioRef, setIsPlaying, queueSeek, handleTimeUpdate } = audio;

  // --- Where the song is, written down as it goes -----------------------------------------
  /** The place the screen offers to resume from: read when it opens, kept when a song is
   *  taken off by hand. The writes made while a song plays go to storage only. */
  const [resume, setResume] = useState<ShowResume | null>(loadShowResume);
  const written = useRef('');
  const keepPlace = useCallback(
    (entryId: string, time: number, duration: number, now = false): ShowResume | null => {
      if (!Number.isFinite(time) || time < 0) return null;
      const step = `${entryId}:${Math.floor(time / RESUME_SAVE_SEC)}`;
      const place = { entryId, time, duration: Number.isFinite(duration) ? duration : 0 };
      if (!now && step === written.current) return place;
      written.current = step;
      saveShowResume(place);
      return place;
    },
    []
  );
  const playCounter = useRef(0);
  const pendingPlay = useRef(false);
  const loadingId = useRef<string | null>(null);

  // --- Counting a singer in ---------------------------------------------------------------
  /** The entry the stage window is counting in, and when its song starts. */
  const [counting, setCounting] = useState<{ entryId: string; until: number } | null>(null);
  const countTimer = useRef<(() => void) | null>(null);
  /** A library song that has loaded waits for the end of the count. */
  const heldBack = useRef(false);
  /** The song's element has said it can play, while it was held back. */
  const couldPlay = useRef(false);
  const stopCount = useCallback(() => {
    countTimer.current?.();
    countTimer.current = null;
    heldBack.current = false;
    setCounting(null);
  }, []);
  useEffect(
    () => () => {
      countTimer.current?.();
    },
    []
  );

  const latest = useRef({
    currentId,
    video,
    videos,
    foundBlocked,
    fetchCopy,
    dispatch,
    volume,
    counting: false,
  });
  latest.current = {
    currentId,
    video,
    videos,
    foundBlocked,
    fetchCopy,
    dispatch,
    volume,
    counting: counting !== null,
  };

  /** Where the entry on stage is now: a video's last report, a library song's element. */
  const placeNow = useCallback((): { time: number; duration: number } | null => {
    const playing = latest.current.video;
    if (playing) return { time: playing.time, duration: playing.duration };
    const element = audioRef.current;
    return element ? { time: element.currentTime, duration: element.duration } : null;
  }, [audioRef]);

  const leaveStage = useCallback(
    (how: 'finish' | 'skip', byHand: boolean) => {
      const id = latest.current.currentId;
      // Taken off by hand, the place is kept: the host may put the singer straight back.
      // A song that ran to its end has no place to go back to
      const place = byHand && id ? placeNow() : null;
      const kept = place && id ? keepPlace(id, place.time, place.duration, true) : null;
      if (!kept) saveShowResume(null);
      setResume(kept);
      written.current = '';
      stopCount();
      pendingPlay.current = false;
      loadingId.current = null;
      audioRef.current?.pause();
      setProject(null);
      setVideo(null);
      setSongFailure(null);
      if (id) latest.current.dispatch({ type: how, id });
      // A singer seen through their song counts towards the host's achievements. Nothing
      // is said here: the studio tells them the next time it is open
      if (id && how === 'finish') noteMark('singers');
    },
    [audioRef, keepPlace, placeNow, stopCount]
  );
  const finish = useCallback(() => leaveStage('finish', true), [leaveStage]);
  const skip = useCallback(() => leaveStage('skip', true), [leaveStage]);
  /** The song reached its end. */
  const ended = useCallback(() => leaveStage('finish', false), [leaveStage]);

  // --- Reports from the video in the stage window ---------------------------------------
  const onReport = useCallback(
    (report: PlayerReport) => {
      const playing = latest.current.video;
      if (!playing || report.play !== playing.play) return;
      if (report.status === 'ended') {
        ended();
        return;
      }
      if (report.status === 'playing' || report.status === 'paused') {
        keepPlace(
          playing.entryId,
          report.time,
          report.duration || playing.duration,
          report.status === 'paused'
        );
      }
      if (report.status === 'error' && report.error === 'embed') {
        // Not allowed in YouTube's player after all: play the server's copy instead
        reportClientError({
          kind: 'video',
          message: 'YouTube would not play the video here; trying the server copy',
          screen: 'show',
        });
        setFoundBlocked((all) => new Set(all).add(playing.videoId));
        latest.current.fetchCopy(playing.videoId);
        setVideo((v) => (v && v.play === report.play ? { ...v, status: 'loading' } : v));
        return;
      }
      if (report.status === 'error') {
        reportClientError({
          kind: 'video',
          message: `Video playback failed: ${report.error || 'playback'}`,
          screen: 'show',
        });
      }
      const failure =
        report.status !== 'error'
          ? null
          : report.error === 'unavailable'
            ? VIDEO_GONE
            : VIDEO_FAILED;
      // A player that is being made, or held back by the browser, reports from 0: where the
      // video was is kept, so the host's slider and its own picture do not jump to the start
      const knowsPlace = report.status !== 'loading' && report.status !== 'blocked';
      setVideo((v) =>
        v && v.play === report.play
          ? {
              ...v,
              status: report.status,
              time: knowsPlace ? report.time : v.time,
              duration: report.duration || v.duration,
              failure,
            }
          : v
      );
    },
    [ended, keepPlace]
  );
  const stage = useShowStage(onReport, title, theme);
  const { show, command } = stage;

  // --- Putting an entry on stage --------------------------------------------------------
  /** Starts the song's element, which has said it can play. */
  const playSong = useCallback(() => {
    const element = audioRef.current;
    if (!element) return;
    pendingPlay.current = false;
    element.volume = latest.current.volume;
    void element.play()?.catch((refusal: unknown) => {
      setIsPlaying(false);
      // The browser's autoplay rule, not the song: a click in this window lifts it
      if ((refusal as { name?: unknown } | null)?.name === 'NotAllowedError') setSoundHeld(true);
    });
  }, [audioRef, setIsPlaying]);

  /** Loads the entry's song and plays it: a video in the stage window, a library song here. */
  const begin = useCallback(
    (entry: ShowEntry, at?: number) => {
      couldPlay.current = false;
      setSoundHeld(false);
      if (entry.source.kind === 'youtube') {
        pendingPlay.current = false;
        loadingId.current = null;
        setProject(null);
        setVideo({
          entryId: entry.id,
          videoId: entry.source.videoId,
          play: ++playCounter.current,
          status: 'loading',
          time: at ?? 0,
          duration: entry.source.duration ?? 0,
          failure: null,
          ...(at ? { at } : {}),
        });
        return;
      }
      setVideo(null);
      setProject(null);
      pendingPlay.current = true;
      const projectId = entry.source.projectId;
      loadingId.current = projectId;
      apiFetch(`/api/project/${encodeURIComponent(projectId)}`)
        .then(async (response) => {
          if (!response.ok) throw new Error(SONG_FAILED);
          const data = (await response.json()) as ProjectState | null;
          if (!data?.id || data.status !== 'ready') throw new Error(SONG_FAILED);
          return data;
        })
        .then((data) => {
          if (loadingId.current !== projectId) return;
          // Before the song's element exists: it goes there once it has loaded
          if (at) queueSeek(at);
          // With the song, not only when the load began: React may draw this update before
          // that one (an answer that arrives inside the click that asked for it is drawn at
          // once), and a song that has loaded never shows "could not be loaded" beside it
          setSongFailure(null);
          setProject(data);
        })
        .catch(() => {
          if (loadingId.current !== projectId) return;
          loadingId.current = null;
          pendingPlay.current = false;
          setSongFailure(SONG_FAILED);
        });
    },
    [queueSeek]
  );

  /** Whether an entry started now is counted in: only where the room would see the count
   *  and the song can follow it at once. */
  const countsIn = (entry: ShowEntry): boolean => {
    if (!walkOn || !stage.isOpen) return false;
    if (entry.source.kind === 'library') return true;
    const { videoId } = entry.source;
    const how = videoMode(videos[videoId], foundBlocked.has(videoId));
    return how === 'embed' || how === 'file';
  };
  const countsInRef = useRef(countsIn);
  countsInRef.current = countsIn;

  /** Asks for the copy an entry's video plays from when none is on its way: one that failed
   *  (the server takes a new try, and nothing else would ask), or one nobody asked for. */
  const askForCopy = useCallback((entry: ShowEntry) => {
    if (entry.source.kind !== 'youtube') return;
    const { videoId } = entry.source;
    const info = latest.current.videos[videoId];
    if (info && !info.downloads) return;
    const how = videoMode(info, latest.current.foundBlocked.has(videoId));
    if (how === 'failed' || (how === 'copy' && info?.status !== 'fetching')) {
      latest.current.fetchCopy(videoId);
    }
  }, []);

  const start = useCallback(
    (entry: ShowEntry, at?: number) => {
      audioRef.current?.pause();
      setSongFailure(null);
      askForCopy(entry);
      // From the top, or another singer's song: the place that was kept is no use now
      if (at === undefined || loadShowResume()?.entryId !== entry.id) saveShowResume(null);
      setResume(null);
      written.current = '';
      stopCount();
      dispatch({ type: 'start', id: entry.id });
      if (at !== undefined || !countsInRef.current(entry)) {
        begin(entry, at);
        return;
      }
      // Counted in: the stage window shows the count, and the song starts when it ends. A
      // library song loads meanwhile and waits; a video's player is only made then
      setCounting({ entryId: entry.id, until: Date.now() + WALK_ON_MS });
      if (entry.source.kind === 'library') {
        heldBack.current = true;
        begin(entry);
      } else {
        pendingPlay.current = false;
        loadingId.current = null;
        setProject(null);
        setVideo(null);
      }
      countTimer.current = afterShowMs(WALK_ON_MS, () => {
        countTimer.current = null;
        setCounting(null);
        if (entry.source.kind !== 'library') {
          begin(entry);
          return;
        }
        heldBack.current = false;
        const element = audioRef.current;
        const ready = couldPlay.current || (element?.readyState ?? 0) >= 3;
        if (pendingPlay.current && ready) playSong();
      });
    },
    [audioRef, dispatch, begin, playSong, stopCount, askForCopy]
  );

  // A song that failed part-way goes on from where it was, and a copy that failed is asked
  // for again (`askForCopy`): pressing this is the only way a host has to say "once more"
  const retry = useCallback(() => {
    if (current) start(current, resumePlace(loadShowResume(), current.id) ?? undefined);
  }, [current, start]);

  const resumeFor = useCallback((entry: ShowEntry) => resumePlace(resume, entry.id), [resume]);
  const forgetPlace = useCallback((entryId?: string) => {
    const mine = (kept: ShowResume | null) => !entryId || kept?.entryId === entryId;
    if (mine(loadShowResume())) saveShowResume(null);
    setResume((kept) => (mine(kept) ? null : kept));
  }, []);

  // The page is going (a reload, a closed tab): write down exactly where the song is
  useEffect(() => {
    const going = () => {
      const id = latest.current.currentId;
      const place = id ? placeNow() : null;
      if (id && place) keepPlace(id, place.time, place.duration, true);
    };
    window.addEventListener('pagehide', going);
    return () => {
      window.removeEventListener('pagehide', going);
      // The screen itself is going (another tab took the show over): the same
      going();
    };
  }, [keepPlace, placeNow]);

  // The entry on stage was removed from the queue: stop what it was playing. Only when
  // somebody was on: run as the screen opens, with nobody on yet, this would wipe the note
  // of which song is loading, after a press on "Start the song" that came before React got
  // round to the screen's first effects, and the song's data would be dropped on arrival
  const wasOn = useRef(currentId);
  useEffect(() => {
    const was = wasOn.current;
    wasOn.current = currentId;
    if (currentId || !was) return;
    stopCount();
    pendingPlay.current = false;
    loadingId.current = null;
    audioRef.current?.pause();
    setProject(null);
    setVideo(null);
    setSongFailure(null);
  }, [currentId, audioRef, stopCount]);

  // A video that never gets going: fall back to the server's copy and say so
  const videoPlay = video?.play;
  const videoStatus = video?.status;
  const videoKey = video?.videoId;
  const videoFailure = video?.failure;
  useEffect(() => {
    if (videoPlay === undefined || !videoKey || videoStatus !== 'loading' || videoFailure) return;
    const play = videoPlay;
    const videoId = videoKey;
    return afterShowMs(VIDEO_START_MS, () => {
      const playing = latest.current.video;
      if (!playing || playing.play !== play || playing.status !== 'loading') return;
      setFoundBlocked((all) => new Set(all).add(videoId));
      latest.current.fetchCopy(videoId);
      setVideo((v) =>
        v && v.play === play ? { ...v, status: 'loading', failure: VIDEO_STALLED } : v
      );
    });
  }, [videoPlay, videoStatus, videoKey, videoFailure]);

  // --- The library song's <audio> element -----------------------------------------------
  const audioEvents = useMemo(
    () => ({
      onCanPlay: () => {
        if (!audioRef.current || !pendingPlay.current) return;
        // The singer is still being counted in: the song starts when the count ends
        if (heldBack.current) couldPlay.current = true;
        else playSong();
      },
      onTimeUpdate: () => {
        handleTimeUpdate();
        const element = audioRef.current;
        const id = latest.current.currentId;
        if (element && id) keepPlace(id, element.currentTime, element.duration);
      },
      onPlay: () => {
        setIsPlaying(true);
        setSoundHeld(false);
      },
      onPause: () => setIsPlaying(false),
      onEnded: () => ended(),
      onError: () => {
        if (latest.current.currentId) setSongFailure(SONG_FAILED);
      },
    }),
    [audioRef, setIsPlaying, ended, handleTimeUpdate, keepPlace, playSong]
  );

  // --- What the stage window shows ------------------------------------------------------
  const videoId = current?.source.kind === 'youtube' ? current.source.videoId : null;
  const info = videoId ? videos[videoId] : undefined;
  const isVideo = videoId !== null;
  const videoOnStage = video && video.entryId === currentId ? video : null;
  const mode = videoId ? videoMode(info, foundBlocked.has(videoId)) : null;
  const copyUrl = info?.url ?? null;
  const projectId = current?.source.kind === 'library' ? current.source.projectId : null;
  const songOnStage = project && project.id === projectId ? project : null;

  const countingNow = counting && counting.entryId === currentId ? counting : null;
  const scene = useMemo<StageScene>(() => {
    // A singer on hold is not there: the cards call the ones who are
    const waiting = calledEntries(queue);
    // Between singers the room can sign up: the cards carry the address while the host
    // shows it, and the host's shout-out while one is up; they wear the night's theme
    const between = {
      ...(join ? { join } : {}),
      ...(join && lastCall ? { lastCall } : {}),
      ...stageShout(shout),
      ...(theme ? { theme } : {}),
    };
    // The singer a card calls, with what the room's history says of them
    const called = (entry: ShowEntry): StageBilling => {
      const note = noteFor?.(entry);
      return {
        ...billingOf(entry),
        ...(note ? { note } : {}),
        ...(welcomes?.(entry) ? { first: true as const } : {}),
      };
    };
    if (!current) {
      if (interlude) return interlude;
      if (credits) return { kind: 'credits', credits: credits.credits, play: credits.play };
      return waiting.length > 0
        ? {
            kind: 'upnext',
            title,
            now: called(waiting[0]),
            next: waiting.slice(1, 4).map(billingOf),
            ...between,
          }
        : { kind: 'idle', title, next: [], ...between };
    }
    if (countingNow) {
      return { kind: 'walkon', title, now: called(current), until: countingNow.until };
    }
    const calling: StageScene = {
      kind: 'upnext',
      title,
      now: called(current),
      next: waiting.slice(0, 3).map(billingOf),
      ...between,
    };
    if (songOnStage) return { kind: 'lyrics' };
    if (!videoOnStage || (videoOnStage.failure && videoOnStage.failure !== VIDEO_STALLED)) {
      return calling;
    }
    // A playing that was asked to start part-way says where
    const from = videoOnStage.at ? { at: videoOnStage.at } : {};
    if (mode === 'embed') {
      return { kind: 'youtube', videoId: videoOnStage.videoId, play: videoOnStage.play, ...from };
    }
    if (mode === 'file' && copyUrl) {
      return { kind: 'file', url: copyUrl, play: videoOnStage.play, ...from };
    }
    return calling;
  }, [
    queue,
    current,
    title,
    songOnStage,
    videoOnStage,
    mode,
    copyUrl,
    join,
    lastCall,
    shout,
    noteFor,
    welcomes,
    credits,
    countingNow,
    interlude,
    theme,
  ]);
  const sceneKey = JSON.stringify(scene);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  useEffect(() => {
    show(sceneRef.current);
  }, [sceneKey, show]);

  // --- Volume: the song's element here, the video's player there ------------------------
  const setVolume = useCallback(
    (next: number) => {
      const clamped = Math.min(1, Math.max(0, next));
      setVolumeState(clamped);
      setStoredMasterVolume(clamped);
      if (audioRef.current) audioRef.current.volume = clamped;
      command({ name: 'volume', volume: clamped, muted: false });
    },
    [audioRef, command]
  );
  // A video that has just started takes the host's volume
  const videoStarted = videoOnStage?.status === 'playing' ? videoOnStage.play : null;
  useEffect(() => {
    if (videoStarted === null) return;
    command({ name: 'volume', volume: latest.current.volume, muted: false });
  }, [videoStarted, command]);

  // --- Transport ------------------------------------------------------------------------
  const isPlaying = isVideo ? videoOnStage?.status === 'playing' : audio.isPlaying;
  const toggle = useCallback(() => {
    // A singer being counted in starts with the count, not before it
    if (!latest.current.currentId || latest.current.counting) return;
    const playing = latest.current.video;
    if (playing) command({ name: playing.status === 'playing' ? 'pause' : 'play' });
    else audio.handleTogglePlay();
  }, [audio, command]);
  const seek = useCallback(
    (time: number) => {
      const playing = latest.current.video;
      if (playing) {
        command({ name: 'seek', time });
        setVideo((v) => (v && v.play === playing.play ? { ...v, time } : v));
      } else {
        audio.handleSeek(time);
      }
    },
    [audio, command]
  );
  const restart = useCallback(() => {
    if (latest.current.counting) return;
    seek(0);
    const playing = latest.current.video;
    if (playing) command({ name: 'play' });
    else if (audioRef.current?.paused) audio.handleTogglePlay();
  }, [seek, command, audio, audioRef]);

  let trouble: ShowTrouble | null = null;
  if (songFailure) trouble = { kind: 'failed', message: songFailure };
  else if (isVideo && videoOnStage) {
    if (videoOnStage.failure && !(videoOnStage.failure === VIDEO_STALLED && mode === 'file')) {
      trouble = { kind: 'failed', message: videoOnStage.failure };
    } else if (mode === 'failed') {
      trouble = { kind: 'failed', message: info && !info.downloads ? NO_COPIES : VIDEO_FAILED };
      if (info?.status === 'failed' && info.error) trouble.message = info.error;
      // Not this video's fault: every copy fails tonight, and another upload from the
      // same channels would too
      if (info?.status === 'failed' && info.copies_failing) trouble.message = COPIES_FAILING;
    } else if (mode === 'copy') trouble = { kind: 'fetching', progress: info?.progress ?? 0 };
    else if (!stage.isOpen) trouble = { kind: 'no-stage' };
    else if (videoOnStage.status === 'blocked') trouble = { kind: 'blocked' };
  }

  const isLoading =
    Boolean(current) &&
    !trouble &&
    (countingNow !== null ||
      (isVideo
        ? videoOnStage?.status === 'loading'
        : !songOnStage || (!audio.isPlaying && pendingPlay.current)));

  return {
    stage,
    current,
    project: songOnStage,
    scene,
    audio,
    audioEvents,
    isVideo,
    isPlaying: Boolean(isPlaying),
    isLoading,
    countingIn: countingNow !== null,
    videoTime: videoOnStage?.time ?? 0,
    duration: isVideo ? (videoOnStage?.duration ?? 0) : audio.duration,
    trouble,
    soundHeld: soundHeld && Boolean(current) && !isVideo,
    volume,
    setVolume,
    start,
    resumeFor,
    forgetPlace,
    toggle,
    seek,
    restart,
    retry,
    finish,
    skip,
  };
}
