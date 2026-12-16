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
 * picking one that it needs a copy first, or cannot play at all, and whose recording of the
 * song each follows (`recording`): a search that finds videos of more than one recording
 * ("I Will Always Love You" as Whitney Houston sang it, and as Dolly Parton did) is listed
 * recording by recording (`videoSections`).
 *
 * And it says what this studio remembers of each video (`here`): how often it was sung to
 * here, and whether a host liked or disliked it (`markShowVideo`). A liked video is listed
 * first the next time its song is searched for; a disliked one is listed last on the host
 * screen and is not shown to guests.
 */

import { apiFetch, readApiError } from '../api';
import { formatTime } from './format';
import type { ShowSource } from './showQueue';
import type { RequestBody } from '../apiSchema';

/**
 * How a video would reach the stage: YouTube's player plays it (`embed`); it does not, and
 * the server has a copy (`copied`), has to fetch one first (`copy`), or keeps none and could
 * fetch none (`never`).
 */
export type ShowVideoStage = 'embed' | 'copied' | 'copy' | 'never';

const STAGES: readonly string[] = ['embed', 'copied', 'copy', 'never'];

/** The recording of the song a video follows, as the music catalogs list it. */
export interface ShowVideoRecording {
  id: string;
  /** What a list heads its videos with: the artist, and the song where a search found
   *  more than one song. */
  label: string;
  /** How long the record is, in seconds, when the catalogs said. */
  duration: number | null;
  /** The song and who recorded it, as the catalogs name them. */
  title?: string;
  artist?: string;
}

/** A host's verdict on a video, for this studio. */
export type ShowVideoMark = 'like' | 'dislike';

/** What this studio remembers of a video. */
export interface ShowVideoHere {
  /** How often somebody has sung to it here. */
  plays: number;
  /** When last, in seconds since 1970; null when never. */
  lastPlayed: number | null;
  mark: ShowVideoMark | null;
}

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
  /** Whose recording it follows; null or absent when its title names none. */
  recording?: ShowVideoRecording | null;
  /** What this studio remembers of it; null or absent when that is nothing. */
  here?: ShowVideoHere | null;
}

/** What the server remembers of a video, as a row takes it; null when that is nothing. */
export function asHere(raw: unknown): ShowVideoHere | null {
  const value = raw as Record<string, unknown> | null;
  if (!value || typeof value !== 'object') return null;
  const plays = typeof value.plays === 'number' && value.plays > 0 ? Math.floor(value.plays) : 0;
  const mark = value.mark === 'like' || value.mark === 'dislike' ? value.mark : null;
  if (!plays && !mark) return null;
  const last = value.last_played;
  return { plays, lastPlayed: typeof last === 'number' && last > 0 ? last : null, mark };
}

function asRecording(raw: unknown): ShowVideoRecording | null {
  const value = raw as Record<string, unknown> | null;
  if (!value || typeof value.id !== 'string' || !value.id) return null;
  const label =
    typeof value.label === 'string' && value.label
      ? value.label
      : typeof value.artist === 'string'
        ? value.artist
        : '';
  if (!label) return null;
  return {
    id: value.id,
    label,
    duration: typeof value.duration === 'number' && value.duration > 0 ? value.duration : null,
    ...(typeof value.title === 'string' && value.title ? { title: value.title } : {}),
    ...(typeof value.artist === 'string' && value.artist ? { artist: value.artist } : {}),
  };
}

/** A found video as a queue entry sings it. It carries the recording it follows, when the
 *  search named one: the show's stats count every video of a recording as that song. */
/** The words to look a queued song up with again: the recording the video follows, when
 *  the search that found it named one, else the video's (or the library song's) own title. */
export function searchWordsFor(source: ShowSource): string {
  if (source.kind === 'youtube' && source.song) {
    return [source.song, source.by].filter(Boolean).join(' ');
  }
  return source.title;
}

export function videoSource(video: ShowVideoResult): ShowSource {
  const recording = video.recording;
  return {
    kind: 'youtube',
    videoId: video.id,
    title: video.title,
    artist: video.artist,
    duration: video.duration ?? null,
    thumbnail: video.thumbnail ?? null,
    ...(recording?.title ? { song: recording.title, by: recording.artist ?? '' } : {}),
  };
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
      recording: asRecording(item.recording),
      here: asHere(item.here),
    });
  }
  return videos;
}

/** What the host is told when a search could not be made and nothing says why. */
export const SEARCH_AWAY = 'The search did not answer. Try again in a moment.';

/** A search the server answered with a refusal, in the server's own words: on a night
 *  YouTube refuses the server it says so, and what still works. */
export class SearchRefused extends Error {}

/** What to say of a search that failed: the server's words where it gave some. */
export function searchProblem(error: unknown): string {
  return error instanceof SearchRefused && error.message ? error.message : SEARCH_AWAY;
}

/** What the host screen's listeners are told when a search says how copies stand. */
type CopiesListener = (failing: boolean) => void;
const copiesListeners = new Set<CopiesListener>();

/** Hears, after each search, whether YouTube is refusing this server copies of videos
 *  (`copies_failing`). Returns the way to stop listening. */
export function onCopiesFailing(listener: CopiesListener): () => void {
  copiesListeners.add(listener);
  return () => void copiesListeners.delete(listener);
}

/** The host screen's search. Rejects when the server or YouTube did not answer
 *  (`searchProblem` words it). */
export async function searchShowVideos(query: string, more = false): Promise<ShowVideoResult[]> {
  const response = await apiFetch('/api/show/videos/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, more } satisfies RequestBody<'/api/show/videos/search', 'post'>),
  });
  if (!response.ok) throw new SearchRefused(await readApiError(response, ''));
  const body: unknown = await response.json();
  const failing = (body as { copies_failing?: unknown } | null)?.copies_failing;
  if (typeof failing === 'boolean') copiesListeners.forEach((listener) => listener(failing));
  return asVideoResults(body);
}

/**
 * Likes or dislikes a video for this studio, or takes its mark off (null). Resolves to what
 * is then remembered of it; rejects when the server did not take it.
 */
export async function markShowVideo(
  video: Pick<ShowVideoResult, 'id' | 'title' | 'artist'>,
  mark: ShowVideoMark | null
): Promise<ShowVideoHere | null> {
  const response = await apiFetch(`/api/show/videos/${encodeURIComponent(video.id)}/mark`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mark, title: video.title, channel: video.artist } satisfies RequestBody<
      '/api/show/videos/{video_id}/mark',
      'put'
    >),
  });
  if (!response.ok) throw new Error('mark failed');
  return asHere(((await response.json()) as { here?: unknown } | null)?.here);
}

/** A video's `here` with another mark, as a row shows it before the server has answered. */
export function withMark(
  here: ShowVideoHere | null | undefined,
  mark: ShowVideoMark | null
): ShowVideoHere | null {
  const plays = here?.plays ?? 0;
  return plays || mark ? { plays, lastPlayed: here?.lastPlayed ?? null, mark } : null;
}

/** "28 Nov", with the year when it is not this one. */
function shortDate(seconds: number, now: Date): string {
  const day = new Date(seconds * 1000);
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    ...(day.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(day);
}

/**
 * How often a video was sung to here, for its row: "Sung here once, on 28 Nov", "Sung here 3
 * times, last on 28 Nov". Null for a video nobody has sung to here.
 */
export function sungHereNote(
  here: ShowVideoHere | null | undefined,
  now: Date = new Date()
): string | null {
  if (!here || here.plays < 1) return null;
  const when = here.lastPlayed ? shortDate(here.lastPlayed, now) : null;
  if (here.plays === 1) return when ? `Sung here once, on ${when}` : 'Sung here once';
  const times = here.plays === 2 ? 'twice' : `${here.plays} times`;
  return when ? `Sung here ${times}, last on ${when}` : `Sung here ${times}`;
}

/**
 * A host's verdict as a row says it. A host's own screen says what the mark is and does; a
 * guest is shown only a like (a disliked video is not listed for them), as the host's.
 */
export function markNote(
  here: ShowVideoHere | null | undefined,
  onHostScreen: boolean
): { text: string; stops: boolean } | null {
  if (here?.mark === 'like') {
    return { text: onHostScreen ? 'Liked here' : 'The host likes this one', stops: false };
  }
  if (here?.mark === 'dislike') {
    return { text: 'Disliked here. Guests are not shown it', stops: true };
  }
  return null;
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

/** The videos of one recording, under the name a list heads them with. */
export interface VideoSection {
  key: string;
  /** Null for the only section of a search that needs no telling apart. */
  label: string | null;
  /** How long the record is, when it is known. */
  duration: number | null;
  videos: ShowVideoResult[];
}

export const OTHER_VIDEOS = 'Other videos';

/**
 * A search's videos as a list shows them: recording by recording when they follow more than
 * one, each recording's videos together in the order its first video comes, the ones that
 * name no recording last under "Other videos". A search whose videos all follow one
 * recording, or none, is one section with no heading: there is nothing to tell apart.
 */
export function videoSections(videos: ShowVideoResult[]): VideoSection[] {
  const sections = new Map<string, VideoSection>();
  const others: ShowVideoResult[] = [];
  for (const video of videos) {
    const { recording } = video;
    if (!recording) {
      others.push(video);
      continue;
    }
    const section = sections.get(recording.id);
    if (section) section.videos.push(video);
    else {
      sections.set(recording.id, {
        key: recording.id,
        label: recording.label,
        duration: recording.duration,
        videos: [video],
      });
    }
  }
  if (sections.size < 2) return [{ key: 'all', label: null, duration: null, videos }];
  const listed = [...sections.values()];
  if (others.length > 0) {
    listed.push({ key: 'others', label: OTHER_VIDEOS, duration: null, videos: others });
  }
  return listed;
}

/** Whether YouTube's own player would play the video here; null when it has not said. */
export function embedsOnYouTube(stage: ShowVideoStage | null | undefined): boolean | null {
  return stage ? stage === 'embed' : null;
}

/** The video's own page on YouTube. */
export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}
