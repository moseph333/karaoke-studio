/**
 * What to say when a sign-in is refused.
 *
 * Only the server itself can say a passphrase is wrong, and it says so in a JSON `detail`
 * with 401 (or 403). Any other answer without one (a proxy's 502 page while the server
 * restarts for an update, a gateway's timeout) is not about the passphrase at all, and used
 * to be reported as a wrong one: somebody typing the right passphrase during a deploy was
 * told it was incorrect, and typed it again and again.
 */

import { readApiError } from '../api';
import { tooManyTries } from './tooManyTries';

export const SERVER_DID_NOT_ANSWER =
  'The server did not answer. It may be restarting: try again in a moment.';

/** The sentence for a refused sign-in; `wrong` is what a wrong passphrase is called here. */
export async function signInRefusal(
  res: Pick<Response, 'status' | 'headers' | 'json'>,
  wrong: string
): Promise<string> {
  const limited = tooManyTries(res);
  if (limited) return limited;
  const said = await readApiError(res, '');
  if (said) return said;
  return res.status === 401 || res.status === 403 ? wrong : SERVER_DID_NOT_ANSWER;
}
