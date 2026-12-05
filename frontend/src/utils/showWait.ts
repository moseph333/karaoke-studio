/**
 * How a guest's phone words the wait until their song.
 *
 * The venue's server guesses the seconds until a song in the line is called
 * (`services/show_wait.py`): the songs ahead and a changeover after each. It is a guess, so
 * it is said as one, in steps no finer than it is good for: five minutes at a time, "an
 * hour" past that, and nothing as exact as a clock.
 */

const MINUTE = 60;

/** The wait in words, as a sentence of its own: "About 15 minutes to go." */
export function waitWords(seconds: number): string {
  const minutes = seconds / MINUTE;
  if (minutes < 2.5) return 'Not long now.';
  if (minutes >= 90) return 'More than an hour to go.';
  if (minutes >= 52.5) return 'About an hour to go.';
  return `About ${Math.round(minutes / 5) * 5} minutes to go.`;
}
