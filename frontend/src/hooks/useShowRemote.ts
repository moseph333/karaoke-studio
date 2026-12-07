/**
 * A remote's copy of the night (`utils/showRemote`): the host's phone reads the night and
 * its player from the server every second or two, and leaves commands for the host screen.
 *
 * - **Reading.** `night` is null until the server has answered once. The page is asked for
 *   only while it is in front: a phone in a pocket asks for nothing, and the host screen
 *   then goes back to its slower heartbeat. While a command is on its way the remote reads
 *   more often, since an answer is due.
 * - **Asking.** `send` leaves a command and shows what it asks for at once: the night
 *   returned is the server's with the commands the host screen has not acknowledged applied
 *   on top (`applyCommand`). A command is acknowledged once the host screen has carried it
 *   out and saved the queue it changed, so when it leaves the pile the server's night has
 *   it. One the server would not take is said (`onRefused`) and taken back; one the host
 *   screen never collected leaves the pile when the server drops it, and the night shows as
 *   it is.
 * - **Without a host screen** nothing is sent: `send` says so and changes nothing.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyCommand,
  newCommandId,
  type RemoteCommand,
  type SentCommand,
} from '../utils/showRemote';
import { readRemote, sendCommand, type RemoteNight } from '../utils/showRemoteNight';

/** How often the remote looks; three looks in four are skipped while nothing is on its way. */
export const REMOTE_LOOK_MS = 500;
export const REMOTE_IDLE_LOOKS = 4;
/** A command still unacknowledged after this long is given up on here. */
export const REMOTE_GIVE_UP_MS = 45_000;

export const NO_HOST_SCREEN =
  'No host screen is running the show. Open it on the karaoke computer first.';

interface Pending {
  command: SentCommand;
  sentAt: number;
  /** The number of the last read begun when the server took the command; null until it
   *  has. Only a read begun later can say the host screen has carried it out. */
  takenAt: number | null;
}

export interface UseShowRemote {
  /** The night as the remote shows it; null until the server has answered. */
  night: RemoteNight | null;
  /** The server did not answer the last read. */
  away: boolean;
  /** How many commands the host screen has not acknowledged yet. */
  pending: number;
  /** Leaves a command for the host screen; false when there is none to take it. */
  send: (command: RemoteCommand) => boolean;
}

export interface UseShowRemoteOptions {
  /** Goes up when the host signs in again: the night is read again at once. */
  session?: number;
  /** Why a command was not taken, in words. */
  onRefused?: (message: string) => void;
}

export function useShowRemote({
  session = 0,
  onRefused,
}: UseShowRemoteOptions = {}): UseShowRemote {
  const [server, setServer] = useState<RemoteNight | null>(null);
  const [away, setAway] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const pendingNow = useRef(pending);
  pendingNow.current = pending;
  const serverNow = useRef(server);
  serverNow.current = server;
  const reads = useRef(0);
  const onRefusedRef = useRef(onRefused);
  onRefusedRef.current = onRefused;

  useEffect(() => {
    let gone = false;
    let asking = false;
    let ticks = 0;
    const read = async () => {
      if (asking || gone) return;
      asking = true;
      const mine = ++reads.current;
      try {
        const answer = await readRemote();
        if (gone) return;
        if (!answer) {
          setAway(true);
          return;
        }
        setAway(false);
        setServer(answer);
        const waiting = new Set(answer.waiting);
        const now = Date.now();
        setPending((all) => {
          const kept = all.filter((p) => {
            if (now - p.sentAt > REMOTE_GIVE_UP_MS) return false;
            // Not listed by a read begun after the server took it: carried out, or dropped
            return p.takenAt === null || p.takenAt >= mine || waiting.has(p.command.id);
          });
          return kept.length === all.length ? all : kept;
        });
      } finally {
        asking = false;
      }
    };
    void read();
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      ticks += 1;
      if (pendingNow.current.length > 0 || ticks % REMOTE_IDLE_LOOKS === 0) void read();
    }, REMOTE_LOOK_MS);
    const seen = () => {
      if (document.visibilityState !== 'hidden') void read();
    };
    document.addEventListener('visibilitychange', seen);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [session]);

  const send = useCallback((command: RemoteCommand): boolean => {
    if (!serverNow.current?.hostOn) {
      onRefusedRef.current?.(NO_HOST_SCREEN);
      return false;
    }
    const sent = { ...command, id: newCommandId() } as SentCommand;
    setPending((all) => [...all, { command: sent, sentAt: Date.now(), takenAt: null }]);
    void sendCommand(sent).then((refusal) => {
      if (refusal) {
        setPending((all) => all.filter((p) => p.command.id !== sent.id));
        onRefusedRef.current?.(refusal);
        return;
      }
      const taken = reads.current;
      setPending((all) =>
        all.map((p) => (p.command.id === sent.id ? { ...p, takenAt: taken } : p))
      );
    });
    return true;
  }, []);

  const night = useMemo<RemoteNight | null>(() => {
    if (!server || pending.length === 0) return server;
    const shown = pending.reduce((view, p) => applyCommand(view, p.command), {
      queue: server.queue,
      inbox: server.inbox,
      turns: server.turns,
      wheel: server.wheel,
      signup: server.signup,
      status: server.status,
    });
    return { ...server, ...shown };
  }, [server, pending]);

  return { night, away, pending: pending.length, send };
}
