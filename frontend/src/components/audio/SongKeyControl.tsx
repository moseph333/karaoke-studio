/**
 * The key the song is in, under the key steppers: the key the studio read from the chords
 * (with a word when it is not sure) and the key the song plays in once it is moved.
 */

import React from 'react';
import { shownKey } from '../../utils/chords';
import { keyInWords, type SongKey } from '../../utils/songKey';

export interface SongKeyControlProps {
  songKey?: SongKey | null;
  semitones: number;
}

const SOURCE_WORDS: Record<SongKey['source'], string> = {
  chosen: 'set by hand',
  chords: 'read from the chords',
  vocals: 'a guess from the vocal melody',
};

export const SongKeyControl: React.FC<SongKeyControlProps> = ({ songKey, semitones }) => {
  if (!songKey) return null;
  const now = semitones ? shownKey(songKey.name, semitones) : null;
  const chosen = songKey.source === 'chosen';

  return (
    <p data-testid="song-key" className="text-sm text-theme-text-muted">
      The song is in{' '}
      <strong className="font-semibold text-theme-text">{keyInWords(songKey.name)}</strong>
      {!chosen && (
        <span data-testid="song-key-source">
          {' '}
          ({SOURCE_WORDS[songKey.source]}
          {!songKey.sure && ', not sure'})
        </span>
      )}
      {now && (
        <>
          . It now plays in{' '}
          <strong className="font-semibold text-theme-text">{keyInWords(now)}</strong>
        </>
      )}
      .
    </p>
  );
};
