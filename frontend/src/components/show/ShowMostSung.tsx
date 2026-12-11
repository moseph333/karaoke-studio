/**
 * A show's "Most sung": the songs this room sings again and again, counted over every night
 * the server wrote down (`services/show_history.py`).
 *
 * A song is on the list once it has been sung twice, the most sung first, with how often
 * and by how many singers. Karaoke videos of one song count as that song, so it is named as
 * the video (or the library song) it was sung to most. The list is only read here: a song is
 * added to the queue from Add a singer, as ever. Nothing is shown until a song has been
 * sung twice.
 */

import React, { useState } from 'react';
import { mostSungNote, type MostSung } from '../../utils/showHistory';
import { Button } from '../ui';
import { FoldBody, FoldHeading } from './ShowFold';

export interface ShowMostSungProps {
  /** The most sung first. */
  songs: readonly MostSung[];
}

/** A list longer than this shows this many songs until the rest is asked for. */
const SONGS_AT_FIRST = 5;

export const ShowMostSung: React.FC<ShowMostSungProps> = ({ songs }) => {
  const [all, setAll] = useState(false);
  if (songs.length === 0) return null;
  const shown = all ? songs : songs.slice(0, SONGS_AT_FIRST);
  return (
    <section aria-labelledby="show-most-sung-heading" data-testid="show-most-sung">
      <FoldHeading
        id="show-most-sung-heading"
        className="ks-display text-[28px] font-black text-theme-text"
      >
        Most sung
      </FoldHeading>
      <FoldBody>
        <p className="text-sm text-theme-text-muted">
          The songs this room sings again and again, counted over every night.
        </p>
        <ol data-testid="show-most-sung-list" className="mt-3 border-t border-theme-border-subtle">
          {shown.map((song, index) => (
            <li
              key={`${song.kind}-${song.title}-${index}`}
              className="flex gap-3 border-b border-theme-border-subtle py-2 text-sm"
            >
              <span className="w-6 shrink-0 text-right tabular-nums text-theme-text-muted">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 break-words">
                <span className="font-semibold text-theme-text">{song.title}</span>
                {song.artist && <span className="text-theme-text-muted"> · {song.artist}</span>}
                <span className="block tabular-nums text-theme-text-muted">
                  {mostSungNote(song)}
                </span>
              </span>
            </li>
          ))}
        </ol>
        {songs.length > SONGS_AT_FIRST && (
          <Button
            variant="ghost"
            className="mt-2 min-h-[44px]"
            aria-expanded={all}
            onClick={() => setAll((showing) => !showing)}
          >
            {all ? 'Show fewer of the most sung' : `Show all ${songs.length} of the most sung`}
          </Button>
        )}
      </FoldBody>
    </section>
  );
};
