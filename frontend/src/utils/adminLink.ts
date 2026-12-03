/**
 * `/?admin=1` opens the Server settings page and `/?admin=stats` the Server stats page: links
 * the owner can keep. The parameter leaves the address once the page has opened.
 *
 * Apart from utils/serverSettings so the first load reads the address without fetching the
 * list of settings, which belongs to the pages' own chunk.
 */

export const ADMIN_PARAM = 'admin';

/** The owner's pages. */
export type AdminPage = 'settings' | 'stats';

/** The owner's page an address opens, or null for an address that opens neither. */
export function adminPageAt(search: string): AdminPage | null {
  const params = new URLSearchParams(search);
  if (!params.has(ADMIN_PARAM)) return null;
  return params.get(ADMIN_PARAM) === 'stats' ? 'stats' : 'settings';
}

export function opensServerSettings(search: string): boolean {
  return adminPageAt(search) === 'settings';
}

/** The current address without the parameter. */
export function urlWithoutAdminParam(location: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  const params = new URLSearchParams(location.search);
  params.delete(ADMIN_PARAM);
  const query = params.toString();
  return `${location.pathname}${query ? `?${query}` : ''}${location.hash}`;
}
