/** Who tonight's show already has under a typed name, and what Add a singer says of it. */
import { describe, expect, it } from 'vitest';
import { namesakeNote, namesakeOf, type Namesake, type Tonight } from '../../utils/showNamesake';
import type { ShowEntry, ShowEntryStatus } from '../../utils/showQueue';

const NOW = 1_800_000_000_000;
const video = (title: string) =>
  ({ kind: 'youtube', videoId: 'WHayJZ3eMcE', title, artist: 'Sing King' }) as const;
const entry = (
  singer: string,
  title: string,
  status: ShowEntryStatus,
  more: Partial<ShowEntry> = {}
): ShowEntry => ({ id: `${singer}-${title}`, singer, source: video(title), status, ...more });
const tonight = (more: Partial<Tonight> = {}): Tonight => ({
  queue: [],
  inbox: [],
  singers: [],
  ...more,
});
const found = (typed: string, t: Tonight) => namesakeOf(typed, t, NOW);

describe('namesakeOf', () => {
  it('finds a waiting singer, with their song', () => {
    const t = tonight({ queue: [entry('Chris', 'Jolene', 'waiting')] });
    expect(found('Chris', t)).toEqual({ name: 'Chris', state: 'waiting', song: 'Jolene' });
  });

  it('finds the singer on stage', () => {
    const t = tonight({ queue: [entry('Chris', 'Jolene', 'playing')] });
    expect(found('Chris', t)).toEqual({ name: 'Chris', state: 'on-stage', song: 'Jolene' });
  });

  it('finds a sign-up in the inbox', () => {
    const t = tonight({ inbox: [{ singer: 'Chris', source: video('Halo') }] });
    expect(found('Chris', t)).toEqual({ name: 'Chris', state: 'signed-up', song: 'Halo' });
  });

  it('finds somebody who has sung, by their last song', () => {
    const t = tonight({
      queue: [entry('Chris', 'Old', 'done'), entry('Chris', 'Newer', 'done')],
    });
    expect(found('Chris', t)).toEqual({ name: 'Chris', state: 'sung', song: 'Newer' });
  });

  it('finds a skipped singer, with no song', () => {
    const t = tonight({ queue: [entry('Chris', 'Jolene', 'skipped')] });
    expect(found('Chris', t)).toEqual({ name: 'Chris', state: 'here', song: null });
  });

  it('finds somebody the history says sang tonight, with no song', () => {
    const t = tonight({ singers: [{ name: 'Chris', songs: 3, lastAt: NOW / 1000 - 3600 }] });
    expect(found('Chris', t)).toEqual({ name: 'Chris', state: 'sung', song: null });
  });

  it('cites in order: waiting, on stage, signed up, sung, skipped, history', () => {
    const queue = [
      entry('Chris', 'Done', 'done'),
      entry('Chris', 'Skip', 'skipped'),
      entry('Chris', 'Now', 'playing'),
      entry('Chris', 'Next', 'waiting'),
    ];
    const inbox = [{ singer: 'Chris', source: video('Halo') }];
    const singers = [{ name: 'Chris', songs: 1, lastAt: NOW / 1000 }];
    expect(found('Chris', tonight({ queue, inbox, singers }))?.state).toBe('waiting');
    expect(found('Chris', tonight({ queue: queue.slice(0, 3), inbox, singers }))?.state).toBe(
      'on-stage'
    );
    expect(found('Chris', tonight({ queue: queue.slice(0, 2), inbox, singers }))?.state).toBe(
      'signed-up'
    );
    expect(found('Chris', tonight({ queue: queue.slice(0, 2), singers }))?.state).toBe('sung');
    expect(found('Chris', tonight({ queue: queue.slice(1, 2), singers }))?.state).toBe('here');
    expect(found('Chris', tonight({ singers }))?.state).toBe('sung');
  });

  it('takes a name that differs only in capitals or spacing for the same', () => {
    const t = tonight({ queue: [entry('Chris', 'Jolene', 'waiting')] });
    expect(found('  chris ', t)?.name).toBe('Chris');
  });

  it('finds the partner of a duet', () => {
    const t = tonight({
      queue: [entry('Dana', 'Shallow', 'waiting', { partners: ['Chris'] })],
    });
    expect(found('chris', t)).toEqual({ name: 'Chris', state: 'waiting', song: 'Shallow' });
  });

  it('never names the song of a roulette entry that has not been told', () => {
    const t = tonight({
      queue: [entry('Chris', 'Secret Song', 'waiting', { roulette: { shown: false } as never })],
    });
    const got = found('Chris', t) as Namesake;
    expect(got.song).toBe('Karaoke roulette');
    expect(namesakeNote(got)).not.toContain('Secret Song');
  });

  it('does not count somebody whose last song was two days ago', () => {
    const t = tonight({
      singers: [{ name: 'Chris', songs: 3, lastAt: NOW / 1000 - 2 * 24 * 3600 }],
    });
    expect(found('Chris', t)).toBeNull();
  });

  it('finds nobody for an empty or unknown name', () => {
    const t = tonight({ queue: [entry('Chris', 'Jolene', 'waiting')] });
    expect(found('', t)).toBeNull();
    expect(found('   ', t)).toBeNull();
    expect(found('Dana', t)).toBeNull();
  });
});

describe('namesakeNote', () => {
  const ask = ' Somebody else? Give them another name, like Chris B.';
  const note = (state: Namesake['state'], song: string | null) =>
    namesakeNote({ name: 'Chris', state, song });

  it('says each state in its own words', () => {
    expect(note('waiting', 'Jolene')).toBe(`Chris is already waiting to sing “Jolene”.${ask}`);
    expect(note('on-stage', 'Jolene')).toBe(`Chris is on stage now with “Jolene”.${ask}`);
    expect(note('signed-up', 'Jolene')).toBe(`Chris has already signed up for “Jolene”.${ask}`);
    expect(note('sung', 'Jolene')).toBe(`Chris has already sung “Jolene” tonight.${ask}`);
    expect(note('sung', null)).toBe(`Chris has already sung tonight.${ask}`);
    expect(note('here', null)).toBe(`Chris is already in tonight’s show.${ask}`);
  });
});
