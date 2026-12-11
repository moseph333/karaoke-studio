/**
 * A karaoke video played where it was found, before it is picked: under its row in a show's
 * search, on the host screen and on a guest's phone.
 *
 * It is the video itself in YouTube's player, so it can be moved to the first verse to see
 * how the lyrics are shown and which recording it follows. On a host screen it has no sound
 * (`sound` off): that computer's sound is the room's, and a singer may be on stage. YouTube's
 * own controls would let a click turn the sound on, so there the player is a picture that
 * takes no press, moved with a slider and a pause button of this page's, and the server's
 * copy is muted again whenever its own controls unmute it. A guest's phone keeps the
 * player's controls and its sound. Nothing here reaches the stage window.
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
import { formatTime } from '../../utils/format';
import { YT_STATE, loadYouTubeApi, type YouTubePlayer } from '../../utils/youtube';
import { cn } from '../../utils/cn';
import { Button, Slider, Spinner } from '../ui';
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

/** How often a silent preview is asked where it is, for the slider under it. */
const PLACE_POLL_MS = 500;

/** Where a silent preview is, as its own controls show it. */
interface PreviewPlace {
  time: number;
  duration: number;
  playing: boolean;
}

/** Where the player says it is; nothing when its frame is already gone. */
function placeOf(player: YouTubePlayer, last: PreviewPlace | null): PreviewPlace | null {
  try {
    return {
      time: player.getCurrentTime() || 0,
      duration: player.getDuration() || last?.duration || 0,
      playing: player.getPlayerState() === YT_STATE.playing,
    };
  } catch {
    return last;
  }
}

/**
 * YouTube's player. With sound it has YouTube's controls; without, it has none and takes no
 * press, and is moved from the controls under it. Calls `onFailed` when it will not play.
 */
const YouTubePreview: React.FC<{ videoId: string; sound: boolean; onFailed: () => void }> = ({
  videoId,
  sound,
  onFailed,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const failed = useRef(onFailed);
  failed.current = onFailed;
  const playerRef = useRef<YouTubePlayer | null>(null);
  const [place, setPlace] = useState<PreviewPlace | null>(null);

  useEffect(() => {
    let cancelled = false;
    let player: YouTubePlayer | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    const read = (from: YouTubePlayer) => setPlace((last) => placeOf(from, last));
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
            rel: 0,
            iv_load_policy: 3,
            playsinline: 1,
            origin: window.location.origin,
            // Silent from its first frame, and by the player variable alone: YouTube keeps
            // a mute asked for through the API for the next player it makes. Its controls
            // and its keys (M) would turn the sound on, into the room: it has neither
            ...(sound ? { controls: 1 } : { controls: 0, disablekb: 1, mute: 1 }),
          },
          events: {
            onReady: ({ target }) => {
              if (cancelled || sound) return;
              playerRef.current = target;
              read(target);
              poll = setInterval(() => read(target), PLACE_POLL_MS);
            },
            onStateChange: ({ target }) => {
              if (!cancelled && !sound) read(target);
            },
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
      if (poll) clearInterval(poll);
      playerRef.current = null;
      setPlace(null);
      try {
        player?.destroy();
      } catch {
        // The player's frame is already gone
      }
      slot.remove();
    };
  }, [videoId, sound]);

  // Without sound it is a picture: no click or key reaches YouTube's player
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    if (sound) mount.removeAttribute('inert');
    else mount.setAttribute('inert', '');
  }, [sound]);

  const act = (what: (player: YouTubePlayer) => void) => {
    const player = playerRef.current;
    if (!player) return;
    try {
      what(player);
    } catch {
      // The player's frame is already gone
    }
    setPlace((last) => placeOf(player, last));
  };

  return (
    <>
      <div
        ref={mountRef}
        data-testid="video-preview-youtube"
        data-video={videoId}
        aria-hidden={sound ? undefined : true}
        className={cn(frame, '[&>iframe]:h-full [&>iframe]:w-full')}
      />
      {!sound && place && place.duration > 0 && (
        <div className="flex items-center gap-3" data-testid="video-preview-controls">
          <Button
            variant="secondary"
            size="sm"
            className="min-h-[44px] shrink-0"
            onClick={() =>
              act((player) => (place.playing ? player.pauseVideo() : player.playVideo()))
            }
          >
            {place.playing ? 'Pause the preview' : 'Play the preview'}
          </Button>
          <Slider
            label="Preview position"
            className="min-w-0 flex-1"
            min={0}
            max={Math.max(1, Math.floor(place.duration))}
            step={1}
            value={Math.min(Math.floor(place.time), Math.floor(place.duration))}
            valueText={formatTime}
            onChange={(time) => {
              setPlace({ ...place, time });
              act((player) => player.seekTo(time, true));
            }}
          />
        </div>
      )}
    </>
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
          // The file's own controls can unmute it: on a host screen it is muted again
          onVolumeChange={(event) => {
            if (!sound && !event.currentTarget.muted) event.currentTarget.muted = true;
          }}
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
          It plays without sound, so the room hears nothing.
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
