/**
 * How the stats pages write their numbers (`utils/statsFormat`), and what they take from
 * the server's answers (`utils/showStats`, `utils/serverStats`).
 */
import { describe, expect, it } from 'vitest';
import { adminPageAt, opensServerSettings } from '../../utils/adminLink';
import { cloudWorkName, isServerStats, otherJobsWords, presetName } from '../../utils/serverStats';
import { parseShowStats } from '../../utils/showStats';
import {
  clockMinutes,
  countWords,
  dayWords,
  durationWords,
  plural,
  share,
  sizeWords,
} from '../../utils/statsFormat';
import { quietShowStats, serverStats, showStats } from '../helpers/statsFixtures';

describe('numbers in words', () => {
  it('counts with the right noun', () => {
    expect(plural(1, 'song')).toBe('1 song');
    expect(plural(0, 'song')).toBe('0 songs');
    expect(plural(3, 'song')).toBe('3 songs');
    expect(plural(2, 'set of stems', 'sets of stems')).toBe('2 sets of stems');
    expect(countWords(6.6)).toBe('7');
  });

  it('writes a length of time in its two largest units', () => {
    expect(durationWords(0)).toBe('0 s');
    expect(durationWords(45)).toBe('45 s');
    expect(durationWords(12 * 60)).toBe('12 min');
    expect(durationWords(3 * 3600)).toBe('3 h');
    expect(durationWords(3 * 3600 + 5 * 60)).toBe('3 h 5 min');
    expect(durationWords(52 * 3600)).toBe('2 d 4 h');
    expect(durationWords(48 * 3600)).toBe('2 d');
    expect(durationWords(-5)).toBe('0 s');
  });

  it('writes a size in the unit that fits it', () => {
    expect(sizeWords(0)).toBe('0 B');
    expect(sizeWords(512 * 1024)).toBe('512 KB');
    expect(sizeWords(1.44 * 1024 ** 3)).toBe('1.4 GB');
    expect(sizeWords(250 * 1024 ** 3)).toBe('250 GB');
  });

  it('names a day as the server dates it, whatever this clock says', () => {
    const now = new Date(2025, 11, 20);
    expect(dayWords('2025-12-05', now)).toMatch(/5/);
    expect(dayWords('2025-12-05', now)).toMatch(/Dec/);
    expect(dayWords('2025-12-05', now)).not.toMatch(/2025/);
    expect(dayWords('2024-12-05', now)).toMatch(/2024/);
    expect(dayWords('not a day')).toBe('not a day');
  });

  it('gives a bar its share of the whole, never more than all of it', () => {
    expect(share(1, 4)).toBe(25);
    expect(share(9, 4)).toBe(100);
    expect(share(3, 0)).toBe(0);
    expect(share(-1, 4)).toBe(0);
  });

  it('tells the server how far this clock is from UTC', () => {
    const at = (offset: number) => ({ getTimezoneOffset: () => offset }) as Date;
    expect(clockMinutes(at(-60))).toBe(60);
    expect(clockMinutes(at(300))).toBe(-300);
    expect(clockMinutes(at(Number.NaN))).toBe(0);
  });
});

describe("a room's numbers", () => {
  it('are read as the server sends them', () => {
    expect(parseShowStats(showStats(7))).toEqual(showStats(7));
    expect(parseShowStats(quietShowStats(0))).toEqual(quietShowStats(0));
  });

  it('are refused when the answer is something else', () => {
    expect(parseShowStats(null)).toBeNull();
    expect(parseShowStats({})).toBeNull();
    expect(parseShowStats({ songs: 3 })).toBeNull();
    expect(parseShowStats('42')).toBeNull();
  });

  it('leave out rows with no name and read a missing number as none', () => {
    const read = parseShowStats({
      songs: 2,
      top_songs: [{ title: '', count: 2 }, { title: 'Jolene', source: 'elsewhere' }, 'Jolene'],
      top_singers: [{ singer: 'Maya', songs: 'two' }, null],
      by_night: [{ name: 'A night with no day' }],
    });

    expect(read?.top_songs).toEqual([
      { title: 'Jolene', artist: '', source: 'youtube', count: 0, singers: 0 },
    ]);
    expect(read?.top_singers).toEqual([{ singer: 'Maya', songs: 0, nights: 0 }]);
    expect(read?.by_night).toEqual([]);
    expect(read?.since).toBeNull();
  });
});

describe("the owner's numbers", () => {
  it('are taken only whole', () => {
    expect(isServerStats(serverStats())).toBe(true);
    expect(isServerStats({})).toBe(false);
    expect(isServerStats(null)).toBe(false);
    expect(isServerStats({ ...serverStats(), disk: null })).toBe(false);
    expect(isServerStats({ ...serverStats(), shows: { rooms: [] } })).toBe(false);
  });

  it('name stem qualities, cloud work and the other jobs in words', () => {
    expect(presetName('best')).toBe('Best');
    expect(presetName('other')).toBe('Another way');
    expect(presetName('mystery')).toBe('mystery');
    expect(cloudWorkName('separate')).toMatch(/stems/);
    expect(cloudWorkName('something_new')).toBe('something_new');
    expect(
      otherJobsWords([
        { what: 'stems', done: 3 },
        { what: 'song loop', done: 1 },
        { what: 'lyrics', done: 0 },
      ])
    ).toBe('3 sets of stems re-made, 1 song loop');
  });
});

describe('the links the owner keeps', () => {
  it('open the page they name', () => {
    expect(adminPageAt('?admin=stats')).toBe('stats');
    expect(adminPageAt('?admin=1')).toBe('settings');
    expect(adminPageAt('?admin')).toBe('settings');
    expect(adminPageAt('?project=abc')).toBeNull();
    expect(opensServerSettings('?admin=stats')).toBe(false);
    expect(opensServerSettings('?admin=1')).toBe(true);
  });
});
