/**
 * Stage link
 *
 * How the studio's window and a stage window talk. A stage window (`/?stage=1`) is the stage
 * alone, for a second screen: a TV shows the lyrics while the studio's window keeps the
 * timeline, the mix and the player. Both are pages of this app in one browser, so they share
 * a BroadcastChannel; nothing goes through the server.
 *
 * The studio sends what the stage draws (`state`) whenever it changes and where the song is
 * (`transport`) on every time update. The stage window keeps time by itself between those
 * (`transportTime`), sends `hello` when it opens and `closed` when it goes, and asks for
 * play, pause and seek as `command`s. The messages are plain data and know nothing of the
 * channel, so another carrier (a stage on another device) would send the same ones.
 */

import type { ChordSegment, LyricLine, PartNames, SyncDisplayMode } from '../types';
import type { Aspect, LookId } from '../theme/stageLooks';
import type { StageBackgroundStyle } from '../theme/stageBackgrounds';
import type { Cheers } from './showCheers';

export const STAGE_CHANNEL_NAME = 'karaoke-stage';
/** `/?stage=1` opens the stage window instead of the app. */
export const STAGE_PARAM = 'stage';
/** `/?show=1` opens the host screen of a show instead of the app. */
export const SHOW_PARAM = 'show';

/** Everything the stage draws apart from the song position. */
export interface StageState {
  lines: LyricLine[];
  duration: number;
  title?: string;
  artist?: string;
  partNames: PartNames | null;
  lookId: LookId;
  aspect: Aspect;
  fontSizeScale: number;
  syncMode: SyncDisplayMode;
  sung: string;
  unsung: string;
  singer2: string;
  both: string;
  backgroundStyle?: StageBackgroundStyle;
  backgroundMedia: { url: string; kind: 'image' | 'video' } | null;
  artworkUrl?: string;
  albumArtUrl?: string;
  backgroundPalette?: [string, string, string];
  showVisualizer: boolean;
  showChordBar: boolean;
  chords?: ChordSegment[];
  semitones: number;
  keyHint?: string | null;
}

/** Where the song is: `time` was the position at `at` (the sender's `Date.now()`). */
export interface StageTransport {
  time: number;
  at: number;
  isPlaying: boolean;
  rate: number;
  /** A jump (a seek), not playback moving on. */
  seek: boolean;
}

export type StageCommand = { name: 'play' } | { name: 'pause' } | { name: 'seek'; time: number };

// --- A show (the host screen, /?show=1) ---------------------------------------------------
// A show puts more on the stage window than a song's lyrics: a card between singers, and
// karaoke videos, which play in the stage window itself (there is one sound, and it is the
// window the room watches). The host sends the `scene`; a video's player lives in the stage
// window, takes `player` commands and sends back `report`s. Two things reach the stage window
// as they happen rather than as a scene: the `cheers` guests tap on their phones, which float
// up its edges over whatever is on, and the `level` of the applause meter.

/** A singer and their song, as the cards name them. `note` is what the room's history says
 *  of the singer ("First time here", "10th song here"), on the card that calls them.
 *  `first` is a first-timer on a first-timers night: the card welcomes them. */
export interface StageBilling {
  singer: string;
  title: string;
  artist?: string;
  note?: string;
  first?: true;
}

/** A line the host puts on the cards between songs ("Happy birthday Sam!"). */
export interface StageShout {
  text: string;
  confetti?: boolean;
}

/** The end of the night, as the credits roll it: everybody who sang, in the order they
 *  first did, with their songs; how many there were; and who opened, closed and sang most. */
export interface StageCredits {
  title: string;
  cast: { singer: string; songs: string[] }[];
  songs: number;
  singers: number;
  honours: { label: string; name: string }[];
}

/** What the applause meter made of a round of applause (`utils/showApplause`): the score
 *  from 0 to 100, a few words for it, whether it is the night's loudest so far, and whether
 *  it calls for an encore. */
export interface StageApplauseResult {
  score: number;
  verdict: string;
  record: boolean;
  encore: boolean;
}

export type StageScene =
  /** Nobody is on: the night's name and who is coming up. `join` is the address guests
   *  sign up at, drawn as a QR, while the host shows it on the TV. `lastCall` is when it
   *  stops taking new songs, the host's `Date.now()` (both windows are on one computer):
   *  the card counts down to it. `theme` is the night's theme
   *  (`utils/showThemes`), which the card is dressed in. */
  | {
      kind: 'idle';
      title: string;
      next: StageBilling[];
      join?: string;
      lastCall?: number;
      shout?: StageShout;
      theme?: string;
    }
  /** A singer has been called and has not started. */
  | {
      kind: 'upnext';
      title: string;
      now: StageBilling;
      next: StageBilling[];
      join?: string;
      lastCall?: number;
      shout?: StageShout;
      theme?: string;
    }
  /** The singer's song is about to start: their name, and a count down to `until`, the
   *  host's `Date.now()` at which the song starts. Both windows are on one computer, so
   *  they read the same clock. */
  | { kind: 'walkon'; title: string; now: StageBilling; until: number }
  /** A song has just ended and the room is asked to make some noise for its singer: a
   *  meter that follows the `level` messages until `until` (the host's `Date.now()`, as for
   *  the count-in), then the `result`. `best` is the night's loudest so far, the score to
   *  beat. */
  | {
      kind: 'applause';
      title: string;
      now: StageBilling;
      until: number;
      best?: number;
      result?: StageApplauseResult;
    }
  /** The night's credits. `play` tells one rolling of them from the next. */
  | { kind: 'credits'; credits: StageCredits; play: number }
  /** Karaoke roulette: the wheel is spun for the singer who is up (`utils/showRoulette`).
   *  `reel` is what it passes, top to bottom, and its last row is the song it stops on.
   *  `spin` tells one spin from the next; `landed` says the wheel has stopped, which is when
   *  the song is told. The host keeps the time: a stage window only draws what it is sent. */
  | {
      kind: 'roulette';
      title: string;
      singer: string;
      reel: { title: string; artist: string }[];
      spin: number;
      landed: boolean;
    }
  /** A song from the library: the stage the host's window sends (`state`, `transport`). */
  | { kind: 'lyrics' }
  /** A YouTube video in YouTube's own player. `play` tells one playing of it from the next.
   *  `at` (seconds) is where a player that has to be made again starts: the scene is sent
   *  with it to a stage window that opens while the video is on. A player that is already
   *  playing takes no notice of it. */
  | { kind: 'youtube'; videoId: string; play: number; at?: number }
  /** A video file (the server's copy of a video that cannot be embedded). */
  | { kind: 'file'; url: string; play: number; at?: number };

/** A video is not picked up this near its start or its end: it starts over, or is over. */
export const RESUME_EDGE_SEC = 5;

/** Where a video that was at `time` of `duration` is picked up, or null for "from the top". */
export function resumeAt(time: number, duration: number): number | null {
  if (!Number.isFinite(time) || time < RESUME_EDGE_SEC) return null;
  if (duration > 0 && time > duration - RESUME_EDGE_SEC) return null;
  return time;
}

export type PlayerCommand =
  | { name: 'play' }
  | { name: 'pause' }
  | { name: 'seek'; time: number }
  | { name: 'volume'; volume: number; muted: boolean };

/** Why a video did not play: its uploader does not allow embedding, it is gone or private,
 *  or the player failed. */
export type PlayerError = 'embed' | 'unavailable' | 'playback';

export interface PlayerReport {
  /** The scene's `play`, so a report from the video before is not taken for this one's. */
  play: number;
  /** `blocked`: the browser will not start sound in the stage window until it is clicked. */
  status: 'loading' | 'playing' | 'paused' | 'ended' | 'blocked' | 'error';
  time: number;
  duration: number;
  error?: PlayerError;
}

export type StageMessage =
  /** From a studio: its stage, or null when its song closed. */
  | { type: 'state'; from: string; state: StageState | null }
  | { type: 'transport'; from: string; transport: StageTransport }
  /** From a studio: is a stage window open? One that is answers `hello`. */
  | { type: 'who' }
  /** From a stage window: it opened, or it is answering `who`. `build` is the build of the
   *  app it runs (`utils/build`): the two windows are loaded apart, so one can be running
   *  older code than the other. A window from before builds were told says none. */
  | { type: 'hello'; build?: string }
  /** From a stage window: it is closing. */
  | { type: 'closed' }
  /** From a stage window, to the studio it follows. */
  | { type: 'command'; to: string; command: StageCommand }
  /** From a show's host: what the stage window shows, or null when the host screen went
   *  (it closed, or is being reloaded). A null scene carries the night's name and
   *  theme, which the stage window keeps up for a while: a reload is back in a moment. */
  | { type: 'scene'; from: string; scene: StageScene | null; title?: string; theme?: string }
  /** From a show's host, to the video playing in the stage window. */
  | { type: 'player'; from: string; command: PlayerCommand }
  /** From a show's host: cheers guests tapped on their phones (`utils/showCheers`), which
   *  the stage window floats up its edges. */
  | { type: 'cheers'; from: string; cheers: Cheers }
  /** From a show's host, many times a second while the room's applause is measured: what
   *  the meter shows, 0 to 1. */
  | { type: 'level'; from: string; level: number }
  /** From a stage window's video player, to the host that put it there. */
  | { type: 'report'; to: string; report: PlayerReport }
  /** From a show's host, every few seconds: is the stage window still there? A window that
   *  closes says `closed`, but one that crashed or was killed says nothing. */
  | { type: 'ping'; from: string }
  /** From a stage window, to the host that asked, with its `build` as in `hello`. */
  | { type: 'pong'; to: string; build?: string };

/** How long a stage window keeps the night's name up after its host screen went. */
export const STAGE_HOLD_MS = 30_000;
/** How often a show's host asks whether the stage window is still there. */
export const STAGE_PING_MS = 3000;
/** This many asks in a row with no answer, and the stage window is taken to be gone. */
export const STAGE_PINGS_MISSED = 2;

export const PAUSED_AT_START: StageTransport = {
  time: 0,
  at: 0,
  isPlaying: false,
  rate: 1,
  seek: false,
};

/** How long a stage window keeps the song moving with no word from the studio. The player
 *  reports its position at least four times a second, so a longer silence means it stalled. */
export const MAX_COAST_SEC = 0.75;

/** The song position at `now` for the last transport received. */
export function transportTime(transport: StageTransport, now: number): number {
  if (!transport.isPlaying) return transport.time;
  const elapsed = Math.min(Math.max(0, (now - transport.at) / 1000), MAX_COAST_SEC);
  return transport.time + elapsed * transport.rate;
}

export interface StageLink {
  post(message: StageMessage): void;
  close(): void;
}

function isStageMessage(data: unknown): data is StageMessage {
  return (
    typeof data === 'object' && data !== null && typeof (data as StageMessage).type === 'string'
  );
}

/** Joins the channel; null where the browser has no BroadcastChannel. */
export function openStageLink(onMessage: (message: StageMessage) => void): StageLink | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  let channel: BroadcastChannel | null;
  try {
    channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
  } catch {
    return null;
  }
  channel.onmessage = (event: MessageEvent) => {
    if (isStageMessage(event.data)) onMessage(event.data);
  };
  return {
    post(message) {
      try {
        channel?.postMessage(message);
      } catch {
        // A closed channel, or a value that cannot be copied: the stage window misses one update
      }
    },
    close() {
      channel?.close();
      channel = null;
    },
  };
}

/** Whether this page was opened as a stage window. */
export function isStageWindowUrl(search: string): boolean {
  return new URLSearchParams(search).has(STAGE_PARAM);
}

/** Whether this page was opened as a show's host screen. */
export function isShowUrl(search: string): boolean {
  return new URLSearchParams(search).has(SHOW_PARAM);
}

/** A name for one studio window, so a stage window can tell two studios apart. */
export function newStudioId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
