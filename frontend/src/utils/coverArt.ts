/**
 * A song's cover art at the size lists and headers show it.
 *
 * The picture a song keeps is the one it was downloaded with (1280x720 and around a hundred
 * kB for a YouTube upload), which is what the stage and the exports draw. A list shows it in
 * a square of 48 to 96 px, so the server cuts that square out (`GET
 * /api/project/{id}/cover`, a few kB) and the browser picks the 96 or 192 px one by its
 * screen's density. A picture that lives on another site is used as it is.
 */

/** The sides the cover route makes; the first is the one an ordinary screen gets. */
export const COVER_SIDES = [96, 192] as const;

interface SongWithCover {
  id: string;
  thumbnail_url?: string | null;
}

/** Spread onto an `<img>`. `srcSet` comes first on purpose, see `coverArt`. */
export interface CoverArt {
  srcSet?: string;
  src: string;
}

/** The `src` and `srcSet` of a song's small cover, or null for a song without one. */
export function coverArt(song: SongWithCover): CoverArt | null {
  const url = song.thumbnail_url;
  if (!url) return null;
  // Only a picture this server keeps can be cut down by it
  if (!url.startsWith('/static/')) return { src: url };
  const [small, large] = COVER_SIDES;
  const sized = (side: number) => `/api/project/${encodeURIComponent(song.id)}/cover?size=${side}`;
  // React sets attributes in this order, and Safari starts loading `src` the moment it is
  // set: with `src` first, a dense screen (every iPhone) fetched the small cover and then the
  // large one. With `srcSet` first it fetches only the one it will show
  return { srcSet: `${sized(small)} 1x, ${sized(large)} 2x`, src: sized(small) };
}
