/**
 * Why this server cannot do something, in words for whoever is using the studio.
 *
 * The server writes its reasons for its owner: a package's name, a requirements file,
 * environment variables. Somebody who came to sing can do nothing with those, so the page
 * says what is missing in plain words; the reason as the server wrote it stays on the
 * sentence as its `title`, for the owner. A reason that is already plain ("Not enough
 * memory") is shown as written.
 */

const PLAIN: [RegExp, string][] = [
  [/credentials|\bmodal\b/i, 'the cloud GPU is not set up'],
  [/not downloaded/i, 'its model is not downloaded'],
  [/not installed|too old/i, 'the software it needs is not installed'],
];

export function plainReason(reason?: string | null): string {
  const written = (reason ?? '').trim();
  if (!written) return '';
  return PLAIN.find(([pattern]) => pattern.test(written))?.[1] ?? written;
}
