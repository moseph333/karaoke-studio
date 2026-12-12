/**
 * Favourites: the songs somebody keeps to find again. The server keeps them on each song
 * under the nickname (`favorited_by`), like the songs a person made, so they are the same on
 * every device that nickname is used on. A nickname is told apart whatever its capitals.
 */

import { apiFetch, readApiError } from '../api';
import type { ProjectState } from '../types';
import type { RequestBody } from '../apiSchema';

type Favorited = Pick<ProjectState, 'favorited_by'>;

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether the song is one of this nickname's favourites. */
export function isFavorite(project: Favorited | null | undefined, user: string): boolean {
  return Boolean(project?.favorited_by?.some((name) => sameName(name, user)));
}

/** The song's list with the nickname on it or off it. */
export function withFavorite(
  names: readonly string[] | undefined,
  user: string,
  favorite: boolean
): string[] {
  const others = (names ?? []).filter((name) => !sameName(name, user));
  if (!favorite) return others;
  return others.length === (names ?? []).length ? [...others, user.trim()] : [...(names ?? [])];
}

/**
 * Keeps a song among the nickname's favourites, or drops it. `apply` is given the song's new
 * list at once, so the heart answers the press, then the list the server saved; when the
 * server refuses or cannot be reached it is given the old list back and the error is thrown.
 */
export async function saveFavorite(
  project: Favorited & Pick<ProjectState, 'id'>,
  user: string,
  favorite: boolean,
  apply: (names: string[]) => void
): Promise<void> {
  const before = [...(project.favorited_by ?? [])];
  apply(withFavorite(before, user, favorite));
  try {
    const res = await apiFetch(`/api/project/${project.id}/favorite`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user, favorite } satisfies RequestBody<
        '/api/project/{project_id}/favorite',
        'put'
      >),
    });
    if (!res.ok) throw new Error(await readApiError(res, 'Could not save your favorites'));
    const saved: { favorited_by?: unknown } | null = await res.json().catch(() => null);
    if (Array.isArray(saved?.favorited_by)) apply(saved.favorited_by.map(String));
  } catch (err) {
    apply(before);
    throw err;
  }
}
