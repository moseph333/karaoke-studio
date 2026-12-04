/**
 * One song in a list under the search box, and what such lists share: the row (artwork that
 * plays the song's 30-second preview, title, artist, album, year, length, what kind of
 * recording it is, and the button that makes or opens it), the placeholder rows shown while
 * a list loads. The song search's results (`SongSearchResults`) and the songs offered to
 * start with (`SongPicks`) are both made of these; `utils/resultListKeys` moves between
 * their rows with the arrow keys.
 */

import React from 'react';
import { Music, Pause, Play, VolumeX } from 'lucide-react';
import type { SearchResult, SongPick, SongSearchResult } from '../../types';
import type { SongPreview } from '../../hooks/useSongPreview';
import { Badge } from '../ui/Badge';
import { Skeleton } from '../ui/Skeleton';
import { Spinner } from '../ui/Spinner';
import { focusRing, type BadgeTone } from '../ui/variants';
import { cn } from '../../utils/cn';
import { formatTime } from '../../utils/format';

const VERSION_LABELS: Record<string, { label: string; tone: BadgeTone }> = {
  live: { label: 'Live', tone: 'neutral' },
  remix: { label: 'Remix', tone: 'neutral' },
  acoustic: { label: 'Acoustic', tone: 'neutral' },
  cover: { label: 'Cover', tone: 'neutral' },
  demo: { label: 'Demo', tone: 'neutral' },
  altered: { label: 'Altered', tone: 'neutral' },
  extended: { label: 'Extended', tone: 'neutral' },
  // Nothing sung to time the lyrics to
  karaoke: { label: 'Karaoke track', tone: 'warning' },
  instrumental: { label: 'Instrumental', tone: 'warning' },
  edit: { label: 'Edit', tone: 'neutral' },
  rerecorded: { label: 'Re-recorded', tone: 'neutral' },
  remaster: { label: 'Remaster', tone: 'neutral' },
};

const BUSY_STATUSES = new Set([
  'queued',
  'processing',
  'downloading',
  'separating',
  'fetching_lyrics',
  'aligning',
  'mixing',
]);

/** A YouTube upload, a catalog song or a song offered to start with: a row draws what it has. */
export type AnyResult = SearchResult & Partial<SongSearchResult> & Partial<SongPick>;

/** "Wonderwall – Oasis, from Stop the Clocks": what a result's buttons are named after. */
function resultName(result: AnyResult): string {
  const song = `${result.title}${result.artist ? ` – ${result.artist}` : ''}`;
  return result.album ? `${song}, from ${result.album}` : song;
}

export interface SongResultRowProps {
  result: AnyResult;
  kind: 'song' | 'video';
  disabled: boolean;
  preview: SongPreview;
  onPick: (result: AnyResult) => void;
  /** The heading a song's title is: one below the heading of the list it is in. */
  heading?: 'h3' | 'h4';
  /** Leaves out "In your library": for a list that holds nothing but library songs. */
  libraryList?: boolean;
}

export const SongResultRow: React.FC<SongResultRowProps> = ({
  result,
  kind,
  disabled,
  preview,
  onPick,
  heading: Title = 'h3',
  libraryList = false,
}) => {
  const name = resultName(result);
  const inLibrary = Boolean(result.project_id);
  // Known by name only: nothing starts it, so it is searched for
  const toFind = !inLibrary && !result.url;
  const beingMade = inLibrary && BUSY_STATUSES.has(result.project_status ?? '');
  const previewing = preview.activeId === result.id;
  const previewFailed = preview.failedIds.has(result.id);
  const details = [result.artist, result.album, result.year].filter(Boolean).join(' · ');
  const artClass = kind === 'song' ? 'h-12 w-12' : 'h-11 w-16 sm:h-12 sm:w-20';
  const art = result.thumbnail ? (
    <img
      src={result.thumbnail}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={cn(artClass, 'object-cover')}
    />
  ) : (
    <span className={cn(artClass, 'flex items-center justify-center bg-theme-surface-raised')}>
      <Music className="h-5 w-5 text-theme-text-muted" aria-hidden="true" />
    </span>
  );

  return (
    <li
      // One song at a time: while a start is on its way, a second click (or a double
      // click) would create the song twice
      onClick={() => {
        if (!disabled) onPick(result);
      }}
      className={cn(
        'group flex items-center gap-3 border-b border-theme-border-subtle py-2 transition-colors',
        disabled ? 'cursor-progress opacity-60' : 'cursor-pointer hover:bg-theme-surface-subtle'
      )}
    >
      {result.preview ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (result.preview) preview.toggle(result.id, result.preview);
          }}
          aria-pressed={previewing}
          aria-label={
            previewFailed
              ? `The preview would not play. Try again: ${name}`
              : previewing
                ? `Stop the preview of ${name}`
                : `Play a preview of ${name}`
          }
          title={
            previewFailed ? 'This preview would not play. Try again' : 'Play a 30-second preview'
          }
          className={cn('relative shrink-0 overflow-hidden', focusRing)}
        >
          {art}
          {/* Always shown, so the artwork reads as playable without a pointer to hover: a
              small chip in the corner, moved to the middle while its preview is on */}
          <span
            aria-hidden="true"
            className={cn(
              'absolute inset-0 flex transition-colors',
              previewing || previewFailed
                ? 'items-center justify-center bg-theme-overlay/60'
                : 'items-end justify-end p-0.5 group-hover:bg-theme-overlay/30'
            )}
          >
            <span
              className={cn(
                'flex items-center justify-center bg-theme-accent text-theme-accent-text',
                previewing || previewFailed ? 'h-7 w-7' : 'h-5 w-5'
              )}
            >
              {previewFailed ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : previewing && !preview.playing ? (
                <Spinner className="h-3.5 w-3.5" />
              ) : previewing ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-2.5 w-2.5 translate-x-px fill-current" />
              )}
            </span>
          </span>
        </button>
      ) : (
        <span className="shrink-0">{art}</span>
      )}

      <div className="min-w-0 flex-1 truncate">
        <Title className="ks-display truncate text-[24px] text-theme-text sm:text-[28px]">
          {result.title}
        </Title>
        {/* The length stays whole when the names are cut short: it tells versions apart */}
        <p className="mt-0.5 flex min-w-0 text-sm text-theme-text-muted">
          <span className="truncate">{details}</span>
          {result.duration ? (
            <span className="shrink-0 whitespace-pre">
              {details ? ' · ' : ''}
              {formatTime(result.duration)}
            </span>
          ) : null}
        </p>
        {((inLibrary && !libraryList) ||
          result.duet ||
          result.explicit ||
          (result.versions?.length ?? 0) > 0) && (
          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
            {inLibrary && !libraryList && (
              <Badge tone={beingMade ? 'accent' : 'success'}>
                {beingMade ? 'Being made' : 'In your library'}
              </Badge>
            )}
            {result.duet && <Badge tone="neutral">Duet</Badge>}
            {result.versions?.map((version) => {
              const known = VERSION_LABELS[version];
              return known ? (
                <Badge key={version} tone={known.tone}>
                  {known.label}
                </Badge>
              ) : null;
            })}
            {result.explicit && <Badge tone="neutral">Explicit</Badge>}
          </div>
        )}
      </div>

      <button
        type="button"
        data-result-primary
        disabled={disabled}
        aria-label={`${inLibrary ? 'Open' : toFind ? 'Find it' : 'Create Karaoke'}: ${name}`}
        className={cn(
          'ks-display flex min-h-[44px] shrink-0 items-center justify-center border border-theme-border px-3 text-[20px] text-theme-text transition-colors sm:px-3.5',
          // The action of the row under the pointer lights up; opening a song inverts instead
          inLibrary
            ? 'group-hover:bg-theme-text group-hover:text-theme-text-inverse'
            : 'group-hover:border-theme-accent group-hover:bg-theme-accent group-hover:text-theme-accent-text',
          focusRing
        )}
      >
        {inLibrary ? (
          'Open'
        ) : toFind ? (
          'Find it'
        ) : (
          <>
            <span className="sm:hidden">Create</span>
            <span className="hidden sm:inline">Create Karaoke</span>
          </>
        )}
      </button>
    </li>
  );
};

export const SkeletonRows: React.FC<{ count: number }> = ({ count }) => (
  <ul aria-hidden="true" className="border-t border-theme-border-subtle">
    {Array.from({ length: count }, (_, i) => (
      <li key={i} className="flex items-center gap-3 border-b border-theme-border-subtle py-2">
        <Skeleton className="h-12 w-12 shrink-0" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3 w-2/5" />
        </div>
        <Skeleton className="h-9 w-16 shrink-0" />
      </li>
    ))}
  </ul>
);
