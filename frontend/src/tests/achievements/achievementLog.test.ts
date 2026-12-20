/** What a person has done towards their achievements, kept in this browser by nickname. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  ACHIEVEMENTS_CHANGED_EVENT,
  ACHIEVEMENTS_KEY,
  achievementNotices,
  markTold,
  noteFavorite,
  noteLibrary,
  noteMark,
  notePracticePass,
  noteSongOpened,
  noteSongStarted,
  noteVisit,
  readAchievements,
  setAchievementNotices,
  SONGS_STARTED_KEY,
} from '../../utils/achievementLog';
import { setAuthUser } from '../../api';

const earnedIds = (user?: string) => Object.keys(readAchievements(user).earned).sort();
const song = (created_by: string, extra: Record<string, unknown> = {}) => ({
  status: 'ready' as const,
  created_by,
  ...extra,
});
const noon = new Date(2026, 11, 3, 12, 0);

describe('counting what somebody did', () => {
  beforeEach(() => {
    localStorage.clear();
    setAuthUser('Sam');
  });
  afterEach(() => vi.restoreAllMocks());

  it('starts with nothing', () => {
    expect(readAchievements()).toEqual({ marks: {}, earned: {}, untold: [] });
  });

  it('earns a thing done once the first time it is done', () => {
    noteMark('demo');
    expect(earnedIds()).toEqual(['sound-check']);
    expect(readAchievements().untold).toEqual(['sound-check']);
  });

  it('earns it once however often it is done', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    noteMark('demo');
    vi.spyOn(Date, 'now').mockReturnValue(9000);
    noteMark('demo');
    expect(readAchievements().marks.demo).toBe(2);
    expect(readAchievements().earned).toEqual({ 'sound-check': 1000 });
  });

  it('counts towards a goal and earns it there', () => {
    for (let n = 0; n < 9; n += 1) noteMark('videos');
    expect(earnedIds()).toEqual(['take-one']);
    noteMark('videos');
    expect(earnedIds()).toEqual(['box-set', 'take-one']);
  });

  it('keeps each nickname’s own, whatever its capitals', () => {
    noteMark('demo', 'Sam');
    noteMark('tour', 'Alex');
    expect(earnedIds('sam ')).toEqual(['sound-check']);
    expect(earnedIds('ALEX')).toEqual(['grand-tour']);
    expect(earnedIds('Robin')).toEqual([]);
  });

  it('counts for the nickname signed in when none is given', () => {
    setAuthUser('Robin');
    noteMark('demo');
    expect(earnedIds('Robin')).toEqual(['sound-check']);
    expect(earnedIds('Sam')).toEqual([]);
  });

  it('tells the page each time something changes, and not when nothing did', () => {
    const heard = vi.fn();
    window.addEventListener(ACHIEVEMENTS_CHANGED_EVENT, heard);
    noteMark('demo');
    noteFavorite();
    noteFavorite();
    window.removeEventListener(ACHIEVEMENTS_CHANGED_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('remembers who has been shown what', () => {
    noteMark('demo');
    noteMark('tour');
    markTold(['sound-check']);
    expect(readAchievements().untold).toEqual(['grand-tour']);
    expect(earnedIds()).toEqual(['grand-tour', 'sound-check']);
  });
});

describe('the library', () => {
  beforeEach(() => {
    localStorage.clear();
    setAuthUser('Sam');
  });

  it('counts the finished songs made under the nickname, and its favourites', () => {
    noteLibrary([
      song('Sam'),
      song('sam', { favorited_by: ['Alex', 'SAM'] }),
      song('Sam', { status: 'error' }),
      song('Sam', { status: 'separating' }),
      song('Alex', { favorited_by: ['Sam'] }),
      song('Alex'),
    ]);
    expect(readAchievements().marks).toEqual({ songs: 2, favorites: 2 });
    expect(earnedIds()).toEqual(['keeper', 'opening-night']);
  });

  it('gives a regular everything their library has already earned, in one change', () => {
    const heard = vi.fn();
    window.addEventListener(ACHIEVEMENTS_CHANGED_EVENT, heard);
    noteLibrary(Array.from({ length: 27 }, () => song('Sam', { favorited_by: ['Sam'] })));
    window.removeEventListener(ACHIEVEMENTS_CHANGED_EVENT, heard);
    expect(earnedIds()).toEqual([
      'greatest-hits',
      'keeper',
      'opening-night',
      'setlist',
      'songbook',
    ]);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('never counts down: songs deleted later take nothing back', () => {
    noteLibrary(Array.from({ length: 10 }, () => song('Sam')));
    noteLibrary([song('Sam')]);
    expect(readAchievements().marks.songs).toBe(10);
    expect(earnedIds()).toContain('setlist');
  });

  it('changes nothing for somebody with no songs', () => {
    const heard = vi.fn();
    window.addEventListener(ACHIEVEMENTS_CHANGED_EVENT, heard);
    noteLibrary([song('Alex'), song('Robin')]);
    window.removeEventListener(ACHIEVEMENTS_CHANGED_EVENT, heard);
    expect(heard).not.toHaveBeenCalled();
    expect(localStorage.getItem(ACHIEVEMENTS_KEY)).toBeNull();
  });

  it('counts a first song the moment it is open and finished', () => {
    noteSongOpened(song('Sam', { status: 'separating' }));
    expect(earnedIds()).toEqual([]);
    noteSongOpened(song('Sam'));
    expect(earnedIds()).toEqual(['opening-night']);
  });

  it('does not count a song somebody else made, the demo song included', () => {
    noteSongOpened(song('Karaoke Studio'));
    expect(earnedIds()).toEqual([]);
  });

  it('does not lose the library’s count to a song opened after it', () => {
    noteLibrary(Array.from({ length: 12 }, () => song('Sam')));
    noteSongOpened(song('Sam'));
    expect(readAchievements().marks.songs).toBe(12);
  });
});

describe('practice', () => {
  beforeEach(() => {
    localStorage.clear();
    setAuthUser('Sam');
  });

  it('earns the warm-up with any scored pass', () => {
    notePracticePass({ songId: 'a', share: 0.2, whole: false }, noon);
    expect(earnedIds()).toEqual(['warm-up']);
    expect(readAchievements().marks).toEqual({ passes: 1 });
  });

  it('keeps the best whole-song score as a percent', () => {
    notePracticePass({ songId: 'a', share: 0.724, whole: true }, noon);
    notePracticePass({ songId: 'a', share: 0.41, whole: true }, noon);
    expect(readAchievements().marks.score).toBe(72);
    expect(earnedIds()).toEqual(['crowd-pleaser', 'warm-up']);
  });

  it('does not take a good part of a song for a good song', () => {
    notePracticePass({ songId: 'a', share: 0.95, whole: false }, noon);
    expect(readAchievements().marks.score).toBeUndefined();
    expect(earnedIds()).toEqual(['warm-up']);
  });

  it('earns the showstopper at 90%', () => {
    notePracticePass({ songId: 'a', share: 0.9, whole: true }, noon);
    expect(earnedIds()).toEqual(['crowd-pleaser', 'showstopper', 'warm-up']);
  });

  it('counts each song sung through once, however often it is sung', () => {
    for (const songId of ['a', 'b', 'a', 'c', 'b', 'd']) {
      notePracticePass({ songId, share: 0.3, whole: true }, noon);
    }
    expect(readAchievements().marks.practised).toBe(4);
    notePracticePass({ songId: 'e', share: 0.3, whole: true }, noon);
    expect(earnedIds()).toContain('rehearsed');
  });

  it('knows practice after midnight from practice in the evening', () => {
    notePracticePass({ songId: 'a', share: 0.3, whole: false }, new Date(2026, 11, 3, 23, 59));
    expect(earnedIds()).not.toContain('after-hours');
    notePracticePass({ songId: 'a', share: 0.3, whole: false }, new Date(2026, 11, 4, 3, 59));
    expect(earnedIds()).toContain('after-hours');
  });

  it('is over by four in the morning', () => {
    notePracticePass({ songId: 'a', share: 0.3, whole: false }, new Date(2026, 11, 4, 4, 0));
    expect(earnedIds()).not.toContain('after-hours');
  });
});

describe('coming back', () => {
  beforeEach(() => {
    localStorage.clear();
    setAuthUser('Sam');
  });

  it('counts a day once however often the studio is opened on it', () => {
    noteVisit(new Date(2026, 11, 3, 9, 0));
    noteVisit(new Date(2026, 11, 3, 22, 30));
    expect(readAchievements().marks.days).toBe(1);
  });

  it('earns "Regular" on the seventh day', () => {
    for (let day = 1; day <= 6; day += 1) noteVisit(new Date(2026, 11, day, 20, 0));
    expect(earnedIds()).toEqual([]);
    noteVisit(new Date(2026, 11, 20, 20, 0));
    expect(earnedIds()).toEqual(['regular']);
  });

  it('turns the day over at the person’s own midnight', () => {
    noteVisit(new Date(2026, 11, 3, 23, 59));
    noteVisit(new Date(2026, 11, 4, 0, 1));
    expect(readAchievements().marks.days).toBe(2);
  });
});

describe('being told', () => {
  beforeEach(() => localStorage.clear());

  it('tells until asked not to', () => {
    expect(achievementNotices()).toBe(true);
    setAchievementNotices(false);
    expect(achievementNotices()).toBe(false);
    setAchievementNotices(true);
    expect(achievementNotices()).toBe(true);
  });

  it('keeps what was earned when the notices are switched off', () => {
    noteMark('demo', 'Sam');
    setAchievementNotices(false);
    noteMark('tour', 'Sam');
    expect(earnedIds('Sam')).toEqual(['grand-tour', 'sound-check']);
  });
});

describe('a browser that will not keep it', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('starts over from what it can read when the stored record is not one', () => {
    localStorage.setItem(ACHIEVEMENTS_KEY, '["not", "a", "record"]');
    expect(readAchievements('Sam')).toEqual({ marks: {}, earned: {}, untold: [] });
    localStorage.setItem(
      ACHIEVEMENTS_KEY,
      JSON.stringify({ people: { sam: { marks: { demo: 'many', tour: 2 }, earned: 7 } } })
    );
    expect(readAchievements('Sam').marks).toEqual({ tour: 2 });
  });

  it('counts for the visit when storage refuses to be written', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => noteMark('demo', 'Sam')).not.toThrow();
  });

  it('counts nothing for a nickname that is empty', () => {
    noteMark('demo', '   ');
    expect(localStorage.getItem(ACHIEVEMENTS_KEY)).toBeNull();
  });
});

describe('under the default nickname', () => {
  // A studio without a passphrase asks for no nickname: everybody there is "Friend", and a
  // first visitor used to be credited with every song the others had made
  beforeEach(() => {
    localStorage.clear();
    setAuthUser('Friend');
  });

  const friends = (id: string, extra: Record<string, unknown> = {}) =>
    song('Friend', { id, ...extra });

  it('credits a visitor with none of the library’s songs', () => {
    noteLibrary([friends('a'), friends('b'), friends('c')]);

    expect(readAchievements().marks.songs).toBeUndefined();
    expect(earnedIds()).toEqual([]);
  });

  it('does not count a song the visitor only opened', () => {
    noteSongOpened(friends('a'));

    expect(earnedIds()).toEqual([]);
  });

  it('counts the songs this browser started, once they are finished', () => {
    noteSongStarted('b');
    noteLibrary([friends('a'), friends('b', { status: 'separating' })]);
    expect(earnedIds()).toEqual([]);

    noteLibrary([friends('a'), friends('b')]);

    expect(readAchievements().marks.songs).toBe(1);
    expect(earnedIds()).toEqual(['opening-night']);
  });

  it('counts a song this browser started the moment it is open and finished', () => {
    noteSongStarted('b');

    noteSongOpened(friends('b'));

    expect(earnedIds()).toEqual(['opening-night']);
  });

  it('still counts the favourites kept under it', () => {
    noteLibrary([friends('a', { favorited_by: ['Friend'] })]);

    expect(readAchievements().marks).toEqual({ favorites: 1 });
  });

  it('remembers a started song once, and only the latest five hundred', () => {
    noteSongStarted('a');
    noteSongStarted('a');
    expect(JSON.parse(localStorage.getItem(SONGS_STARTED_KEY) ?? '[]')).toEqual(['a']);

    for (let n = 0; n < 505; n++) noteSongStarted(`song${n}`);
    const kept = JSON.parse(localStorage.getItem(SONGS_STARTED_KEY) ?? '[]') as string[];
    expect(kept).toHaveLength(500);
    expect(kept).not.toContain('a');
    expect(kept[kept.length - 1]).toBe('song504');
  });

  it('says nothing of a song with no id', () => {
    noteSongStarted('');
    noteSongStarted(undefined);

    expect(localStorage.getItem(SONGS_STARTED_KEY)).toBeNull();
  });
});

describe('under a nickname of one’s own', () => {
  beforeEach(() => {
    localStorage.clear();
    setAuthUser('Sam');
  });

  it('counts the songs made under it wherever they were started', () => {
    noteLibrary([song('Sam', { id: 'a' }), song('Sam', { id: 'b' })]);

    expect(readAchievements().marks.songs).toBe(2);
  });
});
