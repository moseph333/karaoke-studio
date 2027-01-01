/**
 * `/?whats-new=1` opens the What's new page: a link somebody can keep. The studio also
 * opens it from Help, the command palette and the banner.
 */

export const WHATS_NEW_PARAM = 'whats-new';

/** Whether an address opens the What's new page. */
export function opensWhatsNew(search: string): boolean {
  return new URLSearchParams(search).has(WHATS_NEW_PARAM);
}

/** The current address with the What's new page open. */
export function urlWithWhatsNew(location: Pick<Location, 'pathname' | 'search' | 'hash'>): string {
  const params = new URLSearchParams(location.search);
  params.set(WHATS_NEW_PARAM, '1');
  const query = params.toString();
  return `${location.pathname}${query ? `?${query}` : ''}${location.hash}`;
}

/** The current address without the What's new parameter. */
export function urlWithoutWhatsNew(
  location: Pick<Location, 'pathname' | 'search' | 'hash'>
): string {
  const params = new URLSearchParams(location.search);
  params.delete(WHATS_NEW_PARAM);
  const query = params.toString();
  return `${location.pathname}${query ? `?${query}` : ''}${location.hash}`;
}
