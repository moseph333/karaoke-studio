/**
 * The key the song is in, under the key steppers: the key the studio read from the chords
 * (with a word when it is not sure), a list to set it by hand, the key the song plays in once
 * it is moved, and the button that detects the chords again.
 */

import React, { useId } from 'react';
import { RefreshCw } from 'lucide-react';
import { keyName, shownKey } from '../../utils/chords';
import { keyInWords, type SongKey } from '../../utils/songKey';
import { InlineConfirm } from '../ui/InlineConfirm';
import { Spinner } from '../ui/Spinner';
import { fieldFocus, focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';

export interface SongKeyControlProps {
  songKey?: SongKey | null;
  semitones: number;
  /** Sets the key by hand; null takes the choice back. Without it the key is only shown. */
  onChooseKey?: (key: string | null) => void;
  /** Detects the chords again from the recording. Without it the button is not shown. */
  onDetectChords?: () => void;
  detectingChords?: boolean;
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
  onDetectChords,
  detectingChords = false,
}) => {
  const selectId = useId();
  if (!songKey && !onChooseKey && !onDetectChords) return null;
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

      {(onChooseKey || onDetectChords) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {onChooseKey && (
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
          )}

          {onDetectChords && (
            <InlineConfirm
              message="Detect the chords again? They replace the chords this song has, changed by hand or not."
              confirmLabel="Detect again"
              keepLabel="Keep these chords"
              onConfirm={onDetectChords}
              renderTrigger={({ ref, onClick }) => (
                <button
                  ref={ref}
                  type="button"
                  onClick={onClick}
                  disabled={detectingChords}
                  data-testid="detect-chords-again"
                  className={cn(
                    'inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-theme-text-muted transition-colors hover:text-theme-text disabled:cursor-not-allowed disabled:opacity-50 mouse:min-h-[32px]',
                    focusRing
                  )}
                >
                  {detectingChords ? (
                    <Spinner className="h-3.5 w-3.5" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {detectingChords ? 'Detecting the chords…' : 'Detect the chords again'}
                </button>
              )}
            />
          )}
        </div>
      )}
    </div>
  );
};
