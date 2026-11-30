/**
 * This phone's own songs on a guest's page: the ones waiting for the host and the ones in
 * the line, each with where it stands and a way to take it back.
 *
 * Taking a song back asks once more before it does: a press by mistake would cost the
 * singer their place. A song in the line is the host's to take off, so it is shown as
 * leaving until the host screen has done that (the host can also keep the singer in).
 */

import React, { useState } from 'react';
import { Button } from '../ui';
import { ordinal } from '../../utils/format';
import type { ShowLine } from '../../utils/showJoin';

export interface JoinYourSongsProps {
  line: ShowLine;
  /** A sign-up has just gone through: the heading says so. */
  justSignedUp: boolean;
  /** Takes the song back; rejects with the reason, in words for the guest. */
  onTakeBack: (song: { id: string; title: string }) => Promise<void>;
}

interface OwnSong {
  key: string;
  id?: string;
  title: string;
  where: string;
  queued: boolean;
  leaving: boolean;
}

function ownSongs(line: ShowLine): OwnSong[] {
  const pending = line.pending.map((entry, index) => ({
    key: entry.id ?? `pending-${index}`,
    id: entry.id,
    title: entry.title,
    where: 'waiting for the host',
    queued: false,
    leaving: false,
  }));
  const queued = line.waiting.flatMap((entry, index) =>
    entry.yours
      ? [
          {
            key: entry.id ?? `queued-${index}`,
            id: entry.id,
            title: entry.title,
            where: entry.leaving
              ? 'being taken off the line'
              : index === 0
                ? 'next to sing'
                : `${ordinal(index + 1)} in the line`,
            queued: true,
            leaving: entry.leaving === true,
          },
        ]
      : []
  );
  return [...pending, ...queued];
}

export const JoinYourSongs: React.FC<JoinYourSongsProps> = ({ line, justSignedUp, onTakeBack }) => {
  // The song the guest is asked about once more, and the one being taken back
  const [asking, setAsking] = useState<string | null>(null);
  const [taking, setTaking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const songs = ownSongs(line);
  // The place is the first song's that is staying
  const myPlace = line.waiting.findIndex((entry) => entry.yours && !entry.leaving);

  const takeBack = async (song: OwnSong) => {
    if (!song.id || taking) return;
    setTaking(song.key);
    setProblem(null);
    try {
      await onTakeBack({ id: song.id, title: song.title });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setTaking(null);
      setAsking(null);
    }
  };

  return (
    <section
      aria-labelledby="join-yours-heading"
      data-testid="join-yours"
      className="space-y-2 border-b-2 border-theme-border pb-5"
    >
      <h2 id="join-yours-heading" className="ks-display text-[28px] font-black">
        {justSignedUp ? 'You are signed up' : 'Your songs'}
      </h2>
      {line.pending.length > 0 && (
        <p className="text-lg text-theme-accent" data-testid="join-pending">
          {line.held
            ? 'Now tell the host. They add you to the line, and take your ticket if this venue uses them.'
            : 'On its way to the host. You will be in the line in a moment.'}
        </p>
      )}
      <ul
        className="divide-y divide-theme-border-subtle border-t border-theme-border-subtle"
        data-testid="join-own-songs"
      >
        {songs.map((song) => (
          <li key={song.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
            <p className="min-w-0 flex-1 text-base text-theme-text">
              {song.title}
              <span className="text-theme-text-muted"> · {song.where}</span>
            </p>
            {asking === song.key ? (
              <div className="w-full space-y-2" data-testid="join-take-back-ask">
                <p className="text-base text-theme-text">
                  {song.queued
                    ? 'Take it back? You lose your place in the line.'
                    : 'Take it back? The host will not see it any more.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="danger"
                    className="min-h-[44px]"
                    loading={taking === song.key}
                    loadingLabel="Taking it back"
                    onClick={() => void takeBack(song)}
                  >
                    Yes, take it back
                  </Button>
                  <Button
                    variant="ghost"
                    className="min-h-[44px]"
                    disabled={taking === song.key}
                    onClick={() => setAsking(null)}
                  >
                    Keep it
                  </Button>
                </div>
              </div>
            ) : (
              song.id &&
              !song.leaving && (
                <Button
                  variant="ghost"
                  className="min-h-[44px] shrink-0"
                  aria-label={`Take back: ${song.title}`}
                  onClick={() => {
                    setProblem(null);
                    setAsking(song.key);
                  }}
                >
                  Take back
                </Button>
              )
            )}
          </li>
        ))}
      </ul>
      {myPlace >= 0 && (
        <p className="text-lg text-theme-text" data-testid="join-place">
          {myPlace === 0 ? 'You are next.' : `You are ${ordinal(myPlace + 1)} in the line.`}
        </p>
      )}
      {problem && (
        <p role="alert" className="text-base text-theme-danger">
          {problem}
        </p>
      )}
    </section>
  );
};
