/**
 * A setlist's words: how a karaoke video's title is named on it (without the parts that
 * are about the video), what a server's answer is read as, a night's songs as each singer's
 * own, the picture's file name, and the setlist a phone keeps for when the venue's code
 * opens nothing any more.
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  KEPT_SETLIST_SEC,
  NO_SETLIST,
  keepSetlist,
  keptSetlist,
  loadSetlistName,
  parseSetlist,
  saveSetlistName,
  setlistFileName,
  setlistInWords,
  singersOfNight,
  songLine,
  type Setlist,
} from '../../utils/setlist';

const FRIDAY = 1_764_360_000;

const video = (title: string, artist = 'Sing King') => ({
  title,
  artist,
  kind: 'youtube' as const,
});

describe('a karaoke video on a setlist', () => {
  // Titles as YouTube lists them, and the channels that upload them
  it.each([
    ['ABBA - Dancing Queen (Karaoke Version)', 'Sing King', 'ABBA - Dancing Queen'],
    ['Dancing Queen - ABBA | Karaoke Version | KaraFun', 'KaraFun Karaoke', 'Dancing Queen - ABBA'],
    ['Dolly Parton - Jolene (Karaoke Version)', 'Sing King', 'Dolly Parton - Jolene'],
    [
      'Mr. Brightside - The Killers (Karaoke Songs With Lyrics - Original Key)',
      'Sing2Piano',
      'Mr. Brightside - The Killers',
    ],
    [
      'Journey - Don’t Stop Believin’ (Karaoke Version)',
      'Sing King',
      'Journey - Don’t Stop Believin’',
    ],
    ['Bohemian Rhapsody Karaoke', 'Somebody', 'Bohemian Rhapsody'],
    ['Macarena Karaoke Version with Lyrics', 'Somebody', 'Macarena'],
    ['KARAOKE - Sweet Caroline - Neil Diamond', 'Somebody', 'Sweet Caroline - Neil Diamond'],
    ['Dancing Queen (Lower Key) [Karaoke]', 'Somebody', 'Dancing Queen'],
    ['Wagon Wheel • Darius Rucker • Karaoke Version', 'Somebody', 'Wagon Wheel - Darius Rucker'],
  ])('names “%s” without what is about the video', (title, channel, named) => {
    expect(songLine(video(title, channel))).toEqual({ title: named, artist: '' });
  });

  it('keeps brackets that are part of the song', () => {
    expect(
      songLine(video('Taylor Swift - Love Story (Taylor’s Version) (Karaoke Version)')).title
    ).toBe('Taylor Swift - Love Story (Taylor’s Version)');
    expect(
      songLine(video('The Rolling Stones - (I Can’t Get No) Satisfaction [Karaoke]')).title
    ).toBe('The Rolling Stones - (I Can’t Get No) Satisfaction');
    expect(
      songLine(
        video('Meat Loaf - I’d Do Anything for Love (But I Won’t Do That) (Karaoke Version)')
      ).title
    ).toBe('Meat Loaf - I’d Do Anything for Love (But I Won’t Do That)');
  });

  it('keeps a song’s own last word, though it could be about a video', () => {
    // "On" and "With" say something about a video only beside "karaoke"
    expect(songLine(video('Journey - Lights On (Karaoke Version)')).title).toBe(
      'Journey - Lights On'
    );
    expect(songLine(video('Turn the Lights On Karaoke')).title).toBe('Turn the Lights On');
  });

  it('never guesses which side of a dash is the artist', () => {
    // Channels write it both ways, so the line stays as it was written
    expect(songLine(video('ABBA - Dancing Queen (Karaoke Version)')).artist).toBe('');
    expect(songLine(video('Dancing Queen - ABBA (Karaoke Version)')).artist).toBe('');
  });

  it('names the artist where the title does', () => {
    expect(songLine(video('Dancing Queen (In the Style of ABBA) (Karaoke Version)'))).toEqual({
      title: 'Dancing Queen',
      artist: 'ABBA',
    });
    expect(
      songLine(video('Bohemian Rhapsody in the Style of Queen karaoke video with lyrics'))
    ).toEqual({ title: 'Bohemian Rhapsody', artist: 'Queen' });
    expect(
      songLine(video('Wagon Wheel (Originally Performed by Darius Rucker) [Karaoke Version]'))
    ).toEqual({ title: 'Wagon Wheel', artist: 'Darius Rucker' });
  });

  it('leaves a title that is nothing but those parts as it was written', () => {
    expect(songLine(video('Karaoke Version'))).toEqual({ title: 'Karaoke Version', artist: '' });
  });

  it('never names the channel as the artist', () => {
    expect(songLine(video('Jolene (Karaoke)', 'Sing King')).artist).toBe('');
  });
});

describe('a library song on a setlist', () => {
  it('is named by its title and its artist, as the library has them', () => {
    expect(
      songLine({ title: 'Neon Skyline', artist: 'The Midnight Static', kind: 'library' })
    ).toEqual({ title: 'Neon Skyline', artist: 'The Midnight Static' });
    // Nothing is taken off a library song's title: it is the song's own
    expect(songLine({ title: 'Karaoke Queen', artist: '', kind: 'library' }).title).toBe(
      'Karaoke Queen'
    );
  });
});

describe('a server’s answer', () => {
  it('is read as a setlist', () => {
    expect(
      parseSetlist({
        night: { title: 'Friday at Sluggos', started_at: FRIDAY, ended_at: FRIDAY + 600 },
        singer: 'Dana',
        by_name: 2,
        songs: [
          {
            title: 'ABBA - Dancing Queen (Karaoke Version)',
            artist: 'Sing King',
            kind: 'youtube',
            at: FRIDAY,
          },
          {
            title: 'Neon Skyline',
            artist: 'The Midnight Static',
            kind: 'library',
            at: FRIDAY + 600,
          },
          { artist: 'no title' },
        ],
      })
    ).toEqual({
      night: { title: 'Friday at Sluggos', startedAt: FRIDAY, endedAt: FRIDAY + 600 },
      singer: 'Dana',
      byName: 2,
      songs: [
        {
          title: 'ABBA - Dancing Queen (Karaoke Version)',
          artist: 'Sing King',
          kind: 'youtube',
          at: FRIDAY,
        },
        { title: 'Neon Skyline', artist: 'The Midnight Static', kind: 'library', at: FRIDAY + 600 },
      ],
    });
  });

  it.each([[null], [{}], [{ night: null, songs: [] }], ['nonsense'], [{ detail: 'Not found' }]])(
    'is no setlist when it is %j',
    (body) => {
      expect(parseSetlist(body)).toEqual(NO_SETLIST);
    }
  );
});

describe('the singers of a night', () => {
  it('each get their own songs in the order they sang them, whoever sang first first', () => {
    const song = (singer: string, title: string, at: number) => ({
      singer,
      title,
      artist: '',
      kind: 'youtube' as const,
      at,
    });
    const singers = singersOfNight([
      song('Robin', 'Wagon Wheel', 1),
      song('Dana', 'Jolene', 2),
      song('  robin ', 'Dancing Queen', 3),
    ]);

    expect(singers.map((one) => [one.name, one.songs.map((sung) => sung.title)])).toEqual([
      // One singer, whatever the capitals and spacing; named as last written
      ['  robin ', ['Wagon Wheel', 'Dancing Queen']],
      ['Dana', ['Jolene']],
    ]);
  });
});

describe('the picture’s file', () => {
  it('is named for the singer and the day', () => {
    const at = new Date(2026, 10, 27, 22, 15).getTime() / 1000;
    expect(setlistFileName('Dana', at)).toBe('setlist-dana-2026-11-27.png');
    expect(setlistFileName('Dana & Robin', at)).toBe('setlist-dana-robin-2026-11-27.png');
    // A name with no letter a file name takes is left out
    expect(setlistFileName('美咲', at)).toBe('setlist-2026-11-27.png');
  });
});

describe('the setlist in words', () => {
  it('says whose it is, where, and the songs in order', () => {
    const said = setlistInWords({
      night: { title: 'Friday at Sluggos', startedAt: FRIDAY, endedAt: 0 },
      singer: 'Dana',
      byName: 0,
      songs: [
        {
          title: 'ABBA - Dancing Queen (Karaoke Version)',
          artist: 'Sing King',
          kind: 'youtube',
          at: 0,
        },
        { title: 'Neon Skyline', artist: 'The Midnight Static', kind: 'library', at: 0 },
      ],
    });

    expect(said).toBe(
      'Setlist of Dana, Friday at Sluggos: ABBA - Dancing Queen; Neon Skyline by The Midnight Static'
    );
  });
});

describe('the setlist a phone keeps', () => {
  const CODE = 'K7Q2M9XD';
  const kept: Setlist = {
    night: { title: 'Friday at Sluggos', startedAt: FRIDAY, endedAt: FRIDAY + 3600 },
    singer: 'Dana',
    byName: 0,
    songs: [{ title: 'Jolene', artist: 'Sing King', kind: 'youtube', at: FRIDAY }],
  };
  const lastSong = (FRIDAY + 3600) * 1000;

  afterEach(() => localStorage.clear());

  it('is there the morning after, under the venue’s code', () => {
    keepSetlist(CODE, kept);

    expect(keptSetlist(CODE, lastSong + 10 * 3600 * 1000)).toEqual(kept);
    expect(keptSetlist('ANOTHER1', lastSong)).toEqual(NO_SETLIST);
  });

  it('is gone before the venue’s next night', () => {
    keepSetlist(CODE, kept);

    expect(keptSetlist(CODE, lastSong + KEPT_SETLIST_SEC * 1000)).toEqual(NO_SETLIST);
  });

  it('is forgotten when the venue says there is none', () => {
    keepSetlist(CODE, kept);
    keepSetlist(CODE, NO_SETLIST);

    expect(keptSetlist(CODE, lastSong)).toEqual(NO_SETLIST);
  });

  it('is nothing when what was stored cannot be read', () => {
    localStorage.setItem('karaoke_join_setlist', '{not json');

    expect(keptSetlist(CODE, lastSong)).toEqual(NO_SETLIST);
  });

  it('remembers the name a paper slip was called by', () => {
    saveSetlistName('Robin');
    expect(loadSetlistName()).toBe('Robin');
    saveSetlistName('');
    expect(loadSetlistName()).toBe('');
  });
});
