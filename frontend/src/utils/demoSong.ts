/**
 * The demo song: a minute of music the server makes itself (`POST /api/demo-song`), so
 * somebody new has a song to open at once instead of waiting for their first one to be
 * separated. There is one per server; asking again opens the one that is there.
 */

import { apiFetch, readApiError } from '../api';

/** The demo song's id on every server. */
export const DEMO_SONG_ID = 'demo-song';

/**
 * Asks the server for the demo song and answers its id, or null when the request was turned
 * away for want of a sign-in (the sign-in dialog is then the message). Throws the server's
 * reason when it could not be made, such as a disk that is too full.
 */
export async function requestDemoSong(): Promise<string | null> {
  const res = await apiFetch('/api/demo-song', { method: 'POST' });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(await readApiError(res, 'Could not open the demo song'));
  const data: { project_id?: unknown } | null = await res.json().catch(() => null);
  if (typeof data?.project_id !== 'string' || !data.project_id) {
    throw new Error('Could not open the demo song');
  }
  return data.project_id;
}
