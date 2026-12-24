/**
 * Keeps an open host screen and the server's copy of the night together (`utils/showNight`).
 *
 * - **Saving.** After every change to the queue, the night's name or theme, whether singers
 *   take turns, what the roulette's wheel holds or the sign-up settings, the night is saved
 *   on top of the revision last seen, one save at a time, the latest state winning. A server that is away is not an error: the
 *   queue is in this browser, the change is marked as not taken, and the next heartbeat that
 *   gets through saves it.
 * - **Being the host.** A heartbeat every few seconds says this screen is there and whether
 *   a song is on. When the server answers that another screen has taken the show, this one
 *   steps aside (`onLost`).
 * - **Sign-ups.** The heartbeat brings what guests left from their phones (`inbox`). The
 *   screen adds each to its queue, or turns it away, and says it has (`settle`); one it has
 *   dealt with is not shown again while the server still lists it.
 * - **Songs taken back.** The heartbeat also names the sign-ups their singers took back from
 *   their phones. The screen is told of each once (`onTakenBack`: it takes the singer off the
 *   queue), and says it has heard on a later heartbeat, once the queue without them is saved:
 *   the guest's phone shows the song as leaving until then.
 * - **Another song, or a place later.** What singers asked to change about their own songs
 *   from their phones comes the same way (`onChanges`: each change once), and is
 *   acknowledged the same way, once the queue with the change is saved.
 * - **A phone as a remote** (`utils/showRemote`). The heartbeat says what the player is
 *   doing (`status`) and brings what a remote asked for (`onCommands`: each command once).
 *   The screen says it has carried a command out on a later heartbeat, once the queue it
 *   changed is saved: until then the remote shows what it asked for, and after that what
 *   the server holds. While a remote is there (`remoteOn`) the heartbeat goes every second,
 *   so a press on the phone is on stage within about that.
 *
 * Without a `start` (the host screen rendered on its own) it does nothing at all, and with
 * one whose `rev` is null (the server did not answer when the screen opened) it waits: when
 * `useShowNight` hands it the server's revision later (`start.late`), it takes the server's
 * sign-up settings and saves the night as it stands here.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { sameSong, type ShowQueue } from '../utils/showQueue';
import {
  DEFAULT_SIGNUP,
  hostBeat,
  lastCallToSave,
  loadShowSync,
  saveNight,
  saveShowSync,
  takeSignups,
  type ShowChange,
  type ShowSignup,
  type ShowSignupSettings,
} from '../utils/showNight';
import type { HostStatus, SentCommand } from '../utils/showRemote';
import { DEFAULT_WHEEL, type RouletteWheel } from '../utils/showRoulette';
import type { NightStart } from './useShowNight';
import { afterShowMs, everyShowMs } from '../utils/showClock';

export const HOST_BEAT_MS = 4000;
/** How often the screen says it is there while a remote is: what a press on the phone
 *  waits for. */
export const REMOTE_BEAT_MS = 1000;
export const SAVE_DELAY_MS = 300;

export interface UseShowSyncOptions {
  start: NightStart | null;
  queue: ShowQueue;
  title: string;
  /** The night's theme; '' for none. */
  theme?: string;
  turns: boolean;
  /** What the roulette's wheel holds. */
  wheel?: RouletteWheel;
  /** A song is on stage now. */
  playing: boolean;
  /** The queue this screen opened with had a song on stage, which is waiting again: the
   *  server still holds it as playing, so the opening state is saved even when nothing else
   *  differs. Guests and a remote would otherwise be told a song is on that nobody plays. */
  cutOff?: boolean;
  /** Nothing is sent for now (the sign-in has ended): changes wait, and go once this is
   *  false again. */
  paused?: boolean;
  /** Singers took these sign-ups back from their phones: each is named once. */
  onTakenBack?: (ids: string[]) => void;
  /** Singers asked for these changes to their own songs from their phones, in order: each
   *  is handed over once. */
  onChanges?: (changes: ShowChange[]) => void;
  /** What the player is doing, read as each heartbeat is sent, for a remote to show. */
  status?: () => HostStatus | null;
  /** What a remote asked for, in order: each command is handed over once. Without it the
   *  screen takes none. */
  onCommands?: (commands: SentCommand[]) => void;
}

export interface UseShowSync {
  /** False without a server copy: the screen then shows nothing about sign-ups. */
  enabled: boolean;
  signup: ShowSignupSettings;
  /** Opening or closing sign-up ends a last call, unless the change sets one. */
  setSignup: (
    change: Partial<
      Pick<ShowSignupSettings, 'open' | 'auto' | 'on_stage' | 'limit' | 'first_timers' | 'lastCall'>
    >
  ) => void;
  /** Replaces the venue's code: slips and screens showing the old one stop working. */
  newCode: () => void;
  /** The next save starts another night: sign-ups nobody collected are dropped. */
  newNight: () => void;
  /** Sign-ups waiting to be added or turned away. */
  inbox: ShowSignup[];
  /** These sign-ups are dealt with: added to the queue, or turned away (`away`), which
   *  the server passes on to the phones they came from. */
  settle: (ids: string[], away?: boolean) => void;
  /** The server has not taken the latest changes (it cannot be reached). */
  behind: boolean;
  /** Why the last save was not taken, in words; empty while the server is keeping up. */
  behindSaid: string;
  /** The host put this entry back with Undo: the next save names it. */
  notePutBack: (id: string) => void;
  /** How many times the server has taken the night from this screen: what it counts (the
   *  stats page's songs sung) is worth reading again once this goes up. */
  saves: number;
  /** A remote is there: the host is running the show from a phone. */
  remoteOn: boolean;
}

export function useShowSync({
  start,
  queue,
  title,
  theme = '',
  turns,
  wheel = DEFAULT_WHEEL,
  playing,
  cutOff = false,
  paused = false,
  onTakenBack,
  onChanges,
  status,
  onCommands,
}: UseShowSyncOptions): UseShowSync {
  const enabled = Boolean(start) && start?.rev !== null;
  const [signup, setSignupState] = useState<ShowSignupSettings>(start?.signup ?? DEFAULT_SIGNUP);
  const [inbox, setInbox] = useState<ShowSignup[]>([]);
  const [behind, setBehind] = useState(false);
  const [behindSaid, setBehindSaid] = useState('');
  const putBack = useRef(new Set<string>());
  const [saves, setSaves] = useState(0);

  const rev = useRef(start?.rev ?? loadShowSync()?.rev ?? 0);
  const latest = useRef({ queue, title, theme, turns, wheel, signup, playing });
  latest.current = { queue, title, theme, turns, wheel, signup, playing };
  const flags = useRef({ new_night: false, new_code: false });
  // Each change to what is saved counts one; `taken` is the count the server last took. A
  // state is saved once, however many things ask for a save meanwhile
  const changes = useRef(0);
  const taken = useRef(0);
  const saving = useRef(false);
  /** A save is due in a moment (the delay after a change). */
  const due = useRef(false);
  const settled = useRef(new Set<string>());
  // The ones of those the host turned away: said again whenever they are
  const turnedAway = useRef(new Set<string>());
  // Songs taken back, and changes singers asked for, that this screen has been told of
  // and the server still names (a change has an id of its own, never a sign-up's)
  const heard = useRef(new Set<string>());
  const onTakenBackRef = useRef(onTakenBack);
  onTakenBackRef.current = onTakenBack;
  const onChangesRef = useRef(onChanges);
  onChangesRef.current = onChanges;
  // A remote's commands this screen has carried out and the server still hands over, each
  // with the hand-over it came in. A hand-over counts as carried out once React has drawn
  // what its commands changed (`drawn`): only then does `unsaved` know of the change, and a
  // heartbeat that ran sooner would say "done" of a queue nobody has saved
  const ran = useRef(new Map<string, number>());
  const handOvers = useRef(0);
  const [handedOver, setHandedOver] = useState(0);
  const drawn = useRef(0);
  const [remoteOn, setRemoteOn] = useState(false);
  const statusRef = useRef(status);
  statusRef.current = status;
  const onCommandsRef = useRef(onCommands);
  onCommandsRef.current = onCommands;
  const beatNow = useRef<(() => void) | null>(null);
  const gone = useRef(false);
  const startRef = useRef(start);
  startRef.current = start;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const unsaved = useCallback(
    () => taken.current !== changes.current || flags.current.new_night || flags.current.new_code,
    []
  );
  const noteWhereItStands = useCallback(() => {
    saveShowSync({ rev: rev.current, dirty: unsaved() });
  }, [unsaved]);

  const save = useCallback(async () => {
    const night = startRef.current;
    if (!night || night.rev === null || gone.current || pausedRef.current) return;
    // The save that is under way saves again by itself when more has changed
    if (saving.current) return;
    saving.current = true;
    try {
      // A few tries at most in a row: a save made from an old revision is made again on top
      // of the one the server names
      for (let attempt = 0; attempt < 4 && unsaved() && !gone.current; attempt += 1) {
        const sentChanges = changes.current;
        const sent = flags.current;
        flags.current = { new_night: false, new_code: false };
        const now = latest.current;
        const result = await saveNight({
          host: night.hostId,
          rev: rev.current,
          title: now.title,
          theme: now.theme,
          turns: now.turns,
          wheel: now.wheel,
          queue: now.queue,
          signup: {
            open: now.signup.open,
            auto: now.signup.auto,
            on_stage: now.signup.on_stage,
            limit: now.signup.limit,
            first_timers: now.signup.first_timers,
            last_call: lastCallToSave(now.signup.lastCall),
          },
          ...(sent.new_night ? { new_night: true } : {}),
          ...(sent.new_code ? { new_code: true } : {}),
          ...(putBack.current.size > 0 ? { put_back: [...putBack.current] } : {}),
        });
        if (gone.current) return;
        if (result.ok) {
          rev.current = result.night?.rev ?? rev.current + 1;
          taken.current = sentChanges;
          noteWhereItStands();
          setBehind(false);
          setBehindSaid('');
          putBack.current.clear();
          setSaves((n) => n + 1);
          const code = result.night?.signup.code;
          if (code !== undefined) {
            setSignupState((current) => (current.code === code ? current : { ...current, code }));
          }
          continue;
        }
        // Not taken: what was asked for with this save is asked for again with the next
        flags.current = {
          new_night: flags.current.new_night || sent.new_night,
          new_code: flags.current.new_code || sent.new_code,
        };
        if (result.reason === 'host') {
          night.onLost();
          return;
        }
        if (result.reason === 'revision' && result.night) {
          rev.current = result.night.rev;
          continue;
        }
        noteWhereItStands();
        setBehind(true);
        setBehindSaid(result.said ?? '');
        return;
      }
    } finally {
      saving.current = false;
    }
  }, [unsaved, noteWhereItStands]);

  // The server answered after the screen had opened without it: its revision is the one
  // to save on top of, and its sign-up settings are the room's. Before the effect below, so
  // that one counts the night as it stands here as a change to save
  const startRev = start?.rev ?? null;
  const adopted = useRef(startRev !== null);
  useEffect(() => {
    if (adopted.current || startRev === null) return;
    adopted.current = true;
    rev.current = startRev;
    const told = startRef.current?.signup;
    if (!told) return;
    setSignupState(told);
    // What changed here meanwhile is saved in this same pass (the effect further down),
    // before the screen is drawn again: that save must carry the room's settings, not the
    // ones this screen opened with, or sign-up is closed for as long as a save takes
    latest.current = { ...latest.current, signup: told };
  }, [startRev]);

  // Every change is saved a moment later. The state the screen opened with is a change too,
  // unless it is the very state the server holds
  const first = useRef(true);
  const cutOffRef = useRef(cutOff);
  const open = signup.open;
  const auto = signup.auto;
  const onStage = signup.on_stage;
  const limit = signup.limit;
  const firstTimers = signup.first_timers;
  const lastCall = signup.lastCall;
  useEffect(() => {
    if (!enabled) return;
    if (first.current) {
      first.current = false;
      const sync = loadShowSync();
      const same = sync !== null && !sync.dirty && sync.rev === startRef.current?.rev;
      // A screen that ran without the server noted nothing of what changed meanwhile
      const late = startRef.current?.late === true;
      if ((startRef.current?.fromServer || same) && !cutOffRef.current && !late) {
        noteWhereItStands();
        return;
      }
    }
    changes.current += 1;
    noteWhereItStands();
    due.current = true;
    const stop = afterShowMs(SAVE_DELAY_MS, () => {
      due.current = false;
      void save();
    });
    return () => {
      due.current = false;
      stop();
    };
  }, [
    enabled,
    queue,
    title,
    theme,
    turns,
    wheel,
    open,
    auto,
    onStage,
    limit,
    firstTimers,
    lastCall,
    save,
    noteWhereItStands,
  ]);

  // The heartbeat: this screen is the host, and here is what guests have left
  useEffect(() => {
    if (!enabled) return;
    gone.current = false;
    let asking = false;
    const beat = async () => {
      const night = startRef.current;
      if (!night || asking || gone.current || pausedRef.current) return;
      asking = true;
      try {
        // A command is acknowledged once what it changed is saved: the remote shows what it
        // asked for until then, and what the server holds from then on
        const settledNow = !unsaved() && !due.current && !saving.current;
        const takes = onCommandsRef.current !== undefined;
        const answer = await hostBeat(
          night.hostId,
          latest.current.playing,
          false,
          takes
            ? {
                status: statusRef.current?.() ?? null,
                ran: settledNow
                  ? [...ran.current].filter(([, at]) => at <= drawn.current).map(([id]) => id)
                  : [],
              }
            : {}
        );
        if (gone.current || !answer) return;
        if (!answer.hostHere) {
          night.onLost();
          return;
        }
        setRemoteOn(answer.remote);
        if (takes) {
          // Carried out here and no longer handed over: the server has heard
          const handed = new Set(answer.commands.map((command) => command.id));
          for (const id of ran.current.keys()) if (!handed.has(id)) ran.current.delete(id);
          const fresh = answer.commands.filter((command) => !ran.current.has(command.id));
          if (fresh.length > 0) {
            const handOver = (handOvers.current += 1);
            fresh.forEach((command) => ran.current.set(command.id, handOver));
            onCommandsRef.current?.(fresh);
            // Drawn with whatever the commands changed, in one go
            setHandedOver(handOver);
          }
        }
        // Dealt with here but still listed there: the server is told again
        const listed = new Set(answer.inbox.map((entry) => entry.id));
        const untold = [...settled.current].filter((id) => listed.has(id));
        for (const id of settled.current) {
          if (listed.has(id)) continue;
          settled.current.delete(id);
          turnedAway.current.delete(id);
        }
        if (untold.length > 0) {
          const away = untold.filter((id) => turnedAway.current.has(id));
          void takeSignups(night.hostId, untold, [], away);
        }
        const waiting = answer.inbox.filter((entry) => !settled.current.has(entry.id));
        // A sign-up whose singer picked another song since is not the one listed before
        setInbox((current) =>
          current.length === waiting.length &&
          current.every((e, i) => e.id === waiting[i].id && sameSong(e.source, waiting[i].source))
            ? current
            : waiting
        );
        // Songs their singers took back, and what singers asked to change about their own.
        // One named before is acknowledged once the queue it changed is saved; a new one is
        // passed on, once
        const asked = answer.changes.map((change) => change.id);
        const named = new Set([...answer.cancels, ...asked]);
        for (const id of heard.current) if (!named.has(id)) heard.current.delete(id);
        const known = [...named].filter((id) => heard.current.has(id));
        const fresh = answer.cancels.filter((id) => !heard.current.has(id));
        const freshChanges = answer.changes.filter((change) => !heard.current.has(change.id));
        if (known.length > 0 && !unsaved() && !due.current && !saving.current) {
          void takeSignups(night.hostId, [], known);
        }
        if (fresh.length > 0) {
          fresh.forEach((id) => heard.current.add(id));
          onTakenBackRef.current?.(fresh);
        }
        if (freshChanges.length > 0) {
          freshChanges.forEach((change) => heard.current.add(change.id));
          onChangesRef.current?.(freshChanges);
        }
        // The server answers: what it did not take while it was away is saved now
        if (unsaved() && !due.current) void save();
      } finally {
        asking = false;
      }
    };
    void beat();
    beatNow.current = () => void beat();
    const stop = everyShowMs(HOST_BEAT_MS, () => void beat());
    return () => {
      gone.current = true;
      beatNow.current = null;
      stop();
    };
  }, [enabled, save, unsaved]);

  // After the effect above that counts a change, in the same pass
  useEffect(() => {
    drawn.current = handedOver;
  }, [handedOver]);

  // A remote is there: the screen says so more often, and a press on the phone waits less
  useEffect(() => {
    if (!enabled || !remoteOn) return;
    const stop = everyShowMs(REMOTE_BEAT_MS, () => beatNow.current?.());
    return () => stop();
  }, [enabled, remoteOn]);

  // Signed in again: what changed meanwhile is saved now
  useEffect(() => {
    if (enabled && !paused && unsaved()) void save();
  }, [enabled, paused, save, unsaved]);

  const setSignup = useCallback<UseShowSync['setSignup']>((change) => {
    setSignupState((current) => {
      const next = { ...current, ...change };
      // Sign-up switched off or on again is a fresh start: a last call does not outlast it
      if (next.open !== current.open && change.lastCall === undefined) next.lastCall = null;
      return next;
    });
  }, []);

  const newCode = useCallback(() => {
    flags.current = { ...flags.current, new_code: true };
    void save();
  }, [save]);

  const newNight = useCallback(() => {
    flags.current = { ...flags.current, new_night: true };
    settled.current.clear();
    turnedAway.current.clear();
    heard.current.clear();
    setInbox([]);
    // A new night is not at last call
    setSignupState((current) =>
      current.lastCall === null ? current : { ...current, lastCall: null }
    );
    void save();
  }, [save]);

  const settle = useCallback((ids: string[], away = false) => {
    const night = startRef.current;
    if (!night || ids.length === 0) return;
    ids.forEach((id) => {
      settled.current.add(id);
      if (away) turnedAway.current.add(id);
    });
    setInbox((current) => current.filter((entry) => !settled.current.has(entry.id)));
    void takeSignups(night.hostId, ids, [], away ? ids : []);
  }, []);

  const notePutBack = useCallback((id: string) => {
    putBack.current.add(id);
  }, []);

  return {
    enabled,
    signup,
    setSignup,
    newCode,
    newNight,
    inbox,
    settle,
    behind,
    behindSaid,
    notePutBack,
    saves,
    remoteOn,
  };
}
