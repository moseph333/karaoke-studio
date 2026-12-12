/**
 * What a remote asks the server (`utils/showRemote`): the night with what the host screen
 * says of its player (`readRemote`), and a command for the host screen (`sendCommand`).
 * Every request names its room (`utils/showRoom`), as the host screen's do.
 */

import { apiFetch, readApiError } from '../api';
import { ConnectionError } from './connection';
import { DEFAULT_SIGNUP, asSignupSettings, asSignups } from './showNight';
import { cleanShowTitle, validShowQueue } from './showQueue';
import { asHostStatus, type RemoteView, type SentCommand } from './showRemote';
import { showRoom } from './showRoom';
import { cleanWheel } from './showRoulette';
import { cleanShowTheme } from './showThemes';
import type { RequestBody } from '../apiSchema';

/** The night as a remote reads it. */
export interface RemoteNight extends RemoteView {
  rev: number;
  title: string;
  /** The night's theme; '' for none. */
  theme: string;
  /** A host screen is running the show. Without one nothing can be asked for. */
  hostOn: boolean;
  /** When the host screen said what `status` says, by this device's clock (milliseconds):
   *  how the remote tells where a playing song is by now. */
  statusAt: number;
  /** The ids of this room's commands the host screen has not carried out yet. */
  waiting: string[];
}

const SENT_FAILED = 'The host screen did not get that. Try again.';
export const SERVER_AWAY = 'The server cannot be reached, so the host screen did not get that.';

/** The night and its player, or null when the server could not be asked or answered
 *  something else. */
export async function readRemote(): Promise<RemoteNight | null> {
  try {
    const res = await apiFetch(`/api/show/remote?room=${encodeURIComponent(showRoom())}`);
    if (!res.ok) return null;
    const value = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof value.rev !== 'number' || !Array.isArray(value.queue)) return null;
    const status = asHostStatus(value.status);
    const age = (value.status as { age?: unknown } | null)?.age;
    return {
      rev: value.rev,
      title: cleanShowTitle(typeof value.title === 'string' ? value.title : ''),
      theme: cleanShowTheme(value.theme),
      turns: value.turns !== false,
      wheel: cleanWheel(value.wheel),
      // As saved: the entry on stage stays on stage here, while its host screen is there
      queue: validShowQueue(value.queue),
      signup: asSignupSettings(value.signup) ?? DEFAULT_SIGNUP,
      inbox: asSignups(value.inbox),
      hostOn: value.host_on === true,
      status,
      statusAt: Date.now() - (typeof age === 'number' && age > 0 ? age * 1000 : 0),
      waiting: Array.isArray(value.waiting)
        ? value.waiting.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return null;
  }
}

/** Leaves a command for the host screen. Resolves to why it was not taken, or null. */
export async function sendCommand(command: SentCommand): Promise<string | null> {
  try {
    const res = await apiFetch('/api/show/remote/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...command, room: showRoom() } satisfies RequestBody<
        '/api/show/remote/commands',
        'post'
      >),
    });
    return res.ok ? null : await readApiError(res, SENT_FAILED);
  } catch (err) {
    return err instanceof ConnectionError ? SERVER_AWAY : SENT_FAILED;
  }
}
