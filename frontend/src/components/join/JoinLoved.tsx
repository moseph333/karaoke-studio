/**
 * On a guest's page: the songs this phone loved (`JoinLove`), once they were sung, the
 * latest first, tonight's and other nights' at this venue. Each says who sang it and when,
 * so a guest can find the song again or sing it themselves another night, and each can be
 * taken out of the list, which takes its love back.
 *
 * The list is read once the page has the line and again a moment after the line says the
 * stage moved on: a song loved while it is on is listed once it has been sung. It is not
 * there until the phone has loved a song, and it is the venue's, so the page does not ask
 * for it while the venue's code opens nothing.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../ui';
import { readLoved, takeLoveBack, type LovedSong } from '../../utils/showJoin';
import { setlistDay, songLine } from '../../utils/setlist';

export interface JoinLovedProps {
  code: string;
  device: string;
  /** The code is not in use (sign-up is closed): the venue is not asked. */
  ended: boolean;
  /** How far the night has got (`JoinSetlist`'s `stage`); null until the line was read. */
  stage: string | null;
}

/** How long after the stage changes the list is read: the venue writes a song down a moment
 *  after the line moves. */
export const LOVED_READ_DELAY_MS = 1500;

export const JoinLoved: React.FC<JoinLovedProps> = ({ code, device, ended, stage }) => {
  const [songs, setSongs] = useState<LovedSong[]>([]);
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(false);
  const lastStage = useRef<string | null>(null);

  const read = useCallback(async () => {
    try {
      setSongs(await readLoved(code, device));
    } catch {
      // What is shown stays: the page reads again when the stage next changes
    }
  }, [code, device]);

  useEffect(() => {
    if (ended || stage === null) return;
    const moved = asked.current && lastStage.current !== stage;
    lastStage.current = stage;
    const timer = setTimeout(
      () => {
        asked.current = true;
        void read();
      },
      moved ? LOVED_READ_DELAY_MS : 0
    );
    return () => clearTimeout(timer);
  }, [ended, stage, read]);

  const remove = async (song: LovedSong) => {
    if (removing) return;
    setRemoving(song.id);
    setProblem(null);
    try {
      setSongs(await takeLoveBack(code, device, song.id));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setRemoving(null);
    }
  };

  if (songs.length === 0) return null;

  return (
    <section
      aria-labelledby="join-loved-heading"
      data-testid="join-loved"
      className="space-y-3 border-t-2 border-theme-border pt-5"
    >
      <h2 id="join-loved-heading" className="ks-display text-[28px] font-black">
        Songs you loved
      </h2>
      <ul className="border-t border-theme-border-subtle">
        {songs.map((song) => {
          const named = songLine(song);
          return (
            <li
              key={song.id}
              className="flex items-center gap-3 border-b border-theme-border-subtle py-2"
            >
              <p className="min-w-0 flex-1">
                <span className="font-semibold">{named.title}</span>
                {named.artist && <span className="text-theme-text-muted"> · {named.artist}</span>}
                <span className="block text-sm text-theme-text-muted">
                  Sung by {song.singer}
                  {song.at > 0 && ` on ${setlistDay(song.at)}`}
                  {song.night && ` at ${song.night}`}
                </span>
              </p>
              <Button
                variant="ghost"
                className="min-h-[44px] shrink-0"
                aria-label={`Remove ${named.title}`}
                loading={removing === song.id}
                disabled={removing !== null}
                onClick={() => void remove(song)}
              >
                Remove
              </Button>
            </li>
          );
        })}
      </ul>
      {problem && (
        <p role="alert" className="text-base text-theme-danger">
          {problem}
        </p>
      )}
    </section>
  );
};
