/**
 * The karaoke videos a show's search found, as the host screen's Add a singer and a guest's
 * phone list them: one list for both, so both tell the versions of a song apart the same way.
 *
 * A song has a dozen uploads that are not the same thing to sing to. Each row therefore
 * shows its whole title (the version is usually the end of it), its channel, its length and
 * how often it has been watched, what its title says about the version ("Lower key",
 * "Piano", "One part of a duet"), and a warning on one that is not called karaoke at all.
 * A video that will not simply play says that too: on the host screen that a copy has to be
 * fetched first, on both that it cannot play here.
 * Where a search finds videos of more than one recording of the song, they are listed under
 * the artist of each, with how long that record is (`videoSections`).
 * A row also says what this studio remembers of its video: how often it was sung to here,
 * and a host's like or dislike of it, which the host screen sets with the two buttons under
 * the row's text (`onMark`).
 * The host screen adds a warning of its own to a video the venue does not take (`warning`).
 * Pressing a row's picture plays the video under the row (`VideoPreview`), one at a time.
 *
 * The button that picks a video sits under its picture, not beside its title: the list is
 * as narrow as a phone on the host screen too, and the title needs the width.
 */

import React, { useEffect, useId, useMemo, useState } from 'react';
import { Play, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { formatTime } from '../../utils/format';
import {
  embedsOnYouTube,
  markNote,
  stageNote,
  sungHereNote,
  videoFactList,
  videoSections,
  type ShowVideoMark,
  type ShowVideoResult,
} from '../../utils/showVideos';
import { cn } from '../../utils/cn';
import { Button, IconButton } from '../ui';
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
  /**
   * Which screen lists them. On the `host` screen a preview is silent (that computer's sound
   * is the room's) and may play the server's copy of a video YouTube will not play there,
   * and a row says when a copy has to be fetched first. On a guest's `phone` a preview has
   * its sound and asks the server for nothing.
   */
  screen: 'host' | 'phone';
  /**
   * Likes or dislikes a video for this studio, or takes its mark off (null): the host
   * screen's. Without it a row has no buttons for it, as on a guest's phone.
   */
  onMark?: (video: ShowVideoResult, mark: ShowVideoMark | null) => void;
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
  screen,
  onMark,
  onMore,
  loadingMore = false,
  roomy = false,
  warning,
  testId,
}) => {
  const [previewed, setPreviewed] = useState<string | null>(null);
  const listId = useId();
  const onHostScreen = screen === 'host';
  // One list, its headings among its rows: a row then stays the same row when more videos
  // put it under a heading, and a video playing in it plays on
  const rows = useMemo(
    () =>
      videoSections(videos).flatMap((section) => [
        ...(section.label ? [{ heading: section }] : []),
        ...section.videos.map((video) => ({ video })),
      ]),
    [videos]
  );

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
        {rows.map((row) => {
          if ('heading' in row) {
            const { heading } = row;
            return (
              <li
                key={`of ${heading.key}`}
                data-testid="video-recording"
                className="flex flex-wrap items-baseline gap-x-3 border-b border-theme-border-subtle pb-1 pt-6 first:pt-2"
              >
                <h3 className="ks-display text-[22px] font-black text-theme-text">
                  {heading.label}
                </h3>
                {heading.duration && (
                  <p className="text-sm tabular-nums text-theme-text-muted">
                    The record is {formatTime(heading.duration)} long
                  </p>
                )}
              </li>
            );
          }
          const { video } = row;
          const open = video.id === previewed;
          const previewId = `${listId}-${video.id}`;
          const facts = videoFactList(video);
          const notes = video.notes ?? [];
          const onStage = stageNote(video.stage, onHostScreen);
          const sungHere = sungHereNote(video.here);
          const verdict = markNote(video.here, onHostScreen);
          const mark = video.here?.mark ?? null;
          const warned = warning?.(video) ?? null;
          return (
            <li
              key={video.id}
              data-video={video.id}
              className="border-b border-theme-border-subtle py-2"
            >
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
                  {onStage && (
                    <p
                      data-testid="video-stage"
                      className={cn(
                        'text-sm',
                        onStage.stops ? 'font-semibold text-theme-warning' : 'text-theme-text-muted'
                      )}
                    >
                      {onStage.text}
                    </p>
                  )}
                  {(verdict || sungHere) && (
                    <p data-testid="video-here" className="text-sm text-theme-text">
                      {verdict && (
                        <span
                          className={cn(
                            'font-semibold',
                            verdict.stops ? 'text-theme-warning' : 'text-theme-text'
                          )}
                        >
                          {verdict.text}
                        </span>
                      )}
                      {verdict && sungHere && ' · '}
                      {sungHere}
                    </p>
                  )}
                  {onMark && (
                    <div className="mt-1 flex gap-2">
                      <IconButton
                        size="sm"
                        icon={<ThumbsUp className="h-4 w-4" aria-hidden="true" />}
                        label={`Like the video ${video.title}`}
                        tooltip="Like it: listed first here from now on"
                        pressed={mark === 'like'}
                        onClick={() => onMark(video, mark === 'like' ? null : 'like')}
                      />
                      <IconButton
                        size="sm"
                        icon={<ThumbsDown className="h-4 w-4" aria-hidden="true" />}
                        label={`Dislike the video ${video.title}`}
                        tooltip="Dislike it: listed last here, and not shown to guests"
                        pressed={mark === 'dislike'}
                        onClick={() => onMark(video, mark === 'dislike' ? null : 'dislike')}
                      />
                    </div>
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
                    sound={!onHostScreen}
                    copies={onHostScreen}
                    embeds={embedsOnYouTube(video.stage)}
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
