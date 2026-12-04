/**
 * Keeps an open host screen and the server's copy of the night together (`utils/showNight`).
 *
 * - **Saving.** After every change to the queue, the night's name or theme, whether singers
 *   take turns or the sign-up settings, the night is saved on top of the revision last seen, one
 *   save at a time, the latest state winning. A server that is away is not an error: the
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
 *
 * Without a `start` (the host screen rendered on its own) it does nothing at all.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ShowQueue } from '../utils/showQueue';
import {
  DEFAULT_SIGNUP,
  hostBeat,
  loadShowSync,
  saveNight,
  saveShowSync,
  takeSignups,
  type ShowSignup,
  type ShowSignupSettings,
} from '../utils/showNight';
import type { NightStart } from './useShowNight';

export const HOST_BEAT_MS = 4000;
export const SAVE_DELAY_MS = 300;

export interface UseShowSyncOptions {
  start: NightStart | null;
  queue: ShowQueue;
  title: string;
  /** The night's holiday theme; '' for none. */
  theme?: string;
  turns: boolean;
  /** A song is on stage now. */
  playing: boolean;
  /** Nothing is sent for now (the sign-in has ended): changes wait, and go once this is
   *  false again. */
  paused?: boolean;
  /** Singers took these sign-ups back from their phones: each is named once. */
  onTakenBack?: (ids: string[]) => void;
}

export interface UseShowSync {
  /** False without a server copy: the screen then shows nothing about sign-ups. */
  enabled: boolean;
  signup: ShowSignupSettings;
  setSignup: (change: Partial<Pick<ShowSignupSettings, 'open' | 'auto' | 'on_stage'>>) => void;
  /** Replaces the venue's code: slips and screens showing the old one stop working. */
  newCode: () => void;
  /** The next save starts another night: sign-ups nobody collected are dropped. */
  newNight: () => void;
  /** Sign-ups waiting to be added or turned away. */
  inbox: ShowSignup[];
  /** These sign-ups are dealt with (added to the queue, or turned away). */
  settle: (ids: string[]) => void;
  /** The server has not taken the latest changes (it cannot be reached). */
  behind: boolean;
  /** How many times the server has taken the night from this screen: what it counts (the
   *  stats page's songs sung) is worth reading again once this goes up. */
  saves: number;
}

export function useShowSync({
  start,
  queue,
  title,
  theme = '',
  turns,
  playing,
  paused = false,
  onTakenBack,
}: UseShowSyncOptions): UseShowSync {
  const enabled = Boolean(start) && start?.rev !== null;
  const [signup, setSignupState] = useState<ShowSignupSettings>(start?.signup ?? DEFAULT_SIGNUP);
  const [inbox, setInbox] = useState<ShowSignup[]>([]);
  const [behind, setBehind] = useState(false);
  const [saves, setSaves] = useState(0);

  const rev = useRef(start?.rev ?? loadShowSync()?.rev ?? 0);
  const latest = useRef({ queue, title, theme, turns, signup, playing });
  latest.current = { queue, title, theme, turns, signup, playing };
  const flags = useRef({ new_night: false, new_code: false });
  // Each change to what is saved counts one; `taken` is the count the server last took. A
  // state is saved once, however many things ask for a save meanwhile
  const changes = useRef(0);
  const taken = useRef(0);
  const saving = useRef(false);
  /** A save is due in a moment (the delay after a change). */
  const due = useRef(false);
  const settled = useRef(new Set<string>());
  // Songs taken back that this screen has been told of and the server still names
  const heard = useRef(new Set<string>());
  const onTakenBackRef = useRef(onTakenBack);
  onTakenBackRef.current = onTakenBack;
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
          queue: now.queue,
          signup: {
            open: now.signup.open,
            auto: now.signup.auto,
            on_stage: now.signup.on_stage,
          },
          ...(sent.new_night ? { new_night: true } : {}),
          ...(sent.new_code ? { new_code: true } : {}),
        });
        if (gone.current) return;
        if (result.ok) {
          rev.current = result.night?.rev ?? rev.current + 1;
          taken.current = sentChanges;
          noteWhereItStands();
          setBehind(false);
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
        return;
      }
    } finally {
      saving.current = false;
    }
  }, [unsaved, noteWhereItStands]);

  // Every change is saved a moment later. The state the screen opened with is a change too,
  // unless it is the very state the server holds
  const first = useRef(true);
  const open = signup.open;
  const auto = signup.auto;
  const onStage = signup.on_stage;
  useEffect(() => {
    if (!enabled) return;
    if (first.current) {
      first.current = false;
      const sync = loadShowSync();
      const same = sync !== null && !sync.dirty && sync.rev === startRef.current?.rev;
      if (startRef.current?.fromServer || same) {
        noteWhereItStands();
        return;
      }
    }
    changes.current += 1;
    noteWhereItStands();
    due.current = true;
    const timer = setTimeout(() => {
      due.current = false;
      void save();
    }, SAVE_DELAY_MS);
    return () => {
      due.current = false;
      clearTimeout(timer);
    };
  }, [enabled, queue, title, theme, turns, open, auto, onStage, save, noteWhereItStands]);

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
        const answer = await hostBeat(night.hostId, latest.current.playing);
        if (gone.current || !answer) return;
        if (!answer.hostHere) {
          night.onLost();
          return;
        }
        // Dealt with here but still listed there: the server is told again
        const listed = new Set(answer.inbox.map((entry) => entry.id));
        const untold = [...settled.current].filter((id) => listed.has(id));
        for (const id of settled.current) if (!listed.has(id)) settled.current.delete(id);
        if (untold.length > 0) void takeSignups(night.hostId, untold);
        const waiting = answer.inbox.filter((entry) => !settled.current.has(entry.id));
        setInbox((current) =>
          current.length === waiting.length && current.every((e, i) => e.id === waiting[i].id)
            ? current
            : waiting
        );
        // Songs their singers took back. One named before is acknowledged once the queue
        // without it is saved; a new one is passed on, once
        const named = new Set(answer.cancels);
        for (const id of heard.current) if (!named.has(id)) heard.current.delete(id);
        const known = answer.cancels.filter((id) => heard.current.has(id));
        const fresh = answer.cancels.filter((id) => !heard.current.has(id));
        if (known.length > 0 && !unsaved() && !due.current && !saving.current) {
          void takeSignups(night.hostId, [], known);
        }
        if (fresh.length > 0) {
          fresh.forEach((id) => heard.current.add(id));
          onTakenBackRef.current?.(fresh);
        }
        // The server answers: what it did not take while it was away is saved now
        if (unsaved() && !due.current) void save();
      } finally {
        asking = false;
      }
    };
    void beat();
    const timer = setInterval(() => void beat(), HOST_BEAT_MS);
    return () => {
      gone.current = true;
      clearInterval(timer);
    };
  }, [enabled, save, unsaved]);

  // Signed in again: what changed meanwhile is saved now
  useEffect(() => {
    if (enabled && !paused && unsaved()) void save();
  }, [enabled, paused, save, unsaved]);

  const setSignup = useCallback<UseShowSync['setSignup']>((change) => {
    setSignupState((current) => ({ ...current, ...change }));
  }, []);

  const newCode = useCallback(() => {
    flags.current = { ...flags.current, new_code: true };
    void save();
  }, [save]);

  const newNight = useCallback(() => {
    flags.current = { ...flags.current, new_night: true };
    settled.current.clear();
    heard.current.clear();
    setInbox([]);
    void save();
  }, [save]);

  const settle = useCallback((ids: string[]) => {
    const night = startRef.current;
    if (!night || ids.length === 0) return;
    ids.forEach((id) => settled.current.add(id));
    setInbox((current) => current.filter((entry) => !settled.current.has(entry.id)));
    void takeSignups(night.hostId, ids);
  }, []);

  return { enabled, signup, setSignup, newCode, newNight, inbox, settle, behind, saves };
}
