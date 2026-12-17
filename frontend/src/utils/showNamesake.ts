/**
 * Whether a name typed into Add a singer is already in tonight's show.
 *
 * Two names are one singer when `singerKey` agrees (capitals and spacing do not tell
 * people apart). The host is never blocked: this only finds who the typed name would be
 * taken for, so Add a singer can say so and suggest another name for somebody else.
 * The song cited is never a roulette song that has not been told.
 */
import type { ShowSignup } from './showNight';
import { OLD_QUEUE_MS, singerKey, singersOf, type ShowEntry, type ShowQueue } from './showQueue';
import type { PastSinger } from './showHistory';
import { ROULETTE_NAME, isRouletteHidden } from './showRoulette';

export type NamesakeState = 'waiting' | 'on-stage' | 'signed-up' | 'sung' | 'here';

export interface Namesake {
  /** The name as the show writes it. */
  name: string;
  state: NamesakeState;
  /** The song cited; null when the show knows none. */
  song: string | null;
}

export interface Tonight {
  queue: ShowQueue;
  inbox: readonly (Pick<ShowSignup, 'singer' | 'source'> & { partners?: readonly string[] })[];
  /** The room's history: somebody whose last song is under OLD_QUEUE_MS old sang tonight. */
  singers: readonly PastSinger[];
}

/** The name an entry writes for the typed key, among its singer and partners. */
const written = (
  entry: { singer: string; partners?: readonly string[] },
  key: string
): string | undefined => singersOf(entry).find((name) => singerKey(name) === key);

const songOf = (entry: ShowEntry): string =>
  isRouletteHidden(entry) ? ROULETTE_NAME : entry.source.title;

/** Who tonight's show already has under the typed name, or null. */
export function namesakeOf(
  typed: string,
  tonight: Tonight,
  now: number = Date.now()
): Namesake | null {
  const key = singerKey(typed);
  if (!key) return null;

  const cite = (entry: ShowEntry, state: NamesakeState, song: boolean): Namesake | null => {
    const name = written(entry, key);
    return name === undefined ? null : { name, state, song: song ? songOf(entry) : null };
  };

  for (const entry of tonight.queue) {
    if (entry.status !== 'waiting') continue;
    const found = cite(entry, 'waiting', true);
    if (found) return found;
  }
  for (const entry of tonight.queue) {
    if (entry.status !== 'playing') continue;
    const found = cite(entry, 'on-stage', true);
    if (found) return found;
  }
  for (const signup of tonight.inbox) {
    const name = written(signup, key);
    if (name !== undefined) return { name, state: 'signed-up', song: signup.source.title };
  }
  for (let i = tonight.queue.length - 1; i >= 0; i--) {
    const entry = tonight.queue[i];
    if (entry.status !== 'done') continue;
    const found = cite(entry, 'sung', true);
    if (found) return found;
  }
  for (const entry of tonight.queue) {
    if (entry.status !== 'skipped') continue;
    const found = cite(entry, 'here', false);
    if (found) return found;
  }
  for (const past of tonight.singers) {
    if (singerKey(past.name) === key && now - past.lastAt * 1000 <= OLD_QUEUE_MS) {
      return { name: past.name, state: 'sung', song: null };
    }
  }
  return null;
}

/** The sentence Add a singer shows under the Singer field. */
export function namesakeNote(found: Namesake): string {
  const { name, song } = found;
  const first = {
    waiting: `${name} is already waiting to sing “${song}”.`,
    'on-stage': `${name} is on stage now with “${song}”.`,
    'signed-up': `${name} has already signed up for “${song}”.`,
    sung:
      song === null
        ? `${name} has already sung tonight.`
        : `${name} has already sung “${song}” tonight.`,
    here: `${name} is already in tonight’s show.`,
  }[found.state];
  return `${first} Somebody else? Give them another name, like ${name} B.`;
}
