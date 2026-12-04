/**
 * In "Add a singer": what the singer whose name is typed has sung here before.
 *
 * A regular asks for "the one I did last week". Once the typed name is one the room's
 * history knows (capitals and spacing aside), their songs are listed under the name, the
 * one sung last first, each added to the queue with one press: the very karaoke video or
 * library song they sang, with no search. Nothing is asked of the server for a name the
 * history does not know, and nothing is shown for one.
 *
 * Only exceptions are said of a song: a library song that has left the library (it cannot
 * be added), a video the host disliked since, and one the venue does not take.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { blockedBy, doNotPlayNote, type BlockEntry } from '../../utils/showBlocklist';
import { sungNote, type PastSinger, type SungBefore } from '../../utils/showHistory';
import { singerKey, type ShowSource } from '../../utils/showQueue';
import { Button } from '../ui';

export interface ShowSungBeforeProps {
  /** The name as typed. */
  singer: string;
  /** Everybody who has sung in the room. */
  singers: readonly PastSinger[];
  /** What somebody of this name has sung here; null when the server could not say. */
  sungBefore: (name: string) => Promise<SungBefore[] | null>;
  onAdd: (source: ShowSource) => void;
  blocked: readonly BlockEntry[];
}

/** The server is asked this long after the name stops changing. */
export const SUNG_BEFORE_DELAY_MS = 250;
/** More songs than this are shown on request. */
const SHOWN_AT_FIRST = 4;

const sourceId = (source: ShowSource): string =>
  source.kind === 'library' ? `library:${source.projectId}` : `youtube:${source.videoId}`;

export const ShowSungBefore: React.FC<ShowSungBeforeProps> = ({
  singer,
  singers,
  sungBefore,
  onAdd,
  blocked,
}) => {
  const key = singerKey(singer);
  const known = useMemo(
    () => singers.find((other) => singerKey(other.name) === key) ?? null,
    [singers, key]
  );
  const knownName = known?.name ?? null;
  const [found, setFound] = useState<{ key: string; songs: SungBefore[] } | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    setAll(false);
    if (!knownName) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void sungBefore(knownName).then((songs) => {
        if (!cancelled && songs) setFound({ key, songs });
      });
    }, SUNG_BEFORE_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [knownName, key, sungBefore]);

  if (!known || found?.key !== key || found.songs.length === 0) return null;
  const songs = all ? found.songs : found.songs.slice(0, SHOWN_AT_FIRST);
  return (
    <div data-testid="show-sung-before">
      <p className="text-sm font-semibold text-theme-text">{known.name} has sung here before</p>
      <ul className="mt-1 border-t border-theme-border-subtle">
        {songs.map((song) => {
          const { source } = song;
          const refused = blockedBy(blocked, source.title, source.artist);
          return (
            <li
              key={sourceId(source)}
              data-song={sourceId(source)}
              className="flex items-center gap-3 border-b border-theme-border-subtle py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold text-theme-text">{source.title}</p>
                <p className="break-words text-sm tabular-nums text-theme-text-muted">
                  {sungNote(song)}
                </p>
                {song.gone && (
                  <p className="text-sm font-semibold text-theme-warning">
                    No longer in the library
                  </p>
                )}
                {song.mark === 'dislike' && (
                  <p className="text-sm font-semibold text-theme-warning">
                    This video was disliked here since
                  </p>
                )}
                {refused && (
                  <p className="break-words text-sm font-semibold text-theme-warning">
                    {doNotPlayNote(refused)}
                  </p>
                )}
              </div>
              {!song.gone && (
                <Button
                  variant="secondary"
                  className="min-h-[44px] shrink-0"
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  aria-label={`Add again: ${source.title}`}
                  onClick={() => onAdd(source)}
                >
                  Add again
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {found.songs.length > SHOWN_AT_FIRST && (
        <Button
          variant="ghost"
          className="mt-1 min-h-[44px]"
          aria-expanded={all}
          onClick={() => setAll((showing) => !showing)}
        >
          {all ? 'Show fewer of their songs' : `Show all ${found.songs.length} of their songs`}
        </Button>
      )}
    </div>
  );
};
