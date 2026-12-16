/**
 * What the server knows of a show's queued YouTube videos (`GET /api/show/videos/{id}`):
 * whether YouTube's embedded player will play each one, and where the server's own copy of
 * it stands.
 *
 * A video is asked about when it joins the queue. One whose uploader does not allow
 * embedding is fetched at once (`POST …/fetch`), so its copy is ready by the time its singer
 * is called; a video being fetched is asked about again every two seconds.
 *
 * A copy the server would not start (a full disk, an update, a request that never arrived)
 * is a copy that failed, said in a host's words: the screen must never say a copy is on its
 * way when nothing is fetching one. It is asked for again when the queue next changes, and
 * a copy the server has forgotten (its jobs are in memory, so a restart loses them) is
 * asked for again at once.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { onCopiesFailing } from '../utils/showVideos';

export interface ShowVideoInfo {
  embeddable: boolean | null;
  title?: string | null;
  channel?: string | null;
  status: 'none' | 'fetching' | 'ready' | 'failed';
  progress: number;
  /** The server's copy, once `status` is `ready`. */
  url: string | null;
  error: string | null;
  /** Whether this server keeps copies at all. */
  downloads: boolean;
  /** YouTube has refused this server copy after copy (the server's `youtube_health`). */
  copies_failing?: boolean;
  /** What this studio remembers of the video, as the server says it (`utils/showVideos`'s
   *  `asHere` reads it). */
  here?: unknown;
}

const POLL_MS = 2000;

/** What stands between a queued video and the stage, in a few words; null when nothing does. */
export function videoNote(info: ShowVideoInfo | undefined): string | null {
  if (!info || info.embeddable !== false) return null;
  if (info.status === 'ready') return 'Plays from a copy';
  if (info.status === 'fetching') return `Fetching a copy, ${Math.round(info.progress)}%`;
  if (info.status === 'failed') return 'Cannot be played. Pick another video';
  return info.downloads ? 'Fetching a copy' : 'Only plays on YouTube itself. Pick another video';
}

function isVideoInfo(value: unknown): value is ShowVideoInfo {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ShowVideoInfo).status === 'string'
  );
}

/** The server's answer about a video, or the status it refused with (null: no answer). */
type Answer = { info: ShowVideoInfo } | { info: null; refused: number | null };

async function ask(videoId: string, fetchCopy: boolean): Promise<Answer> {
  try {
    const path = `/api/show/videos/${encodeURIComponent(videoId)}`;
    const response = await apiFetch(fetchCopy ? `${path}/fetch` : path, {
      method: fetchCopy ? 'POST' : 'GET',
    });
    if (!response.ok) return { info: null, refused: response.status };
    const body: unknown = await response.json();
    return isVideoInfo(body) ? { info: body } : { info: null, refused: null };
  } catch {
    return { info: null, refused: null };
  }
}

async function request(videoId: string, fetchCopy: boolean): Promise<ShowVideoInfo | null> {
  return (await ask(videoId, fetchCopy)).info;
}

/** A server that keeps no copies says so in its answer about the video (`downloads`). */
const NO_COPIES_KEPT = 409;

/**
 * What a host is told when the server would not start a copy. Its own words are not passed
 * on: a full disk's tell the reader to delete songs, which is the owner's to do, not a
 * host's with a singer at the microphone.
 */
export function copyRefusal(status: number | null): string {
  if (status === 507) {
    return 'This server is out of room, so it cannot keep a copy of this video. Pick a video that needs no copy or a library song, and tell the person who runs the server.';
  }
  if (status === 503) {
    return 'The server is being updated and takes no new copies for a few minutes. Try again, or pick another video.';
  }
  return 'The server did not take the request for a copy of this video. Try again, or pick another video.';
}

/** Reads what the server says of one video (also used for a pasted link's title). */
export function fetchShowVideo(videoId: string): Promise<ShowVideoInfo | null> {
  return request(videoId, false);
}

/** Asks the server to keep a copy of one video, and reads where that copy stands (a preview
 *  of a video YouTube will not play here). */
export function fetchShowVideoCopy(videoId: string): Promise<ShowVideoInfo | null> {
  return request(videoId, true);
}

/** How often a copy being fetched is asked about. */
export const COPY_POLL_MS = POLL_MS;

export interface UseShowVideos {
  videos: Record<string, ShowVideoInfo>;
  /** Asks the server to keep a copy of the video (a video found blocked while playing). */
  fetchCopy: (videoId: string) => void;
  /** YouTube is refusing this server copies tonight, as the latest answer about a video or
   *  the latest search said: one line for the host, in place of a failure per singer. */
  copiesFailing: boolean;
}

export function useShowVideos(videoIds: string[]): UseShowVideos {
  const [videos, setVideos] = useState<Record<string, ShowVideoInfo>>({});
  const asked = useRef(new Set<string>());
  // Videos whose copy the server would not start: asked for again when the queue changes
  const refused = useRef(new Set<string>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const [copiesFailing, setCopiesFailing] = useState(false);
  // A search says how copies stand too, before anything is queued
  useEffect(() => onCopiesFailing(setCopiesFailing), []);

  const merge = useCallback((videoId: string, info: ShowVideoInfo | null) => {
    if (!info || !alive.current) return;
    if (typeof info.copies_failing === 'boolean') setCopiesFailing(info.copies_failing);
    setVideos((all) => {
      // A fetch's answer does not ask YouTube again: keep what is known of the video
      const known = all[videoId];
      return {
        ...all,
        [videoId]: {
          ...info,
          embeddable: info.embeddable ?? known?.embeddable ?? null,
          title: info.title ?? known?.title ?? null,
          channel: info.channel ?? known?.channel ?? null,
        },
      };
    });
  }, []);

  const fetchCopy = useCallback(
    (videoId: string) => {
      void ask(videoId, true).then((answer) => {
        if (answer.info) {
          refused.current.delete(videoId);
          merge(videoId, answer.info);
          return;
        }
        if (answer.refused === NO_COPIES_KEPT || !alive.current) return;
        refused.current.add(videoId);
        const error = copyRefusal(answer.refused);
        setVideos((all) => {
          const known: ShowVideoInfo | undefined = all[videoId];
          const failed: ShowVideoInfo = {
            ...(known ?? { embeddable: null, url: null, downloads: true }),
            status: 'failed',
            progress: 0,
            error,
          };
          return { ...all, [videoId]: failed };
        });
      });
    },
    [merge]
  );

  // A video joining the queue: ask about it once, and fetch it if it cannot be embedded
  const key = videoIds.join(' ');
  useEffect(() => {
    for (const videoId of key ? key.split(' ') : []) {
      if (refused.current.has(videoId)) {
        // Still wanted, and the server may take the request now
        fetchCopy(videoId);
        continue;
      }
      if (asked.current.has(videoId)) continue;
      asked.current.add(videoId);
      void request(videoId, false).then((info) => {
        if (!info) {
          // Not answered (the server was away): ask again when the queue next changes
          asked.current.delete(videoId);
          return;
        }
        merge(videoId, info);
        if (info.embeddable === false && info.downloads && info.status === 'none') {
          fetchCopy(videoId);
        }
      });
    }
  }, [key, merge, fetchCopy]);

  // Videos being fetched: follow them until they are ready or have failed. Only those
  // still in the queue: one whose singer has sung or been cleared is nobody's to wait for
  const queued = new Set(key ? key.split(' ') : []);
  const fetching = Object.keys(videos)
    .filter((videoId) => queued.has(videoId) && videos[videoId].status === 'fetching')
    .join(' ');
  useEffect(() => {
    if (!fetching) return;
    const timer = setInterval(() => {
      for (const videoId of fetching.split(' ')) {
        void request(videoId, false).then((info) => {
          // The server knows of no copy any more (it restarted): ask for it again
          if (info?.status === 'none' && info.downloads) fetchCopy(videoId);
          else merge(videoId, info);
        });
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [fetching, merge, fetchCopy]);

  return { videos, fetchCopy, copiesFailing };
}
