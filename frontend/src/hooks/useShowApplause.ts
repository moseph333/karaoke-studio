/**
 * The applause meter, from the host screen's side (`utils/showApplause`).
 *
 * When the song on stage ends (it ran out, or the host ended it; a song that is skipped or
 * taken off is not applauded), and the meter is on and a stage window is open, the room is
 * listened to for `LISTEN_MS`: the microphone is opened (`utils/roomMic`), each reading is
 * turned into a level and sent to the stage window's meter (`sendLevel`), and at the end
 * the readings make a score (`onScore`), which stays on the stage window for `VERDICT_MS`.
 * The `scene` this gives takes the place of the stage's card between singers for that long,
 * like the roulette's wheel does.
 *
 * Nothing waits for it: the host can start the next song at once, which ends the listening
 * without a score, and so does `stop`. A microphone that does not open, or gives nothing,
 * ends it too and is reported (`onTrouble`), so the host is not left wondering.
 *
 * The microphone is open only while the room is listened to, not all night.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RoomMicError, openRoomMic, type RoomMic, type RoomMicTrouble } from '../utils/roomMic';
import {
  ENCORE_SCORE,
  LISTEN_MS,
  VERDICT_MS,
  applauseScore,
  levelOf,
  shownLevel,
  verdictOf,
} from '../utils/showApplause';
import { billingOf, type ShowEntry, type ShowQueue } from '../utils/showQueue';
import type { StageScene } from '../utils/stageLink';
import { afterShowMs } from '../utils/showClock';

/** Fewer readings than this in a whole round are no measurement: the microphone opened
 *  too late, or not at all. */
export const READINGS_MIN = 10;

export type ApplausePhase =
  | { kind: 'listening'; entry: ShowEntry; until: number; best: number | null }
  | {
      kind: 'verdict';
      entry: ShowEntry;
      until: number;
      best: number | null;
      score: number;
      record: boolean;
    };

export interface UseShowApplauseOptions {
  /** The host has the meter on. */
  on: boolean;
  /** A stage window is open: without one nobody would see the meter. */
  stageOpen: boolean;
  queue: ShowQueue;
  /** The entry on stage, or null. */
  currentId: string | null;
  /** The night's name, on the meter's card. */
  title: string;
  /** Decibels added to what the microphone gives. */
  sensitivity: number;
  /** The night's loudest applause so far, leaving one entry's own out; null for none. */
  bestBut: (entryId: string) => number | null;
  /** Moves the stage window's meter: 0 to 1. */
  sendLevel: (level: number) => void;
  /** A round of applause was measured. `record`: it is the night's loudest so far. */
  onScore: (entry: ShowEntry, score: number, record: boolean) => void;
  /** The room could not be listened to. */
  onTrouble: (trouble: RoomMicTrouble) => void;
}

export interface UseShowApplause {
  /** What the stage window shows while the room is measured and its score is up. */
  scene: StageScene | null;
  phase: ApplausePhase | null;
  /** Ends the listening, or takes the score down. */
  stop: () => void;
}

export function useShowApplause(options: UseShowApplauseOptions): UseShowApplause {
  const { currentId, title } = options;
  const latest = useRef(options);
  latest.current = options;
  const [phase, setPhase] = useState<ApplausePhase | null>(null);
  /** Counts rounds, so a microphone that opens after its round ended is let go. */
  const round = useRef(0);
  const mic = useRef<RoomMic | null>(null);
  const timer = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    round.current += 1;
    timer.current?.();
    timer.current = null;
    mic.current?.stop();
    mic.current = null;
    setPhase(null);
  }, []);

  const begin = useCallback(
    (entry: ShowEntry) => {
      stop();
      const mine = round.current;
      const best = latest.current.bestBut(entry.id);
      const until = Date.now() + LISTEN_MS;
      const levels: number[] = [];
      let shown = 0;
      setPhase({ kind: 'listening', entry, until, best });
      latest.current.sendLevel(0);
      const troubled = (trouble: RoomMicTrouble) => {
        if (mine !== round.current) return;
        stop();
        latest.current.onTrouble(trouble);
      };
      openRoomMic((rms) => {
        if (mine !== round.current) return;
        const level = levelOf(rms, latest.current.sensitivity);
        levels.push(level);
        shown = shownLevel(shown, level);
        latest.current.sendLevel(shown);
      }).then(
        (opened) => {
          if (mine !== round.current) opened.stop();
          else mic.current = opened;
        },
        (err: unknown) => troubled(err instanceof RoomMicError ? err.trouble : 'unavailable')
      );
      timer.current = afterShowMs(LISTEN_MS, () => {
        timer.current = null;
        mic.current?.stop();
        mic.current = null;
        if (levels.length < READINGS_MIN) {
          troubled('unavailable');
          return;
        }
        const score = applauseScore(levels);
        const record = best !== null && score > best;
        setPhase({ kind: 'verdict', entry, until, best, score, record });
        latest.current.onScore(entry, score, record);
        timer.current = afterShowMs(VERDICT_MS, () => {
          timer.current = null;
          if (mine === round.current) setPhase(null);
        });
      });
    },
    [stop]
  );

  // The song on stage ended: the room is asked what it made of it. A song that starts
  // takes the meter down
  const was = useRef(currentId);
  useEffect(() => {
    const before = was.current;
    was.current = currentId;
    if (currentId) {
      stop();
      return;
    }
    const { on, stageOpen, queue } = latest.current;
    if (!before || !on || !stageOpen) return;
    const entry = queue.find((one) => one.id === before);
    if (entry?.status === 'done') begin(entry);
  }, [currentId, begin, stop]);

  // Turned off, or the stage window went: nobody is watching the meter
  const { on, stageOpen } = options;
  useEffect(() => {
    if (!on || !stageOpen) stop();
  }, [on, stageOpen, stop]);

  // The screen is going: the microphone is let go
  useEffect(() => stop, [stop]);

  const scene = useMemo<StageScene | null>(() => {
    if (!phase) return null;
    const card = {
      kind: 'applause' as const,
      title,
      now: billingOf(phase.entry),
      until: phase.until,
      ...(phase.best !== null ? { best: phase.best } : {}),
    };
    if (phase.kind !== 'verdict') return card;
    return {
      ...card,
      result: {
        score: phase.score,
        verdict: verdictOf(phase.score),
        record: phase.record,
        encore: phase.score >= ENCORE_SCORE,
      },
    };
  }, [phase, title]);

  return { scene, phase, stop };
}
