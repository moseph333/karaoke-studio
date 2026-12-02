/**
 * The karaoke videos a show's search lists (`POST /api/show/videos/search` for the host
 * screen, `POST /api/show/search` for a guest's phone, which answer the same thing): what
 * is known of each upload, so the versions of one song can be told apart before one is
 * picked.
 *
 * The server reads what a title says about the version (`notes`: "Lower key", "Piano", "One
 * part of a duet") and whether the title or the channel calls the video karaoke at all; a
 * search for a song still finds the record and its lyric videos, and those are listed last.
 * It also says how each video would reach the stage (`stage`), so a host knows before
 * picking one that it needs a copy first, or cannot play at all.
 */

import { apiFetch } from '../api';
import { formatTime } from './format';

/**
 * How a video would reach the stage: YouTube's player plays it (`embed`); it does not, and
 * the server has a copy (`copied`), has to fetch one first (`copy`), or keeps none and could
 * fetch none (`never`).
 */
export type ShowVideoStage = 'embed' | 'copied' | 'copy' | 'never';

const STAGES: readonly string[] = ['embed', 'copied', 'copy', 'never'];

export interface ShowVideoResult {
  id: string;
  title: string;
  /** The channel; "" when YouTube did not name it. */
  artist: string;
  duration?: number | null;
  thumbnail?: string | null;
  /** How often it has been watched, when YouTube said. */
  views?: number | null;
  /** Whether its title or channel calls it a karaoke video. Only `false` is said. */
  karaoke?: boolean;
  /** What its title says about the version, in a few words each. */
  notes?: string[];
  /** How it would reach the stage; null or absent when YouTube did not say. */
  stage?: ShowVideoStage | null;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** A search's answer as a list of videos; anything else in it is dropped. */
export function asVideoResults(raw: unknown): ShowVideoResult[] {
  const results = (raw as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];
  const videos: ShowVideoResult[] = [];
  for (const item of results as Array<Record<string, unknown> | null>) {
    if (!item || typeof item.id !== 'string' || !VIDEO_ID.test(item.id)) continue;
    if (typeof item.title !== 'string' || !item.title) continue;
    videos.push({
      id: item.id,
      title: item.title,
      artist: typeof item.artist === 'string' ? item.artist : '',
      duration: typeof item.duration === 'number' ? item.duration : null,
      thumbnail: typeof item.thumbnail === 'string' ? item.thumbnail : null,
      views: typeof item.views === 'number' ? item.views : null,
      karaoke: item.karaoke !== false,
      notes: Array.isArray(item.notes)
        ? item.notes.filter((note): note is string => typeof note === 'string' && note !== '')
        : [],
      stage:
        typeof item.stage === 'string' && STAGES.includes(item.stage)
          ? (item.stage as ShowVideoStage)
          : null,
    });
  }
  return videos;
}

/** The host screen's search. Rejects when the server or YouTube did not answer. */
export async function searchShowVideos(query: string, more = false): Promise<ShowVideoResult[]> {
  const response = await apiFetch('/api/show/videos/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, more }),
  });
  if (!response.ok) throw new Error('search failed');
  return asVideoResults(await response.json());
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** "49.6M views", "1 view". */
export function formatViews(views: number): string {
  return `${compact.format(views)} ${views === 1 ? 'view' : 'views'}`;
}

/** What is known of an upload beside its title, one fact each: its channel, its length, how
 *  often it has been watched. The channel and the length are how two uploads of one song
 *  differ most. */
export function videoFactList(video: ShowVideoResult): string[] {
  return [
    video.artist,
    video.duration ? formatTime(video.duration) : '',
    typeof video.views === 'number' ? formatViews(video.views) : '',
  ].filter(Boolean);
}

/** The same facts as one line: "Sing King · 4:16 · 49.6M views". */
export function videoFacts(video: ShowVideoResult): string {
  return videoFactList(video).join(' · ');
}

/**
 * What stands between a video and the stage, for its row to say; null when nothing does, or
 * nothing is known. Only the exceptions are said: a video that plays at once, from YouTube
 * or from a copy the server has, says nothing. That a copy has to be fetched first is the
 * host's business (it is fetched when the video is queued); that a video cannot play here
 * is a guest's too.
 */
export function stageNote(
  stage: ShowVideoStage | null | undefined,
  onHostScreen: boolean
): { text: string; stops: boolean } | null {
  if (stage === 'never') return { text: 'Cannot play here', stops: true };
  if (stage === 'copy' && onHostScreen) return { text: 'Needs a copy first', stops: false };
  return null;
}

/** Whether YouTube's own player would play the video here; null when it has not said. */
export function embedsOnYouTube(stage: ShowVideoStage | null | undefined): boolean | null {
  return stage ? stage === 'embed' : null;
}

/** The video's own page on YouTube. */
export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}
