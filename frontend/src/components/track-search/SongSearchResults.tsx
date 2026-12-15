/**
 * The song search's results, shown in the intake card under the search box: songs from the
 * music catalogs (artwork with a 30-second preview, title, artist, album, year, length and
 * what kind of recording it is), then YouTube uploads on request, for a recording the
 * catalogs do not list. A result that is already in the library opens it instead of making
 * it again. Arrow keys move between results; Escape returns to the search box. The rows are
 * `SongResultRow`s.
 */

import React, { useEffect, useId, useRef, useState } from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import type { SearchResult } from '../../types';
import type { UseSongSearch } from '../../hooks/useSongSearch';
import type { SongPreview } from '../../hooks/useSongPreview';
import { Spinner } from '../ui/Spinner';
import { focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';
import { moveBetweenResults } from '../../utils/resultListKeys';
import { useFocusKept } from '../../hooks/useFocusKept';
import { SkeletonRows, SongResultRow, type AnyResult } from './SongResultRow';

/** Songs listed before "Show more". */
export const INITIAL_SONGS = 5;

export interface SongSearchResultsProps {
  search: UseSongSearch;
  preview: SongPreview;
  /** A song is being started: results stay listed but cannot be picked. */
  isLoading: boolean;
  /** Start a result that is not in the library yet. */
  onCreate: (result: SearchResult) => void;
  /** Open a result that is already in the library. */
  onOpen: (projectId: string, status: string) => void;
  /** Put keyboard focus back in the search box. */
  onReturnFocus: () => void;
  /** The element's id, which the search box names as what it controls. */
  id?: string;
  className?: string;
}

export const SongSearchResults = React.forwardRef<HTMLElement, SongSearchResultsProps>(
  ({ search, preview, isLoading, onCreate, onOpen, onReturnFocus, id, className }, ref) => {
    const { query, phase, songs, corrected, catalog, videosPhase, videos, videosQuery } = search;
    const [showAll, setShowAll] = useState(false);
    const listRef = useRef<HTMLElement | null>(null);
    // "Show more", "Search YouTube uploads" and both "… again" buttons leave with their own
    // press: the focus goes to what the press brought, not to the page
    const keepFocus = useFocusKept();
    const find = (selector: string) => () =>
      listRef.current?.querySelector<HTMLElement>(selector) ?? null;
    const toSongsStatus = find('[data-results-status="songs"]');
    const toUploadsStatus = find('[data-results-status="uploads"]');
    const headingId = useId();

    // A new search starts from the short list again
    useEffect(() => setShowAll(false), [query]);

    // A preview stops when its song leaves the list
    const { activeId, stop: stopPreview } = preview;
    useEffect(() => {
      if (activeId && !songs.some((song) => song.id === activeId)) stopPreview();
    }, [activeId, songs, stopPreview]);

    const shownSongs = showAll ? songs : songs.slice(0, INITIAL_SONGS);
    const hiddenSongs = songs.length - shownSongs.length;
    const firstSearch = phase === 'searching' && songs.length === 0 && videosPhase === 'idle';
    const noSongs = phase === 'done' && songs.length === 0;

    const pick = (result: AnyResult) => {
      preview.stop();
      if (result.project_id) onOpen(result.project_id, result.project_status ?? 'ready');
      else onCreate(result);
    };

    const onKeyDown = (e: React.KeyboardEvent) =>
      moveBetweenResults(e, listRef.current, onReturnFocus);

    let status: string;
    if (phase === 'error') status = 'The search did not get through.';
    else if (firstSearch) status = `Searching for “${query || '…'}”`;
    else if (!catalog && videosPhase === 'idle' && noSongs)
      status = 'Press Search to look on YouTube.';
    else if (noSongs) status = `No songs found for “${query}”.`;
    else {
      const count = `${songs.length} ${songs.length === 1 ? 'song' : 'songs'}`;
      status = corrected
        ? `${count} for “${corrected}” (you typed “${query}”)`
        : `${count} for “${query}”`;
    }
    // Without a catalog the uploads are the results: their own status says the rest
    const quietStatus = noSongs && videosPhase !== 'idle';

    return (
      <section
        ref={(node) => {
          listRef.current = node;
          if (typeof ref === 'function') ref(node);
          else if (ref) ref.current = node;
        }}
        id={id}
        aria-labelledby={headingId}
        aria-busy={phase === 'searching' || videosPhase === 'searching' || undefined}
        onKeyDown={onKeyDown}
        className={cn('space-y-2.5', className)}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 id={headingId} className="sr-only">
              Search results
            </h2>
            <p
              role="status"
              tabIndex={-1}
              data-results-status="songs"
              className={cn(
                'flex items-center gap-2 text-sm text-theme-text-muted',
                focusRing,
                quietStatus && 'sr-only'
              )}
            >
              {phase === 'searching' && <Spinner className="h-3.5 w-3.5" />}
              <span className="min-w-0 text-pretty">{quietStatus ? '' : status}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              preview.stop();
              search.clear();
              onReturnFocus();
            }}
            aria-label="Clear search results"
            className={cn(
              'flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 px-2 py-1 text-sm text-theme-text-muted transition-colors hover:text-theme-text mouse:min-h-[32px]',
              focusRing
            )}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>

        {phase === 'error' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-theme-danger p-3 text-sm text-theme-danger">
            <span>Search failed. Check the connection and try again.</span>
            <button
              type="button"
              onClick={() => {
                keepFocus(toSongsStatus);
                search.submit();
              }}
              className={cn(
                'ks-display flex min-h-[44px] items-center gap-1.5 border border-theme-danger px-3 text-[20px] mouse:min-h-[36px]',
                focusRing
              )}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Search again
            </button>
          </div>
        )}

        {firstSearch && <SkeletonRows count={3} />}

        {shownSongs.length > 0 && (
          <ul aria-label="Songs" className="border-t border-theme-border-subtle">
            {shownSongs.map((song) => (
              <SongResultRow
                key={song.id}
                result={song}
                kind="song"
                disabled={isLoading}
                preview={preview}
                onPick={pick}
              />
            ))}
          </ul>
        )}

        {hiddenSongs > 0 && (
          <button
            type="button"
            onClick={() => {
              // The first of the songs the press brings
              keepFocus(
                find(`ul[aria-label="Songs"] > li:nth-child(${shownSongs.length + 1}) button`)
              );
              setShowAll(true);
            }}
            className={cn(
              'ks-display flex min-h-[44px] w-full items-center justify-center text-[20px] text-theme-text-muted transition-colors hover:text-theme-text',
              focusRing
            )}
          >
            Show {hiddenSongs} more {hiddenSongs === 1 ? 'song' : 'songs'}
          </button>
        )}

        {/* YouTube uploads: on request under the songs, or the only results without a catalog */}
        {videosPhase === 'idle' && phase === 'done' && (catalog || songs.length > 0) && (
          <div className="flex flex-col gap-2 py-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <p className="min-w-0 text-pretty text-sm text-theme-text-muted sm:flex-1">
              {noSongs
                ? 'It may still be on YouTube.'
                : 'Looking for another recording, or a song that is not listed?'}
            </p>
            <button
              type="button"
              onClick={() => {
                keepFocus(toUploadsStatus);
                search.searchVideos();
              }}
              aria-label={`Search YouTube uploads for “${corrected ?? query}”`}
              className={cn(
                'ks-display flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 border border-theme-border px-3 text-[20px] text-theme-text transition-colors hover:bg-theme-text hover:text-theme-text-inverse',
                focusRing
              )}
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Search YouTube uploads
            </button>
          </div>
        )}

        {videosPhase !== 'idle' && (
          <div className="space-y-2">
            <p
              role="status"
              tabIndex={-1}
              data-results-status="uploads"
              className={cn(
                'ks-display flex items-center gap-2 text-[22px] text-theme-text',
                focusRing
              )}
            >
              {videosPhase === 'searching' && <Spinner className="h-3.5 w-3.5" />}
              {videosPhase === 'searching'
                ? 'Searching YouTube…'
                : videosPhase === 'error'
                  ? 'The YouTube search failed'
                  : videos.length > 0
                    ? `YouTube uploads for “${videosQuery}”`
                    : `Nothing on YouTube for “${videosQuery}”`}
            </p>
            {videosPhase === 'searching' && <SkeletonRows count={3} />}
            {videosPhase === 'done' && videos.length === 0 && (
              <p className="text-sm text-theme-text-muted">
                No matching tracks found. Try a different title, add the artist, or paste a song
                link.
              </p>
            )}
            {videosPhase === 'error' && (
              <button
                type="button"
                onClick={() => {
                  keepFocus(toUploadsStatus);
                  search.searchVideos();
                }}
                className={cn(
                  'ks-display flex min-h-[44px] items-center gap-1.5 border border-theme-border px-3 text-[20px] text-theme-text',
                  focusRing
                )}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Search YouTube again
              </button>
            )}
            {videos.length > 0 && (
              <ul aria-label="YouTube uploads" className="border-t border-theme-border-subtle">
                {videos.map((video) => (
                  <SongResultRow
                    key={video.id}
                    result={video}
                    kind="video"
                    disabled={isLoading}
                    preview={preview}
                    onPick={pick}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    );
  }
);
SongSearchResults.displayName = 'SongSearchResults';
