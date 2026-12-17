/** The sheet's address: which song it asks for, and the way back. */
import { describe, expect, it } from 'vitest';
import { sheetSongId, sheetUrl, songUrl } from '../../utils/sheetLink';
import { fretName, sheetPath, sheetTextPath } from '../../utils/sheet';

describe('the sheet address', () => {
  it('reads the song an address asks for', () => {
    expect(sheetSongId('?sheet=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(sheetSongId('?sheet=soundcloud-123_abc')).toBe('soundcloud-123_abc');
    expect(sheetSongId('?sheet=demo-song&x=1')).toBe('demo-song');
    expect(sheetSongId('?sheet=album.id-t03')).toBe('album.id-t03');
  });

  it('takes nothing that is not a song id', () => {
    for (const search of [
      '',
      '?project=abc',
      '?sheet=',
      '?sheet=a/b',
      '?sheet=a b',
      '?sheet=<x>',
    ]) {
      expect(sheetSongId(search)).toBeNull();
    }
    expect(sheetSongId(`?sheet=${'a'.repeat(129)}`)).toBeNull();
  });

  it('makes the sheet address and the way back on this site', () => {
    const place = { pathname: '/' };
    expect(sheetUrl('dQw4w9WgXcQ', place)).toBe('/?sheet=dQw4w9WgXcQ');
    expect(songUrl('dQw4w9WgXcQ', place)).toBe('/?project=dQw4w9WgXcQ');
  });
});

describe('what the page asks the server', () => {
  it('sends only the options that differ from the song own', () => {
    expect(sheetPath('s', { semitones: null, capo: 0, mode: 'plain' })).toBe(
      '/api/project/s/sheet'
    );
    expect(sheetPath('s', { semitones: 0, capo: 0, mode: 'plain' })).toBe(
      '/api/project/s/sheet?semitones=0'
    );
    expect(sheetPath('s', { semitones: -2, capo: 3, mode: 'full' })).toBe(
      '/api/project/s/sheet?semitones=-2&capo=3&chords=full'
    );
    expect(sheetTextPath('s', { semitones: null, capo: 0, mode: 'none' })).toBe(
      '/api/project/s/export/chord-sheet?chords=none'
    );
  });

  it('names the frets', () => {
    expect([0, 1, 2, 3, 4, 7].map(fretName)).toEqual([
      'No capo',
      '1st fret',
      '2nd fret',
      '3rd fret',
      '4th fret',
      '7th fret',
    ]);
  });
});
