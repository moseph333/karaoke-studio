/** The list of achievements: what there is to earn, and how one reads when it is not yet. */
import { describe, it, expect } from 'vitest';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_GROUPS,
  achievementById,
  noticeText,
  progressText,
  reached,
} from '../../utils/achievements';

const byId = (id: string) => {
  const achievement = achievementById(id);
  if (!achievement) throw new Error(`No achievement ${id}`);
  return achievement;
};

describe('the achievements there are', () => {
  it('names each one once', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    expect(new Set(ACHIEVEMENTS.map((a) => a.name)).size).toBe(ACHIEVEMENTS.length);
  });

  it('has some for somebody new and some for regulars', () => {
    for (const group of ACHIEVEMENT_GROUPS) {
      expect(ACHIEVEMENTS.filter((a) => a.group === group.id).length).toBeGreaterThanOrEqual(5);
    }
    expect(ACHIEVEMENTS.every((a) => ACHIEVEMENT_GROUPS.some((g) => g.id === a.group))).toBe(true);
  });

  it('asks somebody new for one thing, once', () => {
    for (const achievement of ACHIEVEMENTS.filter((a) => a.group === 'first')) {
      expect(achievement.goal, achievement.id).toBe(1);
    }
  });

  it('says what to do and what was done in whole sentences', () => {
    for (const achievement of ACHIEVEMENTS) {
      expect(achievement.how, achievement.id).toMatch(/^[A-Z].*\.$/);
      expect(achievement.did, achievement.id).toMatch(/^You .*\.$/);
      expect(achievement.goal, achievement.id).toBeGreaterThan(0);
    }
  });

  it('names the goal of a count in what it asks for', () => {
    for (const achievement of ACHIEVEMENTS.filter((a) => a.goal > 1)) {
      expect(achievement.how, achievement.id).toContain(String(achievement.goal));
    }
  });
});

describe('when one is earned', () => {
  it('is earned at its goal and not before', () => {
    const setlist = byId('setlist');
    expect(reached(setlist, {})).toBe(false);
    expect(reached(setlist, { songs: 9 })).toBe(false);
    expect(reached(setlist, { songs: 10 })).toBe(true);
    expect(reached(setlist, { songs: 31 })).toBe(true);
  });

  it('earns every step of a count that has been passed', () => {
    const earned = ACHIEVEMENTS.filter((a) => reached(a, { songs: 30 })).map((a) => a.id);
    expect(earned).toEqual(['opening-night', 'setlist', 'songbook']);
  });
});

describe('how far along one is', () => {
  it('counts towards a goal', () => {
    expect(progressText(byId('setlist'), {})).toBe('0 of 10');
    expect(progressText(byId('setlist'), { songs: 4 })).toBe('4 of 10');
    expect(progressText(byId('residency'), { days: 12 })).toBe('12 of 30');
  });

  it('has nothing to say of a thing done once', () => {
    expect(progressText(byId('sound-check'), {})).toBeNull();
  });

  it('gives the best score so far, once there is one', () => {
    expect(progressText(byId('showstopper'), {})).toBeNull();
    expect(progressText(byId('showstopper'), { score: 62 })).toBe('Best so far: 62%');
  });
});

describe('what a notice says', () => {
  it('names one and says what was done', () => {
    expect(noticeText(['opening-night'])).toBe(
      'Achievement: Opening night. You made your first song.'
    );
  });

  it('lists two or three by name', () => {
    expect(noticeText(['opening-night', 'keeper'])).toBe(
      '2 achievements: Opening night and Keeper.'
    );
    expect(noticeText(['opening-night', 'keeper', 'setlist'])).toBe(
      '3 achievements: Opening night, Keeper and Setlist.'
    );
  });

  it('names the first two of many and counts the rest', () => {
    expect(noticeText(['opening-night', 'setlist', 'songbook', 'keeper', 'greatest-hits'])).toBe(
      '5 achievements: Opening night, Setlist and 3 more.'
    );
  });

  it('says nothing for none, or for ones it does not know', () => {
    expect(noticeText([])).toBeNull();
    expect(noticeText(['retired-achievement'])).toBeNull();
  });
});
