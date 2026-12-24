/**
 * The host screen's side of a remote (`utils/showRemote`): what it says of its player, and
 * how it carries out what the host asked for from a phone.
 *
 * `status` is read as each heartbeat is sent (`useShowSync`). `run` takes the commands a
 * heartbeat brought, in order, and does for each what the screen's own button does: the
 * same handlers, so the same toasts and the same Undo. A command is judged against the
 * queue as the commands before it left it (`applyCommand`), not as the screen last drew it:
 * "Song is over" and "Start" for the next singer may well arrive together. One that no
 * longer fits does nothing: the singer was started meanwhile, the song named is not the one
 * on stage, the sign-up was dealt with here.
 *
 * Both are the same functions for as long as the screen is open: they read what the screen
 * holds now through a ref.
 */

import { useMemo, useRef } from 'react';
import type React from 'react';
import type { ShowSignup, ShowSignupSettings } from '../utils/showNight';
import {
  playingEntry,
  nextEntry,
  waitingEntries,
  type ShowAction,
  type ShowEntry,
  type ShowQueue,
  type ShowSource,
} from '../utils/showQueue';
import {
  applyCommand,
  canStart,
  placeBeside,
  type HostHouse,
  type HostStatus,
  type HostWalkUp,
  type RemoteView,
  type SentCommand,
} from '../utils/showRemote';
import type { RouletteWheel, ShowRoulette } from '../utils/showRoulette';
import type { ShowShout } from '../utils/showShout';
import type { UseShowPlayer } from './useShowPlayer';

export interface ShowRemoteHostOptions {
  queue: ShowQueue;
  dispatch: React.Dispatch<ShowAction>;
  /** Sign-ups waiting to be added or turned away. */
  inbox: ShowSignup[];
  turns: boolean;
  /** What the roulette's wheel holds. */
  wheel: RouletteWheel;
  signup: ShowSignupSettings;
  player: UseShowPlayer;
  /** The shout-out that is up. */
  shout: ShowShout | null;
  /** The house music, as the remote is told of it; null where the server keeps no copies. */
  house: HostHouse | null;
  /** The walk-up song of the singer who is up; null when they have none. */
  walkUp: HostWalkUp | null;
  /** The screen's own handlers: what its buttons do. */
  addSinger: (
    singer: string,
    source: ShowSource,
    drawn?: ShowRoulette,
    id?: string,
    partners?: readonly string[]
  ) => void;
  takeOff: (id: string) => void;
  /** Puts a waiting singer on hold, or ends that. */
  hold: (id: string, on: boolean) => void;
  /** Gives a waiting singer another name. */
  rename: (id: string, singer: string) => void;
  endSong: () => void;
  skipSong: () => void;
  again: (id: string) => void;
  addSignup: (signup: ShowSignup) => void;
  turnAway: (signup: ShowSignup) => void;
  /** Spins the roulette's wheel for an entry the wheel drew a song for. */
  spin: (id: string) => void;
  setTurns: (turns: boolean) => void;
  setWheel: (wheel: RouletteWheel) => void;
  setSignupOpen: (open: boolean) => void;
  /** Last call ends at this moment of this computer's clock; null takes it off. */
  setLastCall: (lastCall: number | null) => void;
  setShout: (shout: ShowShout | null) => void;
  setHouseOn: (on: boolean) => void;
  setHouseVolume: (volume: number) => void;
  /** Plays the walk-up song of the singer who is up. */
  callUp: (id: string) => void;
  stopWalkUp: () => void;
  /** Puts another song in a singer's place, as Pick another video does. */
  pickVideo: (entry: ShowEntry, source: ShowSource) => void;
}

export interface ShowRemoteHost {
  /** What the player is doing now. */
  status: () => HostStatus;
  /** Carries out what a remote asked for, in order. */
  run: (commands: SentCommand[]) => void;
}

const finite = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

function statusOf(now: ShowRemoteHostOptions): HostStatus {
  const { player, queue } = now;
  const { current, trouble } = player;
  // The singer called while nobody is on may have a song that was cut off
  const next = current ? null : nextEntry(queue);
  const place = next ? player.resumeFor(next) : null;
  const time = player.isVideo ? player.videoTime : player.audio.audioRef.current?.currentTime;
  return {
    entry: current?.id ?? null,
    playing: player.isPlaying,
    loading: player.isLoading,
    counting: player.countingIn,
    time: current ? finite(time) : 0,
    duration: current ? finite(player.duration) : 0,
    volume: Math.min(1, Math.max(0, player.volume)),
    stage: player.stage.isOpen,
    trouble: trouble
      ? {
          kind: trouble.kind,
          message: trouble.kind === 'failed' ? trouble.message.slice(0, 300) : '',
          progress: trouble.kind === 'fetching' ? Math.min(100, finite(trouble.progress)) : 0,
        }
      : player.soundHeld
        ? // Nothing a person at this screen needs telling (they press Play), but the phone
          // cannot lift it: somebody has to click here once
          { kind: 'blocked', message: '', progress: 0 }
        : null,
    resume: next && place !== null ? { entry: next.id, at: place } : null,
    shout: now.shout,
    house: now.house,
    walkUp: now.walkUp,
  };
}

/** Does what one command asks, judged against the night as `view` has it. */
function perform(now: ShowRemoteHostOptions, view: RemoteView, command: SentCommand): void {
  const { player, dispatch } = now;
  const { queue } = view;
  const onStage = playingEntry(queue);
  switch (command.name) {
    case 'play':
    case 'pause':
      // Asked for by name, not as a toggle: pressed twice, the song is not started again
      if (onStage && player.isPlaying !== (command.name === 'play')) player.toggle();
      return;
    case 'restart':
      if (onStage) player.restart();
      return;
    case 'retry':
      if (onStage) player.retry();
      return;
    case 'end':
      if (onStage?.id === command.entry) now.endSong();
      return;
    case 'skip':
      if (onStage?.id === command.entry) now.skipSong();
      return;
    case 'start': {
      const entry = queue.find((e) => e.id === command.entry);
      if (!entry || !canStart(queue, entry.id)) return;
      const place = command.resume ? player.resumeFor(entry) : null;
      player.start(entry, place ?? undefined);
      return;
    }
    case 'spin': {
      // The wheel is for the singer who is up, while nobody is on
      const next = onStage ? null : nextEntry(queue);
      if (next?.id === command.entry && next.roulette) now.spin(next.id);
      return;
    }
    case 'add':
      if (!queue.some((e) => e.id === command.entry)) {
        now.addSinger(
          command.singer,
          command.source,
          command.roulette,
          command.entry,
          command.partners
        );
      }
      return;
    case 'take-off':
      if (queue.some((e) => e.id === command.entry && e.status === 'waiting')) {
        now.takeOff(command.entry);
      }
      return;
    case 'recall':
      dispatch({ type: 'recall', id: command.entry, head: command.head === true });
      return;
    case 'again':
      now.again(command.entry);
      return;
    case 'move': {
      const waiting = waitingEntries(queue).map((e) => e.id);
      const at = placeBeside(waiting, command.entry, command.anchor, command.after);
      if (at !== null) dispatch({ type: 'place', id: command.entry, at });
      return;
    }
    case 'hold':
      now.hold(command.entry, command.on);
      return;
    case 'rename':
      now.rename(command.entry, command.singer);
      return;
    case 'clear-finished':
      dispatch({ type: 'clear-finished' });
      return;
    case 'signup-add':
    case 'signup-turn-away': {
      const signup = view.inbox.find((entry) => entry.id === command.entry);
      if (!signup) return;
      if (command.name === 'signup-add') now.addSignup(signup);
      else now.turnAway(signup);
      return;
    }
    case 'call-up':
      // For the singer who is up, while nobody is on: a press that arrives late calls nobody
      if (!onStage && now.walkUp?.entry === command.entry && now.walkUp.ready) {
        now.callUp(command.entry);
      }
      return;
    case 'call-up-stop':
      now.stopWalkUp();
      return;
    case 'house':
      now.setHouseOn(command.on);
      return;
    case 'house-volume':
      now.setHouseVolume(command.volume);
      return;
    case 'last-call':
      // A length of time from the phone, a moment on this computer's clock from here on
      now.setLastCall(command.off ? null : Date.now() + command.seconds * 1000);
      return;
    case 'volume':
      player.setVolume(command.volume);
      return;
    case 'signup':
      now.setSignupOpen(command.on);
      return;
    case 'turns':
      now.setTurns(command.on);
      return;
    case 'wheel':
      now.setWheel(command.wheel);
      return;
    case 'shout':
      now.setShout({ text: command.text, confetti: command.confetti === true });
      return;
    case 'shout-down':
      now.setShout(null);
      return;
    case 'swap': {
      const entry = queue.find((e) => e.id === command.entry);
      if (entry) now.pickVideo(entry, command.source);
      return;
    }
    default: {
      const _never: never = command;
      return _never;
    }
  }
}

export function useShowRemoteHost(options: ShowRemoteHostOptions): ShowRemoteHost {
  const latest = useRef(options);
  latest.current = options;
  return useMemo<ShowRemoteHost>(
    () => ({
      status: () => statusOf(latest.current),
      run: (commands) => {
        const now = latest.current;
        let view: RemoteView = {
          queue: now.queue,
          inbox: now.inbox,
          turns: now.turns,
          wheel: now.wheel,
          signup: now.signup,
          status: null,
        };
        for (const command of commands) {
          perform(now, view, command);
          view = applyCommand(view, command);
        }
      },
    }),
    []
  );
}
