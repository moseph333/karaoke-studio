/**
 * The host's verdict on the karaoke video that is on stage: a like or a dislike, for the
 * next time its song is asked for.
 *
 * A host knows what a video is worth while somebody sings to it, not while searching for
 * it, so the two buttons a search row has are here too, under the song on stage. A liked
 * video is listed first in a search from then on; a disliked one is listed last on the host
 * screen and is not shown to guests. It says what the studio remembers of the video once the
 * server has answered, and works without that.
 */

import React, { useEffect, useState } from 'react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { fetchShowVideo } from '../../hooks/useShowVideos';
import {
  asHere,
  markNote,
  markShowVideo,
  withMark,
  type ShowVideoHere,
  type ShowVideoMark,
} from '../../utils/showVideos';
import { cn } from '../../utils/cn';
import { IconButton } from '../ui';

export interface ShowVideoVerdictProps {
  videoId: string;
  title: string;
  channel: string;
}

export const ShowVideoVerdict: React.FC<ShowVideoVerdictProps> = ({ videoId, title, channel }) => {
  const [here, setHere] = useState<ShowVideoHere | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let wanted = true;
    setHere(null);
    setFailed(false);
    void fetchShowVideo(videoId).then((info) => {
      if (wanted) setHere((marked) => marked ?? asHere(info?.here));
    });
    return () => {
      wanted = false;
    };
  }, [videoId]);

  const mark = here?.mark ?? null;
  const set = async (next: ShowVideoMark | null) => {
    const before = here;
    setHere(withMark(before, next));
    setFailed(false);
    try {
      setHere(await markShowVideo({ id: videoId, title, artist: channel }, next));
    } catch {
      setHere(before);
      setFailed(true);
    }
  };
  const verdict = markNote(here, true);

  return (
    <div data-testid="show-video-verdict" className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="text-sm text-theme-text-muted">This video</p>
      <div className="flex gap-2">
        <IconButton
          size="sm"
          icon={<ThumbsUp className="h-4 w-4" aria-hidden="true" />}
          label="Like this video"
          tooltip="Like it: listed first here from now on"
          pressed={mark === 'like'}
          onClick={() => void set(mark === 'like' ? null : 'like')}
        />
        <IconButton
          size="sm"
          icon={<ThumbsDown className="h-4 w-4" aria-hidden="true" />}
          label="Dislike this video"
          tooltip="Dislike it: listed last here, and not shown to guests"
          pressed={mark === 'dislike'}
          onClick={() => void set(mark === 'dislike' ? null : 'dislike')}
        />
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-theme-danger">
          That could not be saved. Try again in a moment.
        </p>
      ) : (
        verdict && (
          <p
            className={cn(
              'text-sm font-semibold',
              verdict.stops ? 'text-theme-warning' : 'text-theme-text'
            )}
          >
            {verdict.text}
          </p>
        )
      )}
    </div>
  );
};
