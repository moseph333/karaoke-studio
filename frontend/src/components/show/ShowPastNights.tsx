/**
 * A show's "Past nights": what this room's shows have sung, night by night.
 *
 * The queue is emptied for every new night, so this is where a night stays: the day it was,
 * how many songs and singers it had, and, opened, who sang what and when. The night being
 * run now joins them when its first song ends, and grows. The server writes the songs down
 * (`services/show_history.py`); this only reads them, a night's songs when it is opened and
 * again when it has grown. A long history shows its latest nights and the rest on request,
 * and so does a long night. An opened night also makes a singer's setlist of it, the picture
 * a guest's phone makes of their own (`ShowNightSetlists`).
 *
 * A night can be taken out (a trial run, or one somebody asks not to be kept) where the
 * screen was given `onRemove`: the studio's own sign-in, never a venue's show sign-in.
 */

import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { DEFAULT_SHOW_TITLE, billedName } from '../../utils/showQueue';
import {
  nightCounts,
  nightDay,
  songTime,
  type PastNight,
  type PastNightSong,
  type RemoveNightResult,
} from '../../utils/showHistory';
import { Button, InlineConfirm, Spinner } from '../ui';
import { ShowNightSetlists } from './ShowNightSetlists';
import { FoldBody, FoldHeading } from './ShowFold';

export interface ShowPastNightsProps {
  /** The latest first. */
  nights: PastNight[];
  readNight: (id: string) => Promise<PastNightSong[] | null>;
  /** Takes a night out of the history. Without it no night can be removed. */
  onRemove?: (id: string) => Promise<RemoveNightResult>;
}

/** A history longer than this shows this many nights until the rest is asked for. */
const NIGHTS_AT_FIRST = 5;
/** A night longer than this shows this many songs until the rest is asked for. */
const SONGS_AT_FIRST = 12;

interface OpenNight {
  id: string;
  /** How many songs the night had when its songs were read: read again once it has more. */
  read: number;
  songs: PastNightSong[] | null;
  failed: boolean;
}

export const ShowPastNights: React.FC<ShowPastNightsProps> = ({ nights, readNight, onRemove }) => {
  const [open, setOpen] = useState<OpenNight | null>(null);
  const [allNights, setAllNights] = useState(false);
  const [allSongs, setAllSongs] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The open night's songs: read when it is opened, and again when the night has grown
  const openId = open?.id ?? null;
  const openCount = nights.find((night) => night.id === openId)?.songs ?? null;
  const readCount = open?.read ?? null;
  useEffect(() => {
    if (openId === null || openCount === null || openCount === readCount) return;
    let cancelled = false;
    void readNight(openId).then((songs) => {
      if (cancelled) return;
      setOpen((current) =>
        current?.id === openId
          ? // Songs already listed stay when a later reading fails
            { id: openId, read: openCount, songs: songs ?? current.songs, failed: songs === null }
          : current
      );
    });
    return () => {
      cancelled = true;
    };
  }, [openId, openCount, readCount, readNight]);

  if (nights.length === 0) return null;

  const toggle = (night: PastNight) => {
    setProblem(null);
    setAllSongs(false);
    setOpen((current) =>
      current?.id === night.id ? null : { id: night.id, read: -1, songs: null, failed: false }
    );
  };
  const remove = async (night: PastNight) => {
    if (!onRemove || removing) return;
    setRemoving(true);
    setProblem(null);
    const result = await onRemove(night.id);
    setRemoving(false);
    if (result.ok) setOpen(null);
    else setProblem(result.error);
  };

  const shown = allNights ? nights : nights.slice(0, NIGHTS_AT_FIRST);
  return (
    <section aria-labelledby="show-past-nights-heading" data-testid="show-past-nights">
      <FoldHeading
        id="show-past-nights-heading"
        className="ks-display text-[28px] font-black text-theme-text"
        summary={nights.length}
      >
        Past nights
      </FoldHeading>
      <FoldBody>
        <p className="text-sm text-theme-text-muted">
          Who sang what, night by night. Tonight joins the list when its first song ends.
        </p>
        <ul
          data-testid="show-past-nights-list"
          className="mt-3 border-t border-theme-border-subtle"
        >
          {shown.map((night) => {
            const isOpen = open?.id === night.id;
            const day = nightDay(night.startedAt);
            const panelId = `show-past-night-${night.id}`;
            const songs = isOpen ? (open?.songs ?? null) : null;
            const listed = songs && !allSongs ? songs.slice(0, SONGS_AT_FIRST) : songs;
            return (
              <li
                key={night.id}
                data-night={night.id}
                className="border-b border-theme-border-subtle"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggle(night)}
                  className="flex min-h-[44px] w-full items-center gap-2 py-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-focus"
                >
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-theme-text-muted" aria-hidden />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-theme-text-muted" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 break-words text-sm">
                    <span className="font-semibold text-theme-text">{day}</span>{' '}
                    <span className="tabular-nums text-theme-text-muted">{nightCounts(night)}</span>
                  </span>
                </button>
                {isOpen && (
                  <div id={panelId} className="pb-3 pl-6">
                    {night.title && night.title !== DEFAULT_SHOW_TITLE && (
                      <p className="break-words text-sm text-theme-text-muted">{night.title}</p>
                    )}
                    {!songs && !open?.failed && (
                      <p className="flex items-center gap-2 text-sm text-theme-text-muted">
                        <Spinner /> Reading the night
                      </p>
                    )}
                    {open?.failed && (
                      <p role="alert" className="text-sm text-theme-danger">
                        The night’s songs could not be read. Close it and open it again.
                      </p>
                    )}
                    {listed && (
                      <ol data-testid="show-past-night-songs" className="mt-1">
                        {listed.map((song, index) => (
                          <li
                            key={`${song.at}-${index}`}
                            className="flex gap-3 border-t border-theme-border-subtle py-1 text-sm first:border-t-0"
                          >
                            <span className="w-[4.5rem] shrink-0 tabular-nums text-theme-text-muted">
                              {song.at ? songTime(song.at) : ''}
                            </span>
                            <span className="min-w-0 flex-1 break-words">
                              <span className="font-semibold text-theme-text">
                                {billedName(song)}
                              </span>{' '}
                              <span className="text-theme-text-muted">{song.title}</span>
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                    {songs && songs.length > SONGS_AT_FIRST && (
                      <Button
                        variant="ghost"
                        className="mt-1 min-h-[44px]"
                        aria-expanded={allSongs}
                        onClick={() => setAllSongs((showing) => !showing)}
                      >
                        {allSongs ? 'Show fewer songs' : `Show all ${songs.length} songs`}
                      </Button>
                    )}
                    {songs && songs.length > 0 && <ShowNightSetlists night={night} songs={songs} />}
                    {onRemove && (
                      <div className="mt-2">
                        <InlineConfirm
                          message={`Remove ${day} and its ${night.songs === 1 ? 'song' : `${night.songs} songs`} from the history? This cannot be undone.`}
                          confirmLabel="Remove"
                          keepLabel="Keep"
                          onConfirm={() => void remove(night)}
                          renderTrigger={({ ref, onClick }) => (
                            <Button
                              ref={ref}
                              variant="ghost"
                              className="min-h-[44px]"
                              loading={removing}
                              loadingLabel="Removing"
                              aria-label={`Remove this night: ${day}`}
                              onClick={onClick}
                            >
                              Remove this night
                            </Button>
                          )}
                        />
                      </div>
                    )}
                    {problem && (
                      <p role="alert" className="mt-2 text-sm text-theme-danger">
                        {problem}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {nights.length > NIGHTS_AT_FIRST && (
          <Button
            variant="ghost"
            className="mt-2 min-h-[44px]"
            aria-expanded={allNights}
            onClick={() => setAllNights((showing) => !showing)}
          >
            {allNights ? 'Show fewer nights' : `Show all ${nights.length} nights`}
          </Button>
        )}
      </FoldBody>
    </section>
  );
};
