/**
 * The studios the tests run against (playwright.config.ts starts them) and what the demo
 * library holds (backend/tools/seed_demo.py).
 */

const at = (port: number) => ({ port, url: `http://127.0.0.1:${port}` });

/** No passphrase: every test that is not about signing in uses this one. */
export const OPEN = at(8811);
/** A studio, a show and an owner passphrase, as a hosted studio has. */
export const LOCKED = at(8812);
/** No passphrase and no songs: a studio on its first day, where the demo song is made. */
export const FRESH = at(8813);

export const PASSPHRASES = {
  studio: 'browser-tests-studio',
  show: 'browser-tests-show',
  owner: 'browser-tests-owner',
};

/** The demo library's finished duet: word timings, chords, cover art, 62 seconds. */
export const SONG = {
  id: 'demo',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  firstLine: 'City lights are humming low tonight',
  firstLineAt: 6.0,
  seconds: 62,
};
