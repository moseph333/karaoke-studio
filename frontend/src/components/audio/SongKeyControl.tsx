/**
 * The key the song is in, under the key steppers: the key the studio read from the chords
 * (with a word when it is not sure), a list to set it by hand, and the key the song plays in
 * once it is moved.
 */

import React, { useId } from 'react';
import { keyName, shownKey } from '../../utils/chords';
import { keyInWords, type SongKey } from '../../utils/songKey';
import { fieldFocus } from '../ui/variants';
import { cn } from '../../utils/cn';

export interface SongKeyControlProps {
  songKey?: SongKey | null;
  semitones: number;
  /** Sets the key by hand; null takes the choice back. Without it the key is only shown. */
  onChooseKey?: (key: string | null) => void;
}

/** Every key, a major and its minor for each note, as a player writes them. */
const KEYS: readonly string[] = Array.from({ length: 12 }, (_, pc) => [
  keyName(pc, false),
  keyName(pc, true),
]).flat();

const SOURCE_WORDS: Record<SongKey['source'], string> = {
  chosen: 'set by hand',
  chords: 'read from the chords',
  vocals: 'a guess from the vocal melody',
};

export const SongKeyControl: React.FC<SongKeyControlProps> = ({
  songKey,
  semitones,
  onChooseKey,
}) => {
  const selectId = useId();
  if (!songKey && !onChooseKey) return null;
  const now = songKey && semitones ? shownKey(songKey.name, semitones) : null;
  const chosen = songKey?.source === 'chosen';

  return (
    <div className="flex flex-col gap-2">
      <p data-testid="song-key" className="text-sm text-theme-text-muted">
        {songKey ? (
          <>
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
          </>
        ) : (
          'The key of this song is not known.'
        )}
      </p>

      {onChooseKey && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="flex min-w-0 items-center gap-2">
            <label htmlFor={selectId} className="text-sm text-theme-text-muted">
              The song's key
            </label>
            <select
              id={selectId}
              data-testid="song-key-select"
              value={chosen && songKey ? songKey.name : ''}
              onChange={(e) => onChooseKey(e.target.value || null)}
              className={cn(
                'min-h-[44px] border border-theme-border bg-theme-bg px-2 text-base text-theme-text mouse:min-h-[32px] mouse:text-sm',
                fieldFocus
              )}
            >
              <option value="">As the studio reads it</option>
              {KEYS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </span>
        </div>
      )}
    </div>
  );
};
