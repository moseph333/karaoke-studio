/**
 * The karaoke videos a show's search found, as the host screen's Add a singer and a guest's
 * phone list them: one list for both, so both tell the versions of a song apart the same way.
 *
 * A song has a dozen uploads that are not the same thing to sing to. Each row therefore
 * shows its whole title (the version is usually the end of it), its channel, its length and
 * how often it has been watched, what its title says about the version ("Lower key",
 * "Piano", "One part of a duet"), and a warning on one that is not called karaoke at all.
 * The host screen adds a warning of its own to a video the venue does not take (`warning`).
 * Pressing a row's picture plays the video under the row (`VideoPreview`), one at a time.
 *
 * The button that picks a video sits under its picture, not beside its title: the list is
 * as narrow as a phone on the host screen too, and the title needs the width.
 */

import React, { useEffect, useId, useState } from 'react';
import { Play, X } from 'lucide-react';
import { videoFactList, type ShowVideoResult } from '../../utils/showVideos';
import { cn } from '../../utils/cn';
import { Button } from '../ui';
import { focusRing } from '../ui/variants';
import { VideoPreview } from './VideoPreview';

export interface VideoResultsProps {
  videos: ShowVideoResult[];
  /** The word on each row's button: what picking does here ("Add", "Pick"). */
  pickLabel: string;
  pickIcon?: React.ReactNode;
  /** The button's name for one video; it starts with `pickLabel`. */
  pickName: (video: ShowVideoResult) => string;
  onPick: (video: ShowVideoResult) => void;
  /** Whether a preview starts with its sound on: on a guest's phone, never on a host screen. */
  previewSound: boolean;
  /** Whether a preview may play the server's copy of a video YouTube will not play here. */
  previewCopies: boolean;
  /** Offers more videos under the list; left out when there are no more to ask for. */
  onMore?: () => void;
  loadingMore?: boolean;
  /** Text a size up, for a phone held in one hand. */
  roomy?: boolean;
  /** A warning of the screen's own under a video's facts, or null: on the host screen,
   *  that the venue does not take it. */
  warning?: (video: ShowVideoResult) => string | null;
  testId: string;
}

const NOT_KARAOKE = 'Not called karaoke';

export const VideoResults: React.FC<VideoResultsProps> = ({
  videos,
  pickLabel,
  pickIcon,
  pickName,
  onPick,
  previewSound,
  previewCopies,
  onMore,
  loadingMore = false,
  roomy = false,
  warning,
  testId,
}) => {
  const [previewed, setPreviewed] = useState<string | null>(null);
  const listId = useId();

  // A new search: the video being watched may not be among its results
  const shown = videos.some((video) => video.id === previewed);
  useEffect(() => {
    if (previewed && !shown) setPreviewed(null);
  }, [previewed, shown]);

  return (
    <>
      <p className="pb-2 text-sm text-theme-text-muted">
        Press a picture to watch the video before you pick it.
      </p>
      <ul data-testid={testId} className="border-t border-theme-border-subtle">
        {videos.map((video) => {
          const open = video.id === previewed;
          const previewId = `${listId}-${video.id}`;
          const facts = videoFactList(video);
          const notes = video.notes ?? [];
          const warned = warning?.(video) ?? null;
          return (
            <li key={video.id} className="border-b border-theme-border-subtle py-2">
              <div className="flex items-start gap-3">
                <div className="flex w-28 shrink-0 flex-col gap-1.5">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={open ? previewId : undefined}
                    aria-label={
                      open
                        ? `Close the preview of ${video.title}`
                        : `Preview the video ${video.title}`
                    }
                    onClick={() => setPreviewed(open ? null : video.id)}
                    className={cn(
                      'relative aspect-video w-full border bg-black',
                      open ? 'border-theme-accent' : 'border-theme-border-subtle',
                      focusRing
                    )}
                  >
                    {video.thumbnail && (
                      <img
                        src={video.thumbnail}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute bottom-0 left-0 flex h-6 w-6 items-center justify-center',
                        open
                          ? 'bg-theme-accent text-theme-accent-text'
                          : 'bg-theme-bg text-theme-text'
                      )}
                    >
                      {open ? <X className="h-4 w-4" /> : <Play className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                  <Button
                    variant="secondary"
                    className="min-h-[44px] w-full px-2"
                    leftIcon={pickIcon}
                    aria-label={pickName(video)}
                    onClick={() => onPick(video)}
                  >
                    {pickLabel}
                  </Button>
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      'break-words font-semibold leading-snug text-theme-text',
                      roomy ? 'text-base' : 'text-sm'
                    )}
                  >
                    {video.title}
                  </p>
                  {facts.length > 0 && (
                    <p
                      data-testid="video-facts"
                      className="break-words text-sm tabular-nums text-theme-text-muted"
                    >
                      {facts.map((fact, index) => (
                        // The channel may wrap; a length or a count stays in one piece
                        <React.Fragment key={fact}>
                          {index > 0 && ' · '}
                          <span className={fact === video.artist ? undefined : 'whitespace-nowrap'}>
                            {fact}
                          </span>
                        </React.Fragment>
                      ))}
                    </p>
                  )}
                  {notes.length > 0 && (
                    <p data-testid="video-notes" className="text-sm text-theme-text">
                      {notes.join(' · ')}
                    </p>
                  )}
                  {video.karaoke === false && (
                    <p className="text-sm font-semibold text-theme-warning">{NOT_KARAOKE}</p>
                  )}
                  {warned && (
                    <p
                      data-testid="video-warning"
                      className="break-words text-sm font-semibold text-theme-warning"
                    >
                      {warned}
                    </p>
                  )}
                </div>
              </div>
              {open && (
                <div id={previewId}>
                  <VideoPreview
                    key={video.id}
                    videoId={video.id}
                    title={video.title}
                    sound={previewSound}
                    copies={previewCopies}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {onMore && (
        <Button
          variant="ghost"
          className="mt-2 min-h-[44px]"
          loading={loadingMore}
          loadingLabel="Getting more videos"
          onClick={onMore}
        >
          More videos
        </Button>
      )}
    </>
  );
};
