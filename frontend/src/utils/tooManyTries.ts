/**
 * What to say when the server refuses a sign-in because of too many wrong tries (429).
 *
 * The server's own sentence says "try again later". It also sends how long the wait is
 * (`Retry-After`, in seconds), and during that wait it refuses the right passphrase as
 * well, which reads as "my passphrase is wrong" unless it is said.
 */
export function tooManyTries(res: Pick<Response, 'status' | 'headers'>): string | null {
  if (res.status !== 429) return null;
  const seconds = Number(res.headers?.get('Retry-After'));
  const wait =
    !Number.isFinite(seconds) || seconds <= 0
      ? 'about a minute'
      : seconds < 90
        ? `the next ${Math.ceil(seconds)} seconds`
        : `the next ${Math.ceil(seconds / 60)} minutes`;
  return `Too many wrong tries. Every try is refused for ${wait}, the right passphrase too.`;
}
