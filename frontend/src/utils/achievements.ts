/**
 * Achievements: small things to have done in the studio. The first group is for somebody new
 * (each is one thing to try once), the second for people who keep coming back (counts that
 * take a while). This file is the list and the rule that decides one is earned; what has
 * been counted is kept by `utils/achievementLog`.
 *
 * An achievement is earned when its mark reaches its goal. A mark is a number the studio
 * keeps for a person: how many songs they made, their best practice score, the days they
 * came back.
 */

export type Mark =
  /** Times the demo song was opened. */
  | 'demo'
  /** Tours taken. */
  | 'tour'
  /** Finished songs in the library made under the nickname. */
  | 'songs'
  /** Times a song's key was changed. */
  | 'key'
  /** Times a song's lyrics or timing were saved. */
  | 'edits'
  /** Songs kept as favourites. */
  | 'favorites'
  /** Practice passes that were scored. */
  | 'passes'
  /** Videos exported. */
  | 'videos'
  /** Times the stage was put on a second screen. */
  | 'stage'
  /** Singers seen through their song on a karaoke night. */
  | 'singers'
  /** Different songs sung all the way through in practice. */
  | 'practised'
  /** The best whole-song practice score, as a percent. */
  | 'score'
  /** Different days the studio was opened. */
  | 'days'
  /** Practice passes sung between midnight and four in the morning. */
  | 'late';

export type Marks = Partial<Record<Mark, number>>;

export type AchievementGroup = 'first' | 'regular';

export interface Achievement {
  id: string;
  group: AchievementGroup;
  name: string;
  /** What to do for it, as the list says it. */
  how: string;
  /** What was done, as the notice says it. */
  did: string;
  mark: Mark;
  goal: number;
  /** The mark is a percent, not a count: progress reads "Best so far: 62%". */
  percent?: boolean;
}

export const ACHIEVEMENT_GROUPS: { id: AchievementGroup; title: string; text: string }[] = [
  { id: 'first', title: 'First steps', text: 'One thing to try, once each.' },
  { id: 'regular', title: 'Regulars', text: 'These take a while.' },
];

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: 'sound-check',
    group: 'first',
    name: 'Sound check',
    how: 'Open the demo song.',
    did: 'You opened the demo song.',
    mark: 'demo',
    goal: 1,
  },
  {
    id: 'grand-tour',
    group: 'first',
    name: 'The grand tour',
    how: 'Take the tour of the home screen or the studio.',
    did: 'You took the tour.',
    mark: 'tour',
    goal: 1,
  },
  {
    id: 'opening-night',
    group: 'first',
    name: 'Opening night',
    how: 'Make your first song.',
    did: 'You made your first song.',
    mark: 'songs',
    goal: 1,
  },
  {
    id: 'your-key',
    group: 'first',
    name: 'Your key',
    how: 'Move a song up or down to suit your voice.',
    did: 'You moved a song into your own key.',
    mark: 'key',
    goal: 1,
  },
  {
    id: 'fine-tuning',
    group: 'first',
    name: 'Fine tuning',
    how: 'Fix a song’s lyrics or their timing, and save it.',
    did: 'You fixed a song’s lyrics and saved them.',
    mark: 'edits',
    goal: 1,
  },
  {
    id: 'keeper',
    group: 'first',
    name: 'Keeper',
    how: 'Keep a song among your favorites.',
    did: 'You kept a song among your favorites.',
    mark: 'favorites',
    goal: 1,
  },
  {
    id: 'warm-up',
    group: 'first',
    name: 'Warm-up',
    how: 'Sing a part of a song in practice, with the microphone on.',
    did: 'You sang your first practice pass.',
    mark: 'passes',
    goal: 1,
  },
  {
    id: 'take-one',
    group: 'first',
    name: 'Take one',
    how: 'Export a karaoke video.',
    did: 'You exported your first video.',
    mark: 'videos',
    goal: 1,
  },
  {
    id: 'big-screen',
    group: 'first',
    name: 'Big screen',
    how: 'Put the stage on a second screen.',
    did: 'You put the stage on a second screen.',
    mark: 'stage',
    goal: 1,
  },
  {
    id: 'open-mic',
    group: 'first',
    name: 'Open mic',
    how: 'Host a karaoke night and see a singer through their song.',
    did: 'You saw a singer through their song.',
    mark: 'singers',
    goal: 1,
  },
  {
    id: 'setlist',
    group: 'regular',
    name: 'Setlist',
    how: 'Make 10 songs.',
    did: 'You have made 10 songs.',
    mark: 'songs',
    goal: 10,
  },
  {
    id: 'songbook',
    group: 'regular',
    name: 'Songbook',
    how: 'Make 25 songs.',
    did: 'You have made 25 songs.',
    mark: 'songs',
    goal: 25,
  },
  {
    id: 'jukebox',
    group: 'regular',
    name: 'Jukebox',
    how: 'Make 50 songs.',
    did: 'You have made 50 songs.',
    mark: 'songs',
    goal: 50,
  },
  {
    id: 'greatest-hits',
    group: 'regular',
    name: 'Greatest hits',
    how: 'Keep 10 songs among your favorites.',
    did: 'You have 10 favorites.',
    mark: 'favorites',
    goal: 10,
  },
  {
    id: 'rehearsed',
    group: 'regular',
    name: 'Rehearsed',
    how: 'Sing 5 different songs all the way through in practice.',
    did: 'You have sung 5 songs all the way through in practice.',
    mark: 'practised',
    goal: 5,
  },
  {
    id: 'crowd-pleaser',
    group: 'regular',
    name: 'Crowd pleaser',
    how: 'Sing 70% of a whole song in tune in practice.',
    did: 'You sang 70% of a whole song in tune.',
    mark: 'score',
    goal: 70,
    percent: true,
  },
  {
    id: 'showstopper',
    group: 'regular',
    name: 'Showstopper',
    how: 'Sing 90% of a whole song in tune in practice.',
    did: 'You sang 90% of a whole song in tune.',
    mark: 'score',
    goal: 90,
    percent: true,
  },
  {
    id: 'box-set',
    group: 'regular',
    name: 'Box set',
    how: 'Export 10 karaoke videos.',
    did: 'You have exported 10 videos.',
    mark: 'videos',
    goal: 10,
  },
  {
    id: 'regular',
    group: 'regular',
    name: 'Regular',
    how: 'Come back on 7 different days.',
    did: 'You have been here on 7 different days.',
    mark: 'days',
    goal: 7,
  },
  {
    id: 'residency',
    group: 'regular',
    name: 'Residency',
    how: 'Come back on 30 different days.',
    did: 'You have been here on 30 different days.',
    mark: 'days',
    goal: 30,
  },
  {
    id: 'full-house',
    group: 'regular',
    name: 'Full house',
    how: 'See 25 singers through their songs on karaoke nights.',
    did: 'You have seen 25 singers through their songs.',
    mark: 'singers',
    goal: 25,
  },
  {
    id: 'after-hours',
    group: 'regular',
    name: 'After hours',
    how: 'Practise a song between midnight and 4 in the morning.',
    did: 'You practised after midnight.',
    mark: 'late',
    goal: 1,
  },
];

const BY_ID = new Map(ACHIEVEMENTS.map((achievement) => [achievement.id, achievement]));

export function achievementById(id: string): Achievement | undefined {
  return BY_ID.get(id);
}

/** Whether the marks have reached the achievement's goal. */
export function reached(achievement: Achievement, marks: Marks): boolean {
  return (marks[achievement.mark] ?? 0) >= achievement.goal;
}

/**
 * How far along an achievement that is not earned yet is, or null where there is nothing to
 * say: a thing done once has no halfway.
 */
export function progressText(achievement: Achievement, marks: Marks): string | null {
  const value = Math.max(0, Math.floor(marks[achievement.mark] ?? 0));
  if (achievement.percent) return value > 0 ? `Best so far: ${value}%` : null;
  if (achievement.goal <= 1) return null;
  return `${Math.min(value, achievement.goal)} of ${achievement.goal}`;
}

/** Names in a sentence: "A", "A and B", "A, B and 2 more". */
function listed(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** What a notice says of the achievements just earned, or null for none. */
export function noticeText(ids: readonly string[]): string | null {
  const earned = ids.map(achievementById).filter((a): a is Achievement => Boolean(a));
  if (earned.length === 0) return null;
  if (earned.length === 1) return `Achievement: ${earned[0].name}. ${earned[0].did}`;
  return `${earned.length} achievements: ${listed(earned.map((a) => a.name))}.`;
}
