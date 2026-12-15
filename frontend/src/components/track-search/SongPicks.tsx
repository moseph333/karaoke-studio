/**
 * "What should I sing?": songs to start with, listed where the search results go while the
 * search box is empty. Three lists, each left out when it has nothing: songs other people
 * made here (they open at once), a few of the songs everybody knows from the studio's own
 * list (new every day, more on "Show others"), and Deezer's chart. The rows are the song
 * search's (`SongResultRow`): a preview on the artwork, **Create Karaoke** or **Open**. A
 * song the catalog could not be asked about has only its title and artist and **Find it**,
 * which searches for it.
 */

import React, { useEffect, useId, useRef } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { SearchResult, SongPick } from '../../types';
import type { UseSongPicks } from '../../hooks/useSongPicks';
import type { SongPreview } from '../../hooks/useSongPreview';
import { Spinner } from '../ui/Spinner';
import { focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';
import { moveBetweenResults } from '../../utils/resultListKeys';
import { SkeletonRows, SongResultRow, type AnyResult } from './SongResultRow';

export interface SongPicksProps {
  picks: UseSongPicks;
  preview: SongPreview;
  /** A song is being started: the songs stay listed but cannot be picked. */
  isLoading: boolean;
  /** Start a song that is not in the library yet. */
  onCreate: (result: SearchResult) => void;
  /** Open a song that is already in the library. */
  onOpen: (projectId: string, status: string) => void;
  /** Search for a song that is listed by title and artist alone. */
  onFind: (song: SongPick) => void;
  /** Put keyboard focus back in the search box. */
  onReturnFocus: () => void;
  /** The element's id, which the button that opens it names as what it controls. */
  id?: string;
  className?: string;
}

interface PickListProps {
  title: string;
  text: string;
  songs: SongPick[];
  libraryList?: boolean;
  disabled: boolean;
  preview: SongPreview;
  onPick: (result: AnyResult) => void;
  children?: React.ReactNode;
}

const PickList: React.FC<PickListProps> = ({
  title,
  text,
  songs,
  libraryList = false,
  disabled,
  preview,
  onPick,
  children,
}) => {
  const headingId = useId();
  if (songs.length === 0) return null;
  return (
    <div>
      <h3 id={headingId} className="ks-display text-[22px] text-theme-text">
        {title}
      </h3>
      <p className="text-pretty text-sm text-theme-text-muted">{text}</p>
      <ul aria-labelledby={headingId} className="mt-1.5 border-t border-theme-border-subtle">
        {songs.map((song) => (
          <SongResultRow
            key={song.id}
            result={song}
            kind="song"
            heading="h4"
            libraryList={libraryList}
            disabled={disabled}
            preview={preview}
            onPick={onPick}
          />
        ))}
      </ul>
      {children}
    </div>
  );
};

export const SongPicks = React.forwardRef<HTMLElement, SongPicksProps>(
  ({ picks, preview, isLoading, onCreate, onOpen, onFind, onReturnFocus, id, className }, ref) => {
    const { phase, ready, standards, popular, pages } = picks;
    const listRef = useRef<HTMLElement | null>(null);
    const headingId = useId();
    const songs = ready.length + standards.length + popular.length;
    const firstLoad = phase === 'loading' && songs === 0;

    // A preview stops when its song leaves the lists
    const { activeId, stop: stopPreview } = preview;
    useEffect(() => {
      if (!activeId) return;
      const listed = [ready, standards, popular].some((list) =>
        list.some((song) => song.id === activeId)
      );
      if (!listed) stopPreview();
    }, [activeId, ready, standards, popular, stopPreview]);
    useEffect(() => stopPreview, [stopPreview]);

    const pick = (result: AnyResult) => {
      preview.stop();
      if (result.project_id) onOpen(result.project_id, result.project_status ?? 'ready');
      else if (result.url) onCreate(result);
      else onFind(result);
    };

    let status: string;
    if (firstLoad) status = 'Finding songs…';
    else if (phase === 'loading') status = 'Finding other songs…';
    else if (phase === 'error') status = 'The songs did not arrive.';
    else if (songs === 0) status = 'No songs to offer just now. Search for one by name.';
    else status = 'Songs to start with. Press a picture to hear the song first.';

    return (
      <section
        ref={(node) => {
          listRef.current = node;
          if (typeof ref === 'function') ref(node);
          else if (ref) ref.current = node;
        }}
        id={id}
        aria-labelledby={headingId}
        aria-busy={phase === 'loading' || undefined}
        onKeyDown={(e) => moveBetweenResults(e, listRef.current, onReturnFocus)}
        className={cn('space-y-4', className)}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 id={headingId} className="sr-only">
              Songs to start with
            </h2>
            <p role="status" className="flex items-center gap-2 text-sm text-theme-text-muted">
              {phase === 'loading' && <Spinner className="h-3.5 w-3.5" />}
              <span className="min-w-0 text-pretty">{status}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              picks.hide();
              onReturnFocus();
            }}
            aria-label="Close the songs to start with"
            className={cn(
              'flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 px-2 py-1 text-sm text-theme-text-muted transition-colors hover:text-theme-text mouse:min-h-[32px]',
              focusRing
            )}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>

        {phase === 'error' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-theme-danger p-3 text-sm text-theme-danger">
            <span>That did not get through. Check the connection and try again.</span>
            <button
              type="button"
              onClick={picks.retry}
              aria-label="Try again: get the songs to start with"
              className={cn(
                'ks-display flex min-h-[44px] items-center gap-1.5 border border-theme-danger px-3 text-[20px] mouse:min-h-[36px]',
                focusRing
              )}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Try again
            </button>
          </div>
        )}

        {firstLoad && <SkeletonRows count={4} />}

        <PickList
          title="Ready to sing"
          text="Made here by other people. They open at once."
          songs={ready}
          libraryList
          disabled={isLoading}
          preview={preview}
          onPick={pick}
        />

        <PickList
          title="Songs everybody knows"
          text="A few from the studio’s own list, in a new order every day."
          songs={standards}
          disabled={isLoading}
          preview={preview}
          onPick={pick}
        >
          {pages > 1 && (
            <button
              type="button"
              onClick={picks.showOthers}
              disabled={phase === 'loading'}
              aria-label="Show others: more of the songs everybody knows"
              className={cn(
                'ks-display flex min-h-[44px] w-full items-center justify-center text-[20px] text-theme-text-muted transition-colors hover:text-theme-text disabled:cursor-progress',
                focusRing
              )}
            >
              Show others
            </button>
          )}
        </PickList>

        <PickList
          title="Popular now"
          text="What is played most on Deezer today."
          songs={popular}
          disabled={isLoading}
          preview={preview}
          onPick={pick}
        />
      </section>
    );
  }
);
SongPicks.displayName = 'SongPicks';
