/**
 * A song's link as a person reads it: without the scheme and a leading "www.", and as it
 * was otherwise (a link's capitals are part of it). For a song that has no name yet, the
 * link is what tells it from the others.
 */
export function shownLink(url?: string | null): string | null {
  const text = (url ?? '').trim();
  if (!/^https?:\/\//i.test(text)) return null;
  return text.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') || null;
}
