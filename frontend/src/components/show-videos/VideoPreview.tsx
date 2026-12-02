/**
 * A karaoke video played where it was found, before it is picked: under its row in a show's
 * search, on the host screen and on a guest's phone.
 *
 * It is the video itself in YouTube's player, with the player's own controls, so it can be
 * moved to the first verse to see how the lyrics are shown and which recording it follows.
 * On a host screen it starts without sound (`sound` off): that computer's sound is the
 * room's, and a singer may be on stage. Nothing here reaches the stage window.
 *
 * Some uploaders do not let their videos play outside youtube.com. A host screen (`copies`)
 * then plays the server's copy, fetching one first if there is none: the same copy the stage
 * would play, so a preview of a video that is then picked costs nothing twice. A guest's
 * phone has no such copy and is given the video's page on YouTube instead.
 */

import React, { useEffect, useRef, useState } from 'react';
import { COPY_POLL_MS, fetchShowVideo, fetchShowVideoCopy } from '../../hooks/useShowVideos';
import type { ShowVideoInfo } from '../../hooks/useShowVideos';
import { youtubeWatchUrl } from '../../utils/showVideos';
import { loadYouTubeApi, type YouTubePlayer } from '../../utils/youtube';
import { cn } from '../../utils/cn';
import { Spinner } from '../ui';
import { focusRing } from '../ui/variants';

export interface VideoPreviewProps {
  videoId: string;
  title: string;
  /** Whether it starts with its sound on. Off on a host screen. */
  sound: boolean;
  /** Whether the server's copy may be played, and fetched, where YouTube will not play the
   *  video here: a host screen's. */
  copies: boolean;
  /** What the search said of YouTube's player and this video: false when it will not play
   *  it outside youtube.com, so a phone is given the video's page at once. A host screen
   *  asks the server itself, which knows of copies too. */
  embeds?: boolean | null;
}

type Source =
  /** Asking the server what it knows of the video (a host screen). */
  | { kind: 'asking' }
  | { kind: 'youtube' }
  | { kind: 'fetching'; progress: number }
  | { kind: 'file'; url: string }
  /** It plays on youtube.com alone, and there is no copy to play instead. */
  | { kind: 'blocked' }
  | { kind: 'failed'; error: string | null };

const frame = 'relative aspect-video w-full overflow-hidden bg-black';
const link = cn(
  'inline-flex min-h-[44px] items-center font-semibold text-theme-text underline underline-offset-4 mouse:min-h-[32px]',
  focusRing
);

/** YouTube's own player, with its controls. Calls `onFailed` when it will not play. */
const YouTubePreview: React.FC<{ videoId: string; sound: boolean; onFailed: () => void }> = ({
  videoId,
  sound,
  onFailed,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const failed = useRef(onFailed);
  failed.current = onFailed;

  useEffect(() => {
    let cancelled = false;
    let player: YouTubePlayer | null = null;
    // The API replaces the element it is given, so it gets one React does not manage
    const slot = document.createElement('div');
    mountRef.current?.appendChild(slot);

    loadYouTubeApi().then(
      (api) => {
        if (cancelled) return;
        player = new api.Player(slot, {
          videoId,
          width: '100%',
          height: '100%',
          host: 'https://www.youtube.com',
          playerVars: {
            autoplay: 1,
            controls: 1,
            rel: 0,
            iv_load_policy: 3,
            playsinline: 1,
            origin: window.location.origin,
            // Silent from its first frame, and by the player variable alone: YouTube keeps
            // a mute asked for through the API for the next player it makes
            ...(sound ? {} : { mute: 1 }),
          },
          events: {
            onError: () => {
              if (!cancelled) failed.current();
            },
          },
        });
      },
      () => {
        if (!cancelled) failed.current();
      }
    );

    return () => {
      cancelled = true;
      try {
        player?.destroy();
      } catch {
        // The player's frame is already gone
      }
      slot.remove();
    };
  }, [videoId, sound]);

  return (
    <div
      ref={mountRef}
      data-testid="video-preview-youtube"
      data-video={videoId}
      className={cn(frame, '[&>iframe]:h-full [&>iframe]:w-full')}
    />
  );
};

export const VideoPreview: React.FC<VideoPreviewProps> = ({
  videoId,
  title,
  sound,
  copies,
  embeds = null,
}) => {
  const [source, setSource] = useState<Source>(
    copies ? { kind: 'asking' } : { kind: embeds === false ? 'blocked' : 'youtube' }
  );
  // Goes up to have the server's copy played (and fetched, if there is none)
  const [wantsCopy, setWantsCopy] = useState(0);
  // Whether the server keeps copies at all, once it has said
  const keepsCopies = useRef(true);

  // A host screen asks first: a copy that is already there plays at once, and a video
  // YouTube will not embed is not tried in its player
  useEffect(() => {
    if (!copies) {
      setSource({ kind: embeds === false ? 'blocked' : 'youtube' });
      return;
    }
    let cancelled = false;
    setSource({ kind: 'asking' });
    void fetchShowVideo(videoId).then((info) => {
      if (cancelled) return;
      if (info) keepsCopies.current = info.downloads;
      if (info?.status === 'ready' && info.url) setSource({ kind: 'file', url: info.url });
      else if (info?.embeddable !== false) setSource({ kind: 'youtube' });
      else if (info.downloads) setWantsCopy((n) => n + 1);
      else setSource({ kind: 'blocked' });
    });
    return () => {
      cancelled = true;
    };
  }, [videoId, copies, embeds]);

  // The server's copy: asked for, then followed until it is there or has failed
  useEffect(() => {
    if (!wantsCopy) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const take = (info: ShowVideoInfo | null) => {
      if (cancelled) return;
      if (!info) {
        setSource({ kind: 'failed', error: null });
      } else if (info.status === 'ready' && info.url) {
        setSource({ kind: 'file', url: info.url });
      } else if (info.status === 'fetching') {
        setSource({ kind: 'fetching', progress: info.progress });
        timer = setTimeout(() => void fetchShowVideo(videoId).then(take), COPY_POLL_MS);
      } else if (info.status === 'failed') {
        setSource({ kind: 'failed', error: info.error });
      } else {
        // No copy and none on its way: this server keeps none
        setSource({ kind: 'blocked' });
      }
    };
    setSource({ kind: 'fetching', progress: 0 });
    void fetchShowVideoCopy(videoId).then(take);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [wantsCopy, videoId]);

  const onYouTubeFailed = () => {
    if (copies && keepsCopies.current) setWantsCopy((n) => n + 1);
    else setSource({ kind: 'blocked' });
  };

  const onYouTube = (
    <a href={youtubeWatchUrl(videoId)} target="_blank" rel="noopener noreferrer" className={link}>
      Watch it on YouTube
    </a>
  );

  return (
    <div
      role="group"
      aria-label={`Preview of ${title}`}
      data-testid="video-preview"
      className="flex flex-col gap-2 pt-2"
    >
      {source.kind === 'youtube' && (
        <YouTubePreview videoId={videoId} sound={sound} onFailed={onYouTubeFailed} />
      )}
      {source.kind === 'file' && (
        <video
          data-testid="video-preview-file"
          src={source.url}
          controls
          autoPlay
          playsInline
          muted={!sound}
          onError={() => setSource({ kind: 'failed', error: null })}
          className={cn(frame, 'object-contain')}
        />
      )}
      {(source.kind === 'asking' || source.kind === 'fetching') && (
        <div className={cn(frame, 'flex items-center justify-center')}>
          <p role="status" className="flex items-center gap-2 px-3 text-sm text-theme-text">
            <Spinner />
            {source.kind === 'asking'
              ? 'Getting the video'
              : `Fetching a copy to play here, ${Math.round(source.progress)}%`}
          </p>
        </div>
      )}

      {(source.kind === 'youtube' || source.kind === 'file') && !sound && (
        <p className="text-sm text-theme-text-muted">
          It starts without sound, so the room hears nothing.
        </p>
      )}
      {source.kind === 'fetching' && (
        <p className="text-sm text-theme-text-muted">
          YouTube plays this video on its own site only, so the stage would play a copy as well.
        </p>
      )}
      {source.kind === 'blocked' && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 text-sm text-theme-text">
          <p className="min-w-0 flex-1 basis-48">
            {copies
              ? 'YouTube plays this video on its own site only, so it cannot play on the stage. Pick another.'
              : 'YouTube plays this video on its own site only.'}
          </p>
          {onYouTube}
        </div>
      )}
      {source.kind === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 text-sm text-theme-text">
          <p className="min-w-0 flex-1 basis-48">
            {source.error ?? 'This video could not be played here.'}
          </p>
          {onYouTube}
        </div>
      )}
    </div>
  );
};
