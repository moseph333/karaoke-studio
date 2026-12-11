/**
 * The TV's cards between singers, as a real browser lays them out: jsdom measures nothing,
 * and whether a long name runs off a 720p screen or under the sign-up code is a matter of
 * measures.
 */

import { expect, test } from './support/fixtures';
import { cardWords, openTv, showOnTv, type Scene } from './support/tv';

const JOIN = 'https://karaoke.example.com/?join=K7Q2M9XD';
const NIGHT = 'Friday night karaoke at the Rusty Anchor Bar and Grill, all';
/** As long as a singer's name may be: two people who sing together. */
const SINGERS = 'Maximiliana Featherstonehaugh-Cholmondeley & Bartholomew Wolfeschle';
const LONG = {
  singer: SINGERS,
  title: 'Total Eclipse of the Heart (Extended Karaoke Version With Backing Vocals)',
  artist: 'Bonnie Tyler and the Very Long Named Orchestra',
  note: '10th song here',
};
const THEN = [
  { singer: 'Bartholomew Wolfeschlegelstein', title: 'Harbor Lights (Karaoke Version) [No Lead]' },
  { singer: 'Christopher-Alexander', title: 'Paper Satellites' },
  { singer: 'Dana', title: 'Ember Hour' },
];
const SHOUT = {
  text: 'Happy 30th birthday Samantha and congratulations Alex!!!!!!!',
  confetti: true,
};

/** Every card with as much on it as a night can put there. */
const FULL_CARDS: Record<string, Scene> = {
  'nobody is on': {
    kind: 'idle',
    title: NIGHT,
    next: THEN,
    join: JOIN,
    shout: SHOUT,
    lastCall: { in: 272 },
  },
  'a singer is called': {
    kind: 'upnext',
    title: NIGHT,
    now: LONG,
    next: THEN,
    join: JOIN,
    shout: SHOUT,
    lastCall: { in: 272 },
  },
  'a first-timer is called': {
    kind: 'upnext',
    title: NIGHT,
    now: { ...LONG, first: true },
    next: THEN,
    join: JOIN,
  },
  'a singer is called, with no code': {
    kind: 'upnext',
    title: NIGHT,
    now: LONG,
    next: THEN,
    shout: SHOUT,
  },
  'a singer walks on': {
    kind: 'walkon',
    title: NIGHT,
    now: { ...LONG, first: true },
    until: { in: 2.5 },
  },
  'the room is asked for noise': {
    kind: 'applause',
    title: NIGHT,
    now: LONG,
    until: { in: 5 },
    best: 71,
  },
  'the room has spoken': {
    kind: 'applause',
    title: NIGHT,
    now: LONG,
    until: { in: -1 },
    best: 71,
    result: { score: 94, verdict: 'The roof is gone', record: true, encore: true },
  },
  'the wheel has stopped': {
    kind: 'roulette',
    title: NIGHT,
    singer: SINGERS,
    reel: [
      { title: 'Halo', artist: 'Beyoncé' },
      { title: 'Jolene', artist: 'Dolly Parton' },
      { title: LONG.title, artist: LONG.artist },
    ],
    spin: 1,
    landed: true,
  },
};

for (const [size, name] of [
  [{ width: 1280, height: 720 }, 'a 720p TV'],
  [{ width: 1024, height: 768 }, 'a 4:3 projector'],
] as const) {
  test(`on ${name} every card keeps its words on the screen and clear of the code @everywhere`, async ({
    page,
  }) => {
    await openTv(page, size);

    for (const [when, scene] of Object.entries(FULL_CARDS)) {
      await showOnTv(page, scene);
      const words = await cardWords(page);

      expect(words.offScreen, `off the screen when ${when}`).toEqual([]);
      expect(words.underCode, `under the sign-up code when ${when}`).toEqual([]);
    }
  });
}

test('a card is the same card on a larger screen: its type grows with it', async ({ page }) => {
  const called: Scene = {
    kind: 'upnext',
    title: 'Friday',
    now: { singer: 'Ana', title: 'Halo' },
    next: THEN,
  };

  await openTv(page, { width: 1280, height: 720 });
  await showOnTv(page, called);
  const small = await cardWords(page);

  await page.setViewportSize({ width: 1920, height: 1080 });
  const large = await cardWords(page);

  for (const [said, size] of Object.entries(small.sizes)) {
    expect(large.sizes[said] / size, said).toBeCloseTo(1.5, 1);
  }
  // A short name is as large as a card sets one: 18 hundredths of the screen's height
  expect(small.sizes.Ana).toBeCloseTo(129.6, 0);
});
