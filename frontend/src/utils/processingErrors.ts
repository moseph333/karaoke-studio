/**
 * Plain words for a song that failed to process. The server reports the error as the failing
 * step raised it (yt-dlp for YouTube, SoundCloud, Bandcamp, Vimeo and Internet Archive links,
 * the song lookup for Spotify, Apple Music, TIDAL and Deezer links, FFmpeg, the separation engine); this maps the common ones to what
 * happened and what to try, and anything else to a general answer. The raw message stays
 * available on the failure screen under "Technical details".
 */

import type { ProjectState } from '../types';

/** Whether a way out of a failure can work: `first` when it is the thing to do, `also` when
 * it may (later, or with luck), `no` when it would only fail the same way again. */
export type Offer = 'first' | 'also' | 'no';

export interface ErrorExplanation {
  /** What happened, in one sentence. */
  summary: string;
  /** What to try next. */
  advice: string;
  /** Whether starting the same song again can work. The failed screen leaves **Try again**
   * out where it cannot: a private video is as private the second time. */
  retry: Offer;
  /** Whether another upload of the same song can work, which **Find another upload**
   * searches for. Never for a song made from a file. */
  another: Offer;
}

// The last engine of the fallback chain (Demucs, the Fast preset) failed, or none can run
const FAST_FAILED = /^\s*demucs failed|no separation engine can run/i;

const OWN_FILE = 'download the audio yourself and add it under Local Audio File';

// The first rule that matches wins, so the specific reasons come before the general ones
// ("Video unavailable. This video is private" is a private video, not a removed one)
// Rules with `uploadAdvice` can also happen to a song made from an uploaded file; the rest
// are about a link and its download. The server keeps an upload's file, so Try again works
// for it wherever the rule's `retry` says so; where it does not, the failed screen itself
// tells the owner to upload the file again.
const RULES: {
  test: RegExp;
  retry: Offer;
  another: Offer;
  summary: string;
  advice: string;
  uploadAdvice?: string;
}[] = [
  {
    test: /interrupted by a server restart/i,
    retry: 'first',
    another: 'no',
    summary: 'The server restarted while this song was being made.',
    advice:
      'Nothing is wrong with the song. The server starts such songs again by itself; if this one did not start, try again.',
    uploadAdvice:
      'Nothing is wrong with the song, and the server kept its file. The server starts such songs again by itself; if this one did not start, try again.',
  },
  {
    test: /is a live stream/i,
    retry: 'no',
    another: 'first',
    summary: 'This link is a live stream, which has no end to download.',
    advice: 'Paste a link to a finished recording of the song.',
  },
  {
    // yt-dlp found no download it could use: YouTube changed how it hands over videos, and a
    // newer yt-dlp is needed (the server fetches one by itself once a day, or when it fails)
    test: /requested format is not available|no video formats found|only images are available/i,
    retry: 'also',
    another: 'no',
    summary: 'YouTube would not hand over this song’s audio to the server.',
    advice: `YouTube changes this now and then, and the server updates itself to keep up. Try again later, or ${OWN_FILE}.`,
  },
  {
    // A whole album longer than the server's MAX_ALBUM_MINUTES
    test: /the longest album this server downloads/i,
    retry: 'no',
    another: 'first',
    summary: 'This album is longer than this server downloads.',
    advice: `Find a video of the song you want on its own, or ${OWN_FILE}.`,
  },
  {
    // Longer than the server's MAX_SONG_MINUTES
    test: /minutes long\. the longest this server downloads/i,
    retry: 'no',
    another: 'first',
    summary: 'This recording is longer than this server downloads.',
    advice: `Pick a video of the song alone, not a concert, or ${OWN_FILE}.`,
  },
  {
    // A song picked from an album whose album was deleted meanwhile
    test: /the album (?:file )?this song came from (?:is gone|was deleted)/i,
    retry: 'no',
    another: 'no',
    summary: 'The album this song was picked from is no longer in the library.',
    advice: 'Paste the album’s link again (or upload the album again) and pick the song.',
  },
  {
    // An Internet Archive item of a whole album or concert
    test: /holds \d+ recordings/i,
    retry: 'no',
    another: 'no',
    summary: 'This link holds several recordings, such as a whole album.',
    advice: 'Open the one song you want on that site and paste its link.',
  },
  {
    // A song picked from the search, or a Spotify, Apple Music, TIDAL or Deezer link, with
    // no matching YouTube upload
    test: /could not find .* on youtube/i,
    retry: 'no',
    another: 'first',
    summary: 'No YouTube upload of this song matched its title, artist and length.',
    advice: `Search for the song again and pick one of the YouTube uploads listed under the songs, or ${OWN_FILE}.`,
  },
  {
    test: /has no song at that link|could not read the song's title/i,
    retry: 'also',
    another: 'first',
    summary: 'The streaming service did not say which song this link is.',
    advice: `Copy the song's link again, search for it by name, or ${OWN_FILE}.`,
  },
  {
    test: /\bprivate\b/i,
    retry: 'no',
    another: 'first',
    summary: 'This video is private, so the server cannot download it.',
    advice: `Pick another upload of the song, or ${OWN_FILE}.`,
  },
  {
    test: /age[- ]restrict|confirm your age|sign in to confirm|not a bot|log ?in required/i,
    retry: 'also',
    another: 'also',
    summary:
      'YouTube asked for a sign-in before handing over this video (an age limit or a bot check).',
    advice: `Try again in a while, pick another upload of the song, or ${OWN_FILE}.`,
  },
  {
    // Vimeo, for most videos, and password-protected uploads on any site
    test: /logged[- ]in|--cookies|protected by a password|--video-password/i,
    retry: 'no',
    another: 'first',
    summary: 'The site asked for a sign-in or a password before handing over this song.',
    advice: `Many Vimeo videos need one. Pick another copy of the song (YouTube, SoundCloud or Bandcamp), or ${OWN_FILE}.`,
  },
  {
    test: /\b(in|from) your (country|region)\b|geo[- ]?(restrict|block)/i,
    retry: 'no',
    another: 'first',
    summary: 'This song is blocked in the region the server is in.',
    advice: `Pick another upload of the song, or ${OWN_FILE}.`,
  },
  {
    test: /video (is )?unavailable|this (video|content) is(n['’]t| not) available|has been removed|no longer available|does not exist|account.{0,20}terminated|http error 404/i,
    retry: 'no',
    another: 'first',
    summary: 'This song is no longer available at that link.',
    advice: `Pick another upload of the song, or ${OWN_FILE}.`,
  },
  {
    // What the studio itself says when the server stops answering for a song it was
    // following (it was deleted, or the server started again without it)
    test: /server no longer has this song/i,
    retry: 'first',
    another: 'no',
    summary: 'The server no longer has this song.',
    advice: 'Go back to the library and open it again. If it is not there, add it again.',
  },
  {
    // Room is the owner's to make: on a shared server the songs are other people's
    test: /no space left|disk (is )?(almost )?full|not enough (free )?(disk )?space|out of room/i,
    retry: 'no',
    another: 'no',
    summary: 'This server is out of room.',
    advice: 'Tell the person who runs it. The song can be made once there is room again.',
    uploadAdvice: 'Tell the person who runs it.',
  },
  {
    // The presets fall back best → balanced → fast, and the error is the last engine's:
    // "Demucs failed" means Fast, the lightest, failed too, and there is nothing lighter
    test: FAST_FAILED,
    retry: 'first',
    another: 'no',
    summary: 'Separating the vocals from the music failed, also with Fast, the lightest way.',
    advice:
      'The server is short of memory or busy with other songs. Try again when they have finished. If it keeps failing, tell the person who runs the server.',
    uploadAdvice:
      'The server is short of memory or busy with other songs. Try again when they have finished. If it keeps failing, tell the person who runs the server.',
  },
  {
    test: /no separation engine|stem separation|\bdemucs\b|roformer|separation (timed out|stalled|failed)|out of memory|\bcuda\b/i,
    retry: 'first',
    another: 'no',
    summary: 'Separating the vocals from the music failed.',
    advice:
      'Try again. If it keeps failing, add the song again with Fast picked under Advanced options.',
    uploadAdvice: 'Try again: the server kept the file.',
  },
  {
    // Before the download rule: "FFmpeg timed out" is about the audio, not the network
    test: /ffmpeg|could not (read|decode)|invalid data|unsupported|not found or empty/i,
    retry: 'no',
    another: 'first',
    summary: 'The audio could not be read.',
    advice: 'Try another upload of the song, or another audio file (MP3, WAV, FLAC or M4A).',
    uploadAdvice: 'Try another audio file of the song (MP3, WAV, FLAC or M4A).',
  },
  {
    // The lookup of a song picked from the search (or a Spotify, Apple Music, TIDAL or
    // Deezer link) could not search YouTube at all, which is not "no upload matched"
    test: /youtube search failed/i,
    retry: 'first',
    another: 'no',
    summary: 'The server could not search YouTube for this song.',
    advice: `YouTube did not answer the search. Try again in a few minutes, or ${OWN_FILE}.`,
  },
  {
    // The site answered 403 to the download itself. From YouTube this is how a server is
    // turned away, by video or for a while; it was read as a network error and told
    // "usually temporary, try again in a minute"
    test: /http error 403|403:? forbidden/i,
    retry: 'also',
    another: 'also',
    summary: 'The site refused to hand over this song’s audio (it answered 403, Forbidden).',
    advice: `From YouTube this comes and goes, and the server updates itself to keep up. Try again later, pick another upload of the song, or ${OWN_FILE}.`,
  },
  {
    // The server's own deadline on a download: it trickled in, and the song was holding
    // one of the server's few places
    test: /download took longer than/i,
    retry: 'first',
    another: 'also',
    summary: 'The download was too slow, so the server stopped it.',
    advice: `The site sent the audio a little at a time. Try again in a few minutes, pick another upload of the song, or ${OWN_FILE}.`,
  },
  {
    test: /timed? ?out|connection|network|temporar|too many requests|http error (429|5\d\d)|unable to download|name resolution/i,
    retry: 'first',
    another: 'no',
    summary: 'The download did not get through.',
    advice: 'This is usually temporary. Try again in a minute.',
  },
];

const UNKNOWN: ErrorExplanation = {
  summary: 'Something went wrong while making this song.',
  advice: `Try again. If it fails the same way, pick another upload of the song or ${OWN_FILE}.`,
  retry: 'first',
  another: 'also',
};

const UNKNOWN_UPLOAD: ErrorExplanation = {
  summary: UNKNOWN.summary,
  advice:
    'Try again: the server kept the file. If it fails the same way, try another audio file (MP3, WAV, FLAC or M4A).',
  retry: 'first',
  another: 'no',
};

/** `uploaded`: the song came from a file, so nothing about links or other uploads applies. */
export function explainProcessingError(
  error?: string | null,
  { uploaded = false }: { uploaded?: boolean } = {}
): ErrorExplanation {
  const text = error ?? '';
  if (uploaded) {
    const rule = RULES.find((r) => r.uploadAdvice && r.test.test(text));
    return rule?.uploadAdvice
      ? { summary: rule.summary, advice: rule.uploadAdvice, retry: rule.retry, another: 'no' }
      : UNKNOWN_UPLOAD;
  }
  const rule = RULES.find((r) => r.test.test(text));
  return rule
    ? { summary: rule.summary, advice: rule.advice, retry: rule.retry, another: rule.another }
    : UNKNOWN;
}

const RESTART = /interrupted by a server restart/i;
const SEPARATION = RULES.find(
  (r) => r.summary === 'Separating the vocals from the music failed.'
)!.test;
const DISK = RULES.find((r) => r.summary.startsWith('This server is out of room'))!.test;

/** The song failed while its vocals were being separated from the music: the Fast preset,
 * the lightest one, is the one to try it again with (unless `fastItselfFailed`). */
export function isSeparationFailure(error?: string | null): boolean {
  const text = error ?? '';
  return !RESTART.test(text) && !DISK.test(text) && SEPARATION.test(text);
}

/** The separation failed with Fast too: a song asked for with Best falls back to Balanced
 * and then to Fast, so "try again with Fast" would only repeat what just failed. */
export function fastItselfFailed(error?: string | null): boolean {
  const text = error ?? '';
  return isSeparationFailure(text) && FAST_FAILED.test(text);
}

/** Whether the failed screen offers to upload an audio file of the song instead: for a song
 * from a file (another file of it, or the same one where the server lost it) and for a link
 * that could not be made into a song,
 * but not when the song itself was fine (a restart), its separation failed (try Fast) or the
 * disk is full (an upload would fail too). A song picked from an album is picked again. */
export function offersUpload(project: Pick<ProjectState, 'id' | 'album_track' | 'error'>): boolean {
  if (project.album_track) return false;
  const text = project.error ?? '';
  // Another upload would be refused for room as well
  if (isUploadedSong(project)) return !DISK.test(text);
  return !RESTART.test(text) && !SEPARATION.test(text) && !DISK.test(text);
}

/** Songs made from an uploaded file: started again from the file the server kept
 * (`POST …/retry-upload`), where a linked song is started again from its link. */
export function isUploadedSong(project: Pick<ProjectState, 'id' | 'album_track'>): boolean {
  // A song picked from an uploaded album is cut out of the album again, not uploaded again
  return project.id.startsWith('local_') && !project.album_track;
}

/** What "Try again" sends to start a linked song again: its link, kept from the start, else
 * its YouTube video id (songs from before links were kept). Another site's track id cannot
 * be downloaded from, so it is never sent. */
export function retryInput(project: Pick<ProjectState, 'id' | 'track_id' | 'url'>): string {
  return project.url || project.track_id || project.id;
}

/** The words **Find another upload** searches for: the failed song's title and artist. A
 * song that never got a name has none, and a placeholder name finds nothing. */
export function uploadSearchWords(project: Pick<ProjectState, 'title' | 'artist'>): string | null {
  const title = (project.title ?? '').trim();
  if (!title || /^Track \S+$/.test(title)) return null;
  const artist = (project.artist ?? '').trim();
  return [title, artist === 'Unknown Artist' ? '' : artist].filter(Boolean).join(' ');
}
