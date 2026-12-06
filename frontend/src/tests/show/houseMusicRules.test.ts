/**
 * The rules of a show's house music (`utils/houseMusic`): when the room hears it, how it
 * comes and goes, which song is next, and what the host's choices are kept as.
 */

import { describe, expect, it } from 'vitest';
import {
  HOUSE_DEFAULT_VOLUME,
  HOUSE_MUSIC_STORAGE_KEY,
  fadeLevel,
  heardAfter,
  houseLength,
  houseWanted,
  loadHouseChoice,
  nextHouseTrack,
  parseHouseMusic,
  saveHouseChoice,
  sungSoon,
  type HouseTrack,
} from '../../utils/houseMusic';

const track = (
  id: string,
  title = id,
  artist = '',
  extra: Partial<HouseTrack> = {}
): HouseTrack => ({
  id,
  title,
  artist,
  duration: 200,
  status: 'ready',
  progress: 100,
  error: null,
  url: `/api/show/music/audio/${id}`,
  ...extra,
});

describe('when the room hears the house music', () => {
  it('plays while nobody is on stage', () => {
    expect(houseWanted({ on: true, onStage: false, waitingForSong: false })).toBe(true);
  });

  it('is silent while somebody has the stage', () => {
    expect(houseWanted({ on: true, onStage: true, waitingForSong: false })).toBe(false);
  });

  it('stays while the singer on stage waits for their video to be copied', () => {
    expect(houseWanted({ on: true, onStage: true, waitingForSong: true })).toBe(true);
  });

  it('never plays once the host switched it off', () => {
    expect(houseWanted({ on: false, onStage: false, waitingForSong: false })).toBe(false);
    expect(houseWanted({ on: false, onStage: true, waitingForSong: true })).toBe(false);
  });
});

describe('how it comes and goes', () => {
  const up = { from: 0, to: 1, startedAt: 1000, ms: 2000 };

  it('moves in a straight line from one level to the other', () => {
    expect(fadeLevel(up, 1000)).toBe(0);
    expect(fadeLevel(up, 1500)).toBeCloseTo(0.25);
    expect(fadeLevel(up, 2000)).toBeCloseTo(0.5);
  });

  it('is at its end when the time is up, however late it is asked', () => {
    expect(fadeLevel(up, 3000)).toBe(1);
    expect(fadeLevel(up, 60_000)).toBe(1);
  });

  it('goes down from wherever it was', () => {
    const down = { from: 0.6, to: 0, startedAt: 0, ms: 1000 };

    expect(fadeLevel(down, 500)).toBeCloseTo(0.3);
    expect(fadeLevel(down, 1000)).toBe(0);
  });

  it('has no time to take when it lasts no time', () => {
    expect(fadeLevel({ from: 0, to: 1, startedAt: 0, ms: 0 }, 0)).toBe(1);
  });
});

describe('a song somebody is about to sing', () => {
  const dreams = { title: 'Dreams', artist: 'Fleetwood Mac' };
  const wagonWheel = { title: 'Wagon Wheel', artist: 'Darius Rucker' };

  it('is known by its karaoke video’s title', () => {
    const queued = [{ title: 'Fleetwood Mac - Dreams (Karaoke Version)', artist: 'Sing King' }];

    expect(sungSoon(dreams, queued)).toBe(true);
  });

  it('is known as a song of the library', () => {
    expect(sungSoon(dreams, [{ title: 'Dreams', artist: 'Fleetwood Mac' }])).toBe(true);
    expect(sungSoon(dreams, [{ title: 'Dreams', artist: '' }])).toBe(true);
  });

  it('is not another song whose title has the word in it', () => {
    const queued = [{ title: 'Eurythmics - Sweet Dreams (Karaoke Version)', artist: 'KaraFun' }];

    expect(sungSoon(dreams, queued)).toBe(false);
  });

  it('is not another artist’s song of the same one-word name', () => {
    const queued = [{ title: 'The Cranberries - Dreams (Karaoke)', artist: 'Sing King' }];

    expect(sungSoon(dreams, queued)).toBe(false);
  });

  it('is the same song whoever recorded it, when its title is two words or more', () => {
    const queued = [{ title: 'Old Crow Medicine Show - Wagon Wheel (Karaoke)', artist: 'Zoom' }];

    expect(sungSoon(wagonWheel, queued)).toBe(true);
  });

  it('reads past capitals, accents and apostrophes', () => {
    const halo = { title: 'Déjà Vu', artist: 'Beyoncé' };
    const dontStop = { title: "Don't Stop Believin'", artist: 'Journey' };

    expect(sungSoon(halo, [{ title: 'BEYONCE - DEJA VU (KARAOKE)', artist: '' }])).toBe(true);
    expect(sungSoon(dontStop, [{ title: 'Journey - Dont Stop Believin’', artist: '' }])).toBe(true);
  });

  it('is nobody’s when nobody is waiting', () => {
    expect(sungSoon(dreams, [])).toBe(false);
  });
});

describe('what plays next', () => {
  const a = track('a');
  const b = track('b');
  const c = track('c');
  const first = () => 0;

  it('is nothing when no song is ready', () => {
    const fetching = track('a', 'a', '', { status: 'fetching', url: null });

    expect(nextHouseTrack({ tracks: [], closing: null, heard: [] })).toBeNull();
    expect(nextHouseTrack({ tracks: [fetching], closing: null, heard: [] })).toBeNull();
  });

  it('is a song the room has not heard this time round', () => {
    const next = nextHouseTrack({ tracks: [a, b, c], closing: null, heard: ['a', 'b'] });

    expect(next?.id).toBe('c');
  });

  it('is any song but the last one, once they have all been heard', () => {
    const picks = [0, 0.5, 0.99].map(
      (roll) =>
        nextHouseTrack({
          tracks: [a, b, c],
          closing: null,
          heard: ['a', 'b', 'c'],
          random: () => roll,
        })?.id
    );

    expect(picks).toEqual(['a', 'b', 'b']);
  });

  it('is picked by chance among the ones not heard', () => {
    const pick = (roll: number) =>
      nextHouseTrack({ tracks: [a, b, c], closing: null, heard: [], random: () => roll })?.id;

    expect([pick(0), pick(0.4), pick(0.99)]).toEqual(['a', 'b', 'c']);
  });

  it('is never the closing song, which waits for the credits', () => {
    const next = nextHouseTrack({ tracks: [a, b], closing: 'a', heard: ['b'], random: first });

    expect(next?.id).toBe('b');
  });

  it('is the closing song when the list has nothing else', () => {
    expect(nextHouseTrack({ tracks: [a], closing: 'a', heard: [] })?.id).toBe('a');
  });

  it('is not a song somebody is about to sing', () => {
    const dreams = track('dreams', 'Dreams', 'Fleetwood Mac');
    const jolene = track('jolene', 'Jolene', 'Dolly Parton');
    const songs = [{ title: 'Fleetwood Mac - Dreams (Karaoke)', artist: 'Sing King' }];

    const next = nextHouseTrack({
      tracks: [dreams, jolene],
      closing: null,
      heard: ['jolene'],
      songs,
      random: first,
    });

    expect(next?.id).toBe('jolene');
  });

  it('is that song after all when it is all the list has', () => {
    const dreams = track('dreams', 'Dreams', 'Fleetwood Mac');
    const songs = [{ title: 'Dreams', artist: 'Fleetwood Mac' }];

    expect(nextHouseTrack({ tracks: [dreams], closing: null, heard: [], songs })?.id).toBe(
      'dreams'
    );
  });

  it('plays a list of one song again', () => {
    expect(nextHouseTrack({ tracks: [a], closing: null, heard: ['a'] })?.id).toBe('a');
  });
});

describe('what the room has heard', () => {
  const tracks = [track('a'), track('b'), track('c')];

  it('grows by the song that played', () => {
    expect(heardAfter(['a'], 'b', tracks)).toEqual(['a', 'b']);
  });

  it('starts again from the last song once the list has gone round', () => {
    expect(heardAfter(['a', 'b'], 'c', tracks)).toEqual(['c']);
  });

  it('does not wait for a song that cannot play', () => {
    const withFailed = [...tracks, track('d', 'd', '', { status: 'failed', url: null })];

    expect(heardAfter(['a', 'b'], 'c', withFailed)).toEqual(['c']);
  });
});

describe('the list as the server gives it', () => {
  it('is read with each song’s standing', () => {
    const music = parseHouseMusic({
      tracks: [
        {
          id: 'a',
          title: 'Dreams',
          artist: 'Fleetwood Mac',
          duration: 257,
          status: 'ready',
          url: '/x',
        },
        { id: 'b', title: 'Jolene', status: 'fetching', progress: 40 },
        { id: 'c', title: 'Gone', status: 'failed', error: 'No recording was found.' },
      ],
      closing: 'a',
      limit: 200,
      downloads: true,
    });

    expect(music?.tracks.map((t) => [t.title, t.status, t.url, t.progress, t.error])).toEqual([
      ['Dreams', 'ready', '/x', 0, null],
      ['Jolene', 'fetching', null, 40, null],
      ['Gone', 'failed', null, 0, 'No recording was found.'],
    ]);
    expect(music?.closing).toBe('a');
  });

  it('drops what is not a song, and a closing song that is not on the list', () => {
    const music = parseHouseMusic({
      tracks: [
        { id: 'a', title: 'Dreams', status: 'ready', url: '/x' },
        { id: '', title: 'x' },
        null,
      ],
      closing: 'zzz',
    });

    expect(music?.tracks.map((t) => t.id)).toEqual(['a']);
    expect(music?.closing).toBeNull();
  });

  it('does not call a song ready that has nowhere to play from', () => {
    const music = parseHouseMusic({ tracks: [{ id: 'a', title: 'Dreams', status: 'ready' }] });

    expect(music?.tracks[0].status).toBe('missing');
  });

  it('is nothing when the answer is not a list', () => {
    expect(parseHouseMusic(null)).toBeNull();
    expect(parseHouseMusic({ detail: 'Not found' })).toBeNull();
  });
});

describe('what the host chose', () => {
  it('is on at the default volume until the host says otherwise', () => {
    expect(loadHouseChoice()).toEqual({ on: true, volume: HOUSE_DEFAULT_VOLUME });
  });

  it('is kept in this browser', () => {
    saveHouseChoice({ on: false, volume: 0.3 });

    expect(loadHouseChoice()).toEqual({ on: false, volume: 0.3 });
  });

  it('survives something else being kept under its name', () => {
    window.localStorage.setItem(HOUSE_MUSIC_STORAGE_KEY, '{"on":"yes","volume":7}');
    expect(loadHouseChoice()).toEqual({ on: true, volume: 1 });

    window.localStorage.setItem(HOUSE_MUSIC_STORAGE_KEY, 'not json');
    expect(loadHouseChoice()).toEqual({ on: true, volume: HOUSE_DEFAULT_VOLUME });
  });
});

describe('a song’s length in words', () => {
  it('is minutes and seconds', () => {
    expect(houseLength(257)).toBe('4:17');
    expect(houseLength(60)).toBe('1:00');
    expect(houseLength(9.6)).toBe('0:10');
  });

  it('is nothing for a length nobody knows', () => {
    expect(houseLength(null)).toBe('');
  });
});
