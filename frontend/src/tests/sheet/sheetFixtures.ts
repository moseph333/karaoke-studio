/** A sheet as the server sends it, for the sheet page's tests. */
import type { Sheet, SheetChord, SheetWord } from '../../utils/sheet';

export const chord = (name: string, ...indexes: number[]): SheetChord => ({
  name,
  indexes,
  carried: false,
});

export const word = (text: string, start: number, ...chords: SheetChord[]): SheetWord => ({
  text,
  space: true,
  start,
  chords,
});

export function sheetOf(more: Partial<Sheet> = {}): Sheet {
  return {
    id: 'song-1',
    title: 'City Lights',
    artist: 'The Night Owls',
    mode: 'plain',
    semitones: 0,
    song_semitones: 0,
    capo: 0,
    key: { name: 'C Major', own: 'C Major', source: 'chords', sure: true, shapes: null },
    about: 'Key: C major.',
    has_chords: true,
    capo_suggestion: null,
    sections: [
      { kind: 'intro', start: 0, seconds: 6, chords: [chord('C', 0)], lines: [] },
      {
        kind: 'lines',
        start: null,
        seconds: null,
        chords: [],
        lines: [
          {
            text: 'City lights are humming',
            start: 6,
            part: 'Maya',
            romaji: null,
            added: null,
            words: [
              word('City', 6, chord('C', 0)),
              word('lights', 7),
              word('are', 8, chord('Fmaj7', 1)),
              { ...word('humming', 9), space: false },
            ],
          },
          {
            text: 'down the avenue',
            start: 11,
            part: null,
            romaji: 'daun za abenyu',
            added: null,
            words: [
              word('down', 11, chord('G', 2)),
              word('the', 12),
              { ...word('avenue', 13, chord('Fmaj7', 3)), space: false },
            ],
          },
        ],
      },
      {
        kind: 'break',
        start: 15,
        seconds: 12,
        chords: [chord('Fmaj7', 3), chord('G', 4)],
        lines: [],
      },
    ],
    ...more,
  };
}
