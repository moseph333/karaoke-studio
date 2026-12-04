/**
 * On a guest's page, before anything is searched for: songs to pick with one press.
 *
 * "You sang these here" lists what this phone signed up for and sang on other nights (and
 * earlier tonight), the one sung last first: a regular picks their usual without typing it.
 * "Sung most here" lists what this room sings most, for somebody who does not know what to
 * sing. The venue's server decides both (`utils/showJoin.readSungHere`): it names nobody,
 * shows a phone its own sign-ups only, and leaves out what the venue does not take.
 *
 * A song is picked like a search result: the page then asks for the name, if it has none,
 * and for one more press to sign up.
 */

import React, { useState } from 'react';
import { sungNote } from '../../utils/showHistory';
import type { SungHere, SungHereSong } from '../../utils/showJoin';
import type { ShowSource } from '../../utils/showQueue';
import { Button } from '../ui';

export interface JoinSungHereProps {
  sung: SungHere;
  onPick: (source: ShowSource) => void;
}

/** A list longer than this shows this many songs until the rest is asked for. */
const SONGS_AT_FIRST = 4;

const sourceId = (source: ShowSource): string =>
  source.kind === 'library' ? `library:${source.projectId}` : `youtube:${source.videoId}`;

const timesNote = (times: number): string =>
  times <= 1 ? 'Sung here before' : `Sung ${times === 2 ? 'twice' : `${times} times`} here`;

interface SongListProps {
  testId: string;
  heading: string;
  songs: SungHereSong[];
  note: (song: SungHereSong) => string;
  /** What a song's button is called: it starts with "Pick", as the button reads. */
  pickName: (title: string) => string;
  /** What the button that shows the rest is called, by how many songs there are. */
  allLabel: (count: number) => string;
  fewerLabel: string;
  onPick: (source: ShowSource) => void;
}

const SongList: React.FC<SongListProps> = ({
  testId,
  heading,
  songs,
  note,
  pickName,
  allLabel,
  fewerLabel,
  onPick,
}) => {
  const [all, setAll] = useState(false);
  const shown = all ? songs : songs.slice(0, SONGS_AT_FIRST);
  return (
    <div data-testid={testId}>
      <h3 className="text-base font-semibold text-theme-text">{heading}</h3>
      <ul className="mt-1 border-t border-theme-border-subtle">
        {shown.map((song) => (
          <li
            key={sourceId(song.source)}
            data-song={sourceId(song.source)}
            className="flex items-center gap-3 border-b border-theme-border-subtle py-2"
          >
            <p className="min-w-0 flex-1">
              <span className="block break-words text-base leading-snug text-theme-text">
                {song.source.title}
              </span>
              <span className="block break-words text-sm tabular-nums text-theme-text-muted">
                {song.source.kind === 'library' && song.source.artist
                  ? `${song.source.artist} · `
                  : ''}
                {note(song)}
              </span>
            </p>
            <Button
              variant="secondary"
              className="min-h-[44px] shrink-0"
              aria-label={pickName(song.source.title)}
              onClick={() => onPick(song.source)}
            >
              Pick
            </Button>
          </li>
        ))}
      </ul>
      {songs.length > SONGS_AT_FIRST && (
        <Button
          variant="ghost"
          className="mt-1 min-h-[44px]"
          aria-expanded={all}
          onClick={() => setAll((showing) => !showing)}
        >
          {all ? fewerLabel : allLabel(songs.length)}
        </Button>
      )}
    </div>
  );
};

export const JoinSungHere: React.FC<JoinSungHereProps> = ({ sung, onPick }) => {
  if (sung.yours.length === 0 && sung.most.length === 0) return null;
  return (
    <div className="space-y-5 pt-2">
      {sung.yours.length > 0 && (
        <SongList
          testId="join-sung-yours"
          heading="You sang these here"
          songs={sung.yours}
          note={sungNote}
          pickName={(title) => `Pick your song ${title}`}
          allLabel={(count) => `Show all ${count} of your songs`}
          fewerLabel="Show fewer of your songs"
          onPick={onPick}
        />
      )}
      {sung.most.length > 0 && (
        <SongList
          testId="join-sung-most"
          heading="Sung most here"
          songs={sung.most}
          note={(song) => timesNote(song.times)}
          pickName={(title) => `Pick the favourite ${title}`}
          allLabel={(count) => `Show all ${count} of the most sung`}
          fewerLabel="Show fewer of the most sung"
          onPick={onPick}
        />
      )}
    </div>
  );
};
