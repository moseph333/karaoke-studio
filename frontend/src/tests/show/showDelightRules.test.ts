/**
 * The rules behind a show's walk-on note, shout-out and credits: what the room's history is
 * allowed to say of a singer, what a shout-out keeps of what was typed, and what the credits
 * make of a night's songs.
 */

import { describe, expect, it } from 'vitest';
import {
  ROLL_SPEED,
  creditOfPast,
  creditsCounts,
  creditsOf,
  rollHeight,
  rollSeconds,
  sungInQueue,
  tonight,
} from '../../utils/showCredits';
import type { PastNight, PastSinger } from '../../utils/showHistory';
import type { ShowQueue } from '../../utils/showQueue';
import {
  SHOUT_MAX,
  SHOW_SHOUT_STORAGE_KEY,
  cleanShout,
  loadShowShout,
  saveShowShout,
  stageShout,
} from '../../utils/showShout';
import {
  FIRST_TIME_NIGHTS,
  WALK_ON_MS,
  countAt,
  isMilestone,
  loadShowWalkOn,
  saveShowWalkOn,
  singerNote,
} from '../../utils/showWalkOn';

const HOUR = 3600;
const DAY = 24 * HOUR;
/** Now, in milliseconds, and in the seconds the history counts in. */
const NOW = Date.UTC(2026, 11, 4, 22, 0, 0);
const now = NOW / 1000;

const night = (endedAt: number, id = String(endedAt)): PastNight => ({
  id,
  title: 'Karaoke night',
  startedAt: endedAt - 3 * HOUR,
  endedAt,
  songs: 10,
  singers: 5,
});
const singer = (name: string, songs: number, lastAt: number): PastSinger => ({
  name,
  songs,
  lastAt,
});
/** Four earlier nights, a week apart, and tonight's, whose last song ended an hour ago. */
const nights = [
  night(now - HOUR),
  night(now - 7 * DAY),
  night(now - 14 * DAY),
  night(now - 21 * DAY),
];

describe('what the history says of a singer', () => {
  it('calls somebody it has never written down new, once it has nights enough to know', () => {
    expect(singerNote('Dana', { singers: [], nights }, NOW)).toBe('First time here');
  });

  it('says nothing of an unknown singer while the history is young', () => {
    const young = nights.slice(0, FIRST_TIME_NIGHTS);
    // Tonight's night is not an earlier one: two earlier nights are too few
    expect(singerNote('Dana', { singers: [], nights: young }, NOW)).toBeNull();
    expect(singerNote('Dana', { singers: [], nights: [] }, NOW)).toBeNull();
  });

  it('welcomes back somebody who sang on an earlier night and not yet tonight', () => {
    const singers = [singer('Dana', 3, now - 7 * DAY)];
    expect(singerNote('dana', { singers, nights }, NOW)).toBe('Welcome back');
    expect(singerNote('  DANA ', { singers, nights }, NOW)).toBe('Welcome back');
  });

  it('says nothing more of somebody who has already sung tonight', () => {
    const singers = [singer('Dana', 4, now - HOUR)];
    expect(singerNote('Dana', { singers, nights }, NOW)).toBeNull();
  });

  it('marks a round number of songs, whenever the last one was', () => {
    expect(singerNote('Dana', { singers: [singer('Dana', 9, now - HOUR)], nights }, NOW)).toBe(
      '10th song here'
    );
    expect(singerNote('Dana', { singers: [singer('Dana', 24, now - 7 * DAY)], nights }, NOW)).toBe(
      '25th song here'
    );
    expect(singerNote('Dana', { singers: [singer('Dana', 99, now - HOUR)], nights }, NOW)).toBe(
      '100th song here'
    );
  });

  it('counts 10, 25, 50, 75 and every fiftieth after as round', () => {
    const round = Array.from({ length: 260 }, (_, i) => i + 1).filter(isMilestone);
    expect(round).toEqual([10, 25, 50, 75, 100, 150, 200, 250]);
  });

  it('says nothing of nobody', () => {
    expect(singerNote('   ', { singers: [], nights }, NOW)).toBeNull();
  });
});

describe('the count that walks a singer on', () => {
  it('shows 3, 2, 1 over its three seconds and never 0', () => {
    expect(WALK_ON_MS).toBe(3000);
    expect(countAt(3000)).toBe(3);
    expect(countAt(2001)).toBe(3);
    expect(countAt(2000)).toBe(2);
    expect(countAt(1)).toBe(1);
    expect(countAt(0)).toBe(1);
    expect(countAt(-500)).toBe(1);
    // A clock that is a little ahead never shows a 4
    expect(countAt(3400)).toBe(3);
  });

  it('is on until the host turns it off, and stays as the host left it', () => {
    expect(loadShowWalkOn()).toBe(true);
    saveShowWalkOn(false);
    expect(loadShowWalkOn()).toBe(false);
    saveShowWalkOn(true);
    expect(loadShowWalkOn()).toBe(true);
  });
});

describe('a shout-out', () => {
  it('keeps one line of what was typed', () => {
    expect(cleanShout('  Happy   birthday\nSam!  ')).toBe('Happy birthday Sam!');
    expect(cleanShout('x'.repeat(200))).toHaveLength(SHOUT_MAX);
  });

  it('is kept in this browser until it is taken down', () => {
    expect(loadShowShout()).toBeNull();
    saveShowShout({ text: 'Happy birthday Sam!', confetti: true });
    expect(loadShowShout()).toEqual({ text: 'Happy birthday Sam!', confetti: true });
    saveShowShout(null);
    expect(loadShowShout()).toBeNull();
    expect(localStorage.getItem(SHOW_SHOUT_STORAGE_KEY)).toBeNull();
  });

  it('reads nothing from a value that is not a shout-out', () => {
    localStorage.setItem(SHOW_SHOUT_STORAGE_KEY, 'not json');
    expect(loadShowShout()).toBeNull();
    localStorage.setItem(SHOW_SHOUT_STORAGE_KEY, JSON.stringify({ text: '   ' }));
    expect(loadShowShout()).toBeNull();
    localStorage.setItem(SHOW_SHOUT_STORAGE_KEY, JSON.stringify({ text: 'Last call' }));
    expect(loadShowShout()).toEqual({ text: 'Last call', confetti: false });
  });

  it('goes on a card only while one is up, with confetti only when asked', () => {
    expect(stageShout(null)).toEqual({});
    expect(stageShout({ text: 'Last call', confetti: false })).toEqual({
      shout: { text: 'Last call' },
    });
    expect(stageShout({ text: 'Last call', confetti: true })).toEqual({
      shout: { text: 'Last call', confetti: true },
    });
  });
});

describe('the credits of a night', () => {
  const sung = [
    { singer: 'Alex', song: 'Dancing Queen · ABBA' },
    { singer: 'Bo', song: 'Halo' },
    { singer: 'alex', song: 'Jolene' },
    { singer: 'Cy', song: 'Valerie' },
    { singer: 'Alex', song: 'Africa' },
  ];

  it('names each singer once, in the order they first sang, with their songs', () => {
    const credits = creditsOf('Thursday night', sung);

    expect(credits?.title).toBe('Thursday night');
    expect(credits?.cast).toEqual([
      { singer: 'Alex', songs: ['Dancing Queen · ABBA', 'Jolene', 'Africa'] },
      { singer: 'Bo', songs: ['Halo'] },
      { singer: 'Cy', songs: ['Valerie'] },
    ]);
    expect(credits && creditsCounts(credits)).toBe('5 songs · 3 singers');
  });

  it('honours who opened, who closed and who sang the most', () => {
    expect(creditsOf('Thursday night', sung)?.honours).toEqual([
      { label: 'Opened the night', name: 'Alex' },
      { label: 'Closed the night', name: 'Alex' },
      { label: 'Sang the most: 3 songs', name: 'Alex' },
    ]);
  });

  it('names nobody as having sung the most when two singers tie', () => {
    const tied = creditsOf('Thursday night', sung.slice(0, 2));
    expect(tied?.honours.map((honour) => honour.label)).toEqual([
      'Opened the night',
      'Closed the night',
    ]);
  });

  it('gives a night of one singer no honours, and a night of no songs no credits', () => {
    const alone = creditsOf('Thursday night', [{ singer: 'Alex', song: 'Africa' }]);
    expect(alone?.honours).toEqual([]);
    expect(alone && creditsCounts(alone)).toBe('1 song · 1 singer');
    expect(creditsOf('Thursday night', [])).toBeNull();
  });

  it('names a library song with its artist and a video by its title alone', () => {
    const base = { singer: 'Alex', at: now };
    expect(
      creditOfPast({
        ...base,
        title: 'Neon Skyline',
        artist: 'The Midnight Static',
        kind: 'library',
      })
    ).toEqual({ singer: 'Alex', song: 'Neon Skyline · The Midnight Static' });
    // A video's "artist" is the channel that uploaded it
    expect(
      creditOfPast({
        ...base,
        title: 'ABBA - Dancing Queen',
        artist: 'Zoom Karaoke',
        kind: 'youtube',
      })
    ).toEqual({ singer: 'Alex', song: 'ABBA - Dancing Queen' });
  });

  it('takes tonight to be the history’s latest night while its last song is recent', () => {
    expect(tonight(nights, NOW)?.id).toBe(nights[0].id);
    expect(tonight(nights.slice(1), NOW)).toBeNull();
    expect(tonight([], NOW)).toBeNull();
  });

  it('reads the songs sung from the queue, leaving out the waiting and the skipped', () => {
    const video = (title: string) =>
      ({ kind: 'youtube', videoId: 'v', title, artist: 'Zoom Karaoke' }) as const;
    const queue: ShowQueue = [
      { id: '1', singer: 'Alex', status: 'done', source: video('Dancing Queen') },
      { id: '2', singer: 'Bo', status: 'skipped', source: video('Halo') },
      {
        id: '3',
        singer: 'Cy',
        status: 'done',
        source: { kind: 'library', projectId: 'demo', title: 'Neon Skyline', artist: 'Static' },
      },
      { id: '4', singer: 'Di', status: 'waiting', source: video('Jolene') },
    ];
    expect(sungInQueue(queue)).toEqual([
      { singer: 'Alex', song: 'Dancing Queen' },
      { singer: 'Cy', song: 'Neon Skyline · Static' },
    ]);
  });

  it('rolls at one speed: a longer night takes longer in proportion', () => {
    const short = creditsOf('Thursday night', sung.slice(0, 2));
    const long = creditsOf(
      'Thursday night',
      Array.from({ length: 60 }, (_, i) => ({ singer: `Singer ${i % 20}`, song: `Song ${i}` }))
    );
    if (!short || !long) throw new Error('no credits');
    expect(rollSeconds(short)).toBe(Math.round((100 + rollHeight(short)) / ROLL_SPEED));
    expect(rollSeconds(long)).toBeGreaterThan(rollSeconds(short) * 2);
    // Twenty singers and sixty songs pass in about a minute
    expect(rollSeconds(long)).toBeGreaterThan(40);
    expect(rollSeconds(long)).toBeLessThan(90);
  });
});
