/**
 * In an opened past night on the host screen: a singer's setlist of that night, as the
 * picture a guest's phone makes of their own (`setlist/SetlistPicture`).
 *
 * For the singer who asks a week later, or who has no phone to make it on: the host picks
 * their name, and downloads the picture or shares it where this browser shares files. It is
 * made from the night's songs the screen has already read, and nothing is asked of the
 * server.
 */

import React, { useId, useMemo, useState } from 'react';
import { SetlistPicture } from '../setlist/SetlistPicture';
import { singerKey, singersOfNight, songCount } from '../../utils/setlist';
import type { PastNight, PastNightSong } from '../../utils/showHistory';

export interface ShowNightSetlistsProps {
  night: Pick<PastNight, 'title' | 'startedAt' | 'endedAt'>;
  /** The night's songs, in the order they were sung. */
  songs: PastNightSong[];
}

const selectCls =
  'w-full max-w-sm min-h-[44px] border border-theme-border bg-theme-bg px-3 py-2 text-base text-theme-text focus:border-theme-accent focus:outline-none focus:ring-1 focus:ring-theme-focus mouse:min-h-[36px] mouse:text-sm';

export const ShowNightSetlists: React.FC<ShowNightSetlistsProps> = ({ night, songs }) => {
  const singers = useMemo(() => singersOfNight(songs), [songs]);
  const [picked, setPicked] = useState('');
  const selectId = useId();
  const singer = singers.find((one) => singerKey(one.name) === picked);
  const setlist = useMemo(
    () =>
      singer
        ? {
            night: { title: night.title, startedAt: night.startedAt, endedAt: night.endedAt },
            singer: singer.name,
            byName: singer.songs.length,
            songs: singer.songs,
          }
        : null,
    [singer, night.title, night.startedAt, night.endedAt]
  );

  if (singers.length === 0) return null;
  return (
    <div data-testid="show-night-setlists" className="mt-3 space-y-2">
      <label htmlFor={selectId} className="block text-sm font-semibold text-theme-text">
        A singer’s setlist
      </label>
      <p className="text-sm text-theme-text-muted">
        Their songs of this night as a picture, to download or share.
      </p>
      <select
        id={selectId}
        value={picked}
        onChange={(e) => setPicked(e.target.value)}
        className={selectCls}
      >
        <option value="">Choose a singer</option>
        {singers.map((one) => (
          <option key={singerKey(one.name)} value={singerKey(one.name)}>
            {one.name} · {songCount(one.songs.length)}
          </option>
        ))}
      </select>
      {setlist && <SetlistPicture setlist={setlist} whose="the" />}
    </div>
  );
};
