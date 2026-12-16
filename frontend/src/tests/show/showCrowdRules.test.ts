/**
 * The rules behind the room's part in a show: what a phone sends of the cheers tapped and
 * how the stage window draws a batch (`utils/showCheers`); how a microphone's reading
 * becomes a meter's level and a round of applause a score (`utils/showApplause`); what the
 * crowd made of each song and the honours that come of it (`utils/showCrowd`); and when a
 * guest's phone says it is their turn (`utils/showJoin`).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import rules from '@shared/show_cheers.json';
import {
  CHEERS_PER_SEND,
  CHEER_KINDS,
  CHEER_NAMES,
  CHEER_PIECES_PER_BATCH,
  CHEER_STRIP,
  SHOW_CHEERS_STORAGE_KEY,
  addCheers,
  asCheers,
  cheerCount,
  cheerPiece,
  loadShowCheers,
  piecesOf,
  saveShowCheers,
  takeCheers,
} from '../../utils/showCheers';
import {
  DEFAULT_APPLAUSE,
  ENCORE_SCORE,
  LEVEL_CEIL_DB,
  LEVEL_FLOOR_DB,
  METER_BLOCKS,
  METER_FALL,
  SAMPLE_MS,
  SENSITIVITY_MAX,
  SENSITIVITY_MIN,
  SHOW_APPLAUSE_STORAGE_KEY,
  SUSTAIN_MS,
  applauseScore,
  cleanSensitivity,
  levelOf,
  litBlocks,
  loadShowApplause,
  rmsOf,
  saveShowApplause,
  shownLevel,
  verdictOf,
} from '../../utils/showApplause';
import {
  CROWD_SONGS_MAX,
  HONOUR_CHEERS,
  SHOW_CROWD_STORAGE_KEY,
  cheersFor,
  crowdHonours,
  crowdSongOf,
  loadShowCrowd,
  loudestApplause,
  saveShowCrowd,
  withApplause,
  withCheers,
  type CrowdSong,
} from '../../utils/showCrowd';
import { yourTurn, type ShowLine } from '../../utils/showJoin';
import type { ShowEntry } from '../../utils/showQueue';

beforeEach(() => localStorage.clear());

describe('cheers, as a phone sends them', () => {
  it('are of the kinds the server takes, each with a name for its button', () => {
    expect(CHEER_KINDS).toEqual(rules.kinds);
    expect(CHEERS_PER_SEND).toBe(rules.per_send);
    expect(Object.keys(CHEER_NAMES).sort()).toEqual([...CHEER_KINDS].sort());
  });

  it('are read off the wire as whole counts of those kinds', () => {
    expect(asCheers({ heart: 3, star: 1.9, fire: 0, note: -2, rocket: 9 })).toEqual({
      heart: 3,
      star: 1,
    });
    expect(asCheers(null)).toEqual({});
    expect(asCheers('heart')).toEqual({});
    expect(asCheers({ heart: 'many' })).toEqual({});
  });

  it('add up', () => {
    expect(cheerCount({ heart: 2, note: 5 })).toBe(7);
    expect(addCheers({ heart: 2 }, { heart: 1, fire: 4 })).toEqual({ heart: 3, fire: 4 });
  });

  it('go in sends of a dozen at most, no kind left behind', () => {
    const { send, left } = takeCheers({ heart: 20, star: 2 });

    expect(cheerCount(send)).toBe(CHEERS_PER_SEND);
    // Both kinds are in the first send, though there were hearts enough to fill it
    expect(send.star).toBe(2);
    expect(send.heart).toBe(CHEERS_PER_SEND - 2);
    expect(left).toEqual({ heart: 20 - (CHEERS_PER_SEND - 2) });
  });

  it('are all sent when there are few', () => {
    expect(takeCheers({ fire: 3 })).toEqual({ send: { fire: 3 }, left: {} });
    expect(takeCheers({})).toEqual({ send: {}, left: {} });
  });

  it('are shown or not as the host chose, on until turned off', () => {
    expect(loadShowCheers()).toBe(true);

    saveShowCheers(false);

    expect(localStorage.getItem(SHOW_CHEERS_STORAGE_KEY)).toBe('off');
    expect(loadShowCheers()).toBe(false);
  });
});

describe('cheers, as the stage window draws them', () => {
  it('are one piece each while there are few', () => {
    expect(piecesOf({ heart: 2, note: 1 }).sort()).toEqual(['heart', 'heart', 'note']);
    expect(piecesOf({})).toEqual([]);
  });

  it('are a handful of pieces for a room that taps a hundred times', () => {
    const pieces = piecesOf({ heart: 90, star: 9, fire: 1 });

    expect(pieces.length).toBeLessThanOrEqual(CHEER_PIECES_PER_BATCH);
    expect(pieces.length).toBeGreaterThan(CHEER_PIECES_PER_BATCH / 2);
    // Mostly hearts, and the one fire is still there
    expect(pieces.filter((kind) => kind === 'heart').length).toBeGreaterThan(pieces.length / 2);
    expect(pieces).toContain('fire');
  });

  it('are no more than the screen has room for', () => {
    expect(piecesOf({ heart: 50 }, 3)).toEqual(['heart', 'heart', 'heart']);
    expect(piecesOf({ heart: 50 }, 0)).toEqual([]);
  });

  it('keep to the edges of the screen, a piece in the same place every time', () => {
    for (let serial = 0; serial < 60; serial += 1) {
      const place = cheerPiece(serial);
      expect(place.inset).toBeGreaterThanOrEqual(0);
      // The piece's own width is in hundredths of the height: narrower still on a wide screen
      expect(place.inset + place.size).toBeLessThanOrEqual(CHEER_STRIP + place.size);
      expect(place.inset).toBeLessThan(CHEER_STRIP);
      expect(place.seconds).toBeGreaterThan(2);
      expect(place).toEqual(cheerPiece(serial));
    }
    expect(new Set([0, 1, 2, 3].map((serial) => cheerPiece(serial).side))).toEqual(
      new Set(['left', 'right'])
    );
  });
});

describe('the applause meter', () => {
  const rmsAt = (decibels: number) => 10 ** (decibels / 20);

  it('reads how loud a stretch of sound is', () => {
    expect(rmsOf([])).toBe(0);
    expect(rmsOf([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5);
    expect(rmsOf(new Float32Array(64))).toBe(0);
  });

  it('puts a murmur at nothing and a microphone that can take no more at full', () => {
    expect(levelOf(0)).toBe(0);
    expect(levelOf(rmsAt(LEVEL_FLOOR_DB - 10))).toBe(0);
    expect(levelOf(rmsAt(LEVEL_FLOOR_DB))).toBeCloseTo(0);
    expect(levelOf(rmsAt(LEVEL_CEIL_DB))).toBeCloseTo(1);
    expect(levelOf(1)).toBe(1);
    expect(levelOf(rmsAt((LEVEL_FLOOR_DB + LEVEL_CEIL_DB) / 2))).toBeCloseTo(0.5);
    expect(levelOf(Number.NaN)).toBe(0);
  });

  it('hears more with the sensitivity up and less with it down', () => {
    const quiet = rmsAt(-40);

    expect(levelOf(quiet, 12)).toBeGreaterThan(levelOf(quiet));
    expect(levelOf(quiet, -12)).toBeLessThan(levelOf(quiet));
    expect(levelOf(quiet, 12)).toBeCloseTo(levelOf(rmsAt(-28)));
  });

  it('rises at once and falls slowly', () => {
    expect(shownLevel(0.2, 0.9)).toBe(0.9);
    expect(shownLevel(0.9, 0.1)).toBeCloseTo(0.9 - METER_FALL);
    expect(shownLevel(0.01, 0)).toBe(0);
  });

  it('scores the loudest the room held, not one clap', () => {
    const held = Math.round(SUSTAIN_MS / SAMPLE_MS);
    const quiet = Array.from({ length: 60 }, () => 0.2);
    const oneClap = [...quiet.slice(0, 30), 1, ...quiet.slice(31)];
    const cheer = [...quiet.slice(0, 20), ...Array.from({ length: held }, () => 0.8), ...quiet];

    expect(applauseScore(quiet)).toBe(20);
    expect(applauseScore(oneClap)).toBeLessThan(30);
    expect(applauseScore(cheer)).toBe(80);
    expect(applauseScore([])).toBe(0);
    // Fewer readings than a held moment are averaged as they are
    expect(applauseScore([0.5, 0.7])).toBe(60);
    expect(applauseScore(Array.from({ length: 40 }, () => 1))).toBe(100);
  });

  it('has a few words for every score, and calls an encore off the scale', () => {
    expect(verdictOf(0)).toBe('A polite clap');
    expect(verdictOf(25)).toBe('Warm applause');
    expect(verdictOf(50)).toBe('A big cheer');
    expect(verdictOf(70)).toBe('The room went wild');
    expect(verdictOf(ENCORE_SCORE)).toBe('Encore!');
    expect(verdictOf(100)).toBe('Encore!');
  });

  it('lights as many blocks as the room is loud', () => {
    expect(litBlocks(0)).toBe(0);
    expect(litBlocks(0.5)).toBe(METER_BLOCKS / 2);
    expect(litBlocks(1)).toBe(METER_BLOCKS);
    expect(litBlocks(7)).toBe(METER_BLOCKS);
    expect(litBlocks(Number.NaN)).toBe(0);
  });

  it('is off until the host turns it on, and keeps its sensitivity in steps', () => {
    expect(loadShowApplause()).toEqual(DEFAULT_APPLAUSE);
    expect(DEFAULT_APPLAUSE.on).toBe(false);

    saveShowApplause({ on: true, sensitivity: 6 });
    expect(loadShowApplause()).toEqual({ on: true, sensitivity: 6 });

    localStorage.setItem(SHOW_APPLAUSE_STORAGE_KEY, '{"on":"yes","sensitivity":400}');
    expect(loadShowApplause()).toEqual({ on: false, sensitivity: SENSITIVITY_MAX });
    localStorage.setItem(SHOW_APPLAUSE_STORAGE_KEY, 'not json');
    expect(loadShowApplause()).toEqual(DEFAULT_APPLAUSE);

    expect(cleanSensitivity(7)).toBe(6);
    expect(cleanSensitivity(-100)).toBe(SENSITIVITY_MIN);
    expect(cleanSensitivity('loud')).toBe(0);
  });
});

describe('what the room made of each song', () => {
  const song = (id: string, singer: string, title = 'Dancing Queen') => ({
    id,
    singer,
    song: title,
  });
  const crowd = (...songs: Array<[string, string, number, number | null]>): CrowdSong[] =>
    songs.map(([id, singer, cheers, applause]) => ({
      id,
      singer,
      song: 'Song',
      cheers,
      applause,
    }));

  it('names a queue entry as the credits do', () => {
    const entry = (source: ShowEntry['source']): ShowEntry => ({
      id: 'e1',
      singer: 'Ana',
      status: 'playing',
      source,
    });

    expect(
      crowdSongOf(
        entry({ kind: 'library', projectId: 'p', title: 'Neon Skyline', artist: 'The Static' })
      )
    ).toEqual({ id: 'e1', singer: 'Ana', song: 'Neon Skyline · The Static' });
    expect(
      crowdSongOf(entry({ kind: 'youtube', videoId: 'v', title: 'Halo (Karaoke)', artist: 'Ch' }))
    ).toEqual({ id: 'e1', singer: 'Ana', song: 'Halo (Karaoke)' });
  });

  it('counts cheers for the song that is on', () => {
    let all = withCheers([], song('a', 'Ana'), 3);
    all = withCheers(all, song('a', 'Ana'), 2);
    all = withCheers(all, song('b', 'Bo'), 1);

    expect(cheersFor(all, 'a')).toBe(5);
    expect(cheersFor(all, 'b')).toBe(1);
    expect(cheersFor(all, 'nobody')).toBe(0);
    expect(cheersFor(all, null)).toBe(0);
    expect(withCheers(all, song('a', 'Ana'), 0)).toBe(all);
  });

  it('keeps a song’s applause, the loudest when it was measured twice', () => {
    let all = withApplause([], song('a', 'Ana'), 61.4);
    expect(all[0].applause).toBe(61);

    all = withApplause(all, song('a', 'Ana'), 40);
    expect(all[0].applause).toBe(61);
    all = withApplause(all, song('a', 'Ana'), 140);
    expect(all[0].applause).toBe(100);
  });

  it('knows the score to beat, leaving out the song being measured', () => {
    const all = crowd(['a', 'Ana', 0, 70], ['b', 'Bo', 0, 85], ['c', 'Cy', 4, null]);

    expect(loudestApplause(all)).toBe(85);
    expect(loudestApplause(all, 'b')).toBe(70);
    expect(loudestApplause(crowd(['c', 'Cy', 4, null]))).toBeNull();
  });

  it('honours the most cheered and the loudest, each only where one stands alone', () => {
    expect(
      crowdHonours(crowd(['a', 'Ana', 12, 70], ['b', 'Bo', 30, 85], ['c', 'Cy', 2, null]))
    ).toEqual([
      { label: 'Most cheered: 30 cheers', name: 'Bo' },
      { label: 'Loudest applause: 85', name: 'Bo' },
    ]);
    // Two share the top: nobody is named
    expect(crowdHonours(crowd(['a', 'Ana', 9, 80], ['b', 'Bo', 9, 80]))).toEqual([]);
    // A few stray taps are no honour, and one measured song has nobody to be louder than
    expect(crowdHonours(crowd(['a', 'Ana', HONOUR_CHEERS - 1, 90]))).toEqual([]);
    expect(crowdHonours([])).toEqual([]);
  });

  it('is kept in this browser, and only what is a song', () => {
    const all = crowd(['a', 'Ana', 12, 70], ['b', 'Bo', 3, null]);

    saveShowCrowd(all);
    expect(loadShowCrowd()).toEqual(all);

    localStorage.setItem(
      SHOW_CROWD_STORAGE_KEY,
      JSON.stringify([all[0], { id: 'x' }, null, { ...all[1], applause: 'loud' }])
    );
    expect(loadShowCrowd()).toEqual([all[0]]);

    saveShowCrowd([]);
    expect(localStorage.getItem(SHOW_CROWD_STORAGE_KEY)).toBeNull();
  });

  it('gives way to newer songs on a very long night', () => {
    let all: CrowdSong[] = [];
    for (let n = 0; n < CROWD_SONGS_MAX + 5; n += 1) {
      all = withCheers(all, song(`e${n}`, `Singer ${n}`), 1);
    }

    expect(all).toHaveLength(CROWD_SONGS_MAX);
    expect(all[0].id).toBe('e5');
  });
});

describe('a guest’s turn', () => {
  const line = (change: Partial<ShowLine>): ShowLine => ({
    title: 'Friday',
    theme: '',
    open: true,
    held: true,
    hostOn: true,
    now: null,
    waiting: [],
    pending: [],
    limit: 3,
    firstTimers: false,
    lastCall: null,
    sung: 0,
    cheers: false,
    ...change,
  });
  const mine = { singer: 'Dana', title: 'Jolene', yours: true, id: 'g1' };
  const theirs = { singer: 'Bo', title: 'Halo', yours: false };

  it('is next while somebody else sings', () => {
    expect(
      yourTurn(line({ now: { singer: 'Ana', title: 'Africa' }, waiting: [mine, theirs] }))
    ).toEqual({ kind: 'next', song: 'Jolene', after: 'Ana', key: 'g1' });
  });

  it('is up when nobody is on and the stage calls them, in a night that is under way', () => {
    expect(yourTurn(line({ waiting: [mine, theirs], moving: true }))).toEqual({
      kind: 'up',
      song: 'Jolene',
      key: 'g1',
    });
  });

  it('is first, not up, while nobody has sung yet', () => {
    // The doors opened half an hour before the first song: not yet "head for the stage"
    expect(yourTurn(line({ waiting: [mine, theirs] }))).toEqual({
      kind: 'first',
      song: 'Jolene',
      key: 'g1',
    });
  });

  it('is not yet while somebody is ahead, nor for a song being taken back', () => {
    expect(yourTurn(line({ waiting: [theirs, mine] }))).toBeNull();
    expect(yourTurn(line({ waiting: [{ ...mine, leaving: true }] }))).toBeNull();
    expect(yourTurn(line({ waiting: [] }))).toBeNull();
    expect(yourTurn(null)).toBeNull();
  });
});
