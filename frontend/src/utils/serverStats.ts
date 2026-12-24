/**
 * The owner's numbers as the server counts them (`GET /api/admin/stats`,
 * `services/server_stats.py`): what the library holds, what the server made day by day, how
 * long the cloud machines ran, where the disk went, and what every room's shows have sung.
 */

import type { ShowStats } from './showStats';
import { parseShowStats } from './showStats';

export interface LibraryStats {
  songs: number;
  making: number;
  failed: number;
  albums: number;
  music_seconds: number;
  added_7_days: number;
  added_30_days: number;
  with_video: number;
  favourites: number;
  by_preset: Array<{ preset: string; songs: number }>;
  by_source: Array<{ source: string; songs: number }>;
  makers: Array<{ name: string; songs: number }>;
  maker_count: number;
}

/** What a stretch of the server's work adds up to. */
export interface WorkCounts {
  songs: number;
  songs_failed: number;
  songs_cancelled: number;
  music_seconds: number;
  /** How long a song took to make, the middle one; null when none was made. */
  song_seconds: number | null;
  videos: number;
  videos_failed: number;
  other_jobs: Array<{ what: string; done: number }>;
}

export interface CloudRun {
  /** The deployed function: `separate`, `render` or `song_loop`. */
  what: string;
  runs: number;
  seconds: number;
}

export interface ActivityStats {
  /** When the first job was counted, in seconds since 1970; null when none was. */
  since: number | null;
  days: Array<{ day: string; songs: number; failed: number; videos: number }>;
  last_30_days: WorkCounts;
  all: WorkCounts;
  /** Why songs failed, by cause; `reason` is the cause in words. */
  failures: Array<{ reason: string; count: number; cause?: string }>;
  /** Absent from an older server. Read it with `failedSongs`. */
  failed_songs?: unknown;
  /** Absent from an older server. Read it with `fellBack`. */
  fell_back?: unknown;
  cloud_last_30_days: CloudRun[];
  cloud_all: CloudRun[];
}

/** A song that failed: whose it was, what it is called, where it stopped and why. */
export interface FailedSong {
  at: number;
  title: string;
  artist: string;
  by: string;
  /** The step in words ("downloading"); '' when the song did not say. */
  step: string;
  /** The cause in words. */
  reason: string;
  /** The failing step's own text; '' when none was kept. */
  error: string;
}

/** A ready song that came out with less than was asked for. */
export interface ShortSong {
  at: number;
  title: string;
  artist: string;
  by: string;
  fast_stems: boolean;
  basic_timing: boolean;
  by_ear: boolean;
}

/** The ready songs of 30 days that fell back to something lesser: how many, and the newest. */
export interface FellBack {
  fast_stems: number;
  basic_timing: number;
  by_ear: number;
  songs: ShortSong[];
}

export interface DiskStats {
  used_by_studio: number;
  folders: Array<{ id: string; name: string; bytes: number; files: number }>;
  disk_total: number | null;
  disk_free: number | null;
  /** Below this much free, the server takes no new songs; 0 when it has no such limit. */
  min_free: number;
}

/** One of the things the studio asks of YouTube, and how it has ended since the server
 *  started. `failing` is the run of failures it is in, when it is in one. */
export interface YouTubeKind {
  kind: string;
  worked: number;
  failed: number;
  last_worked: number | null;
  last_failed: number | null;
  failing: { count: number; since: number | null; error: string } | null;
}

/** Whether YouTube still answers this server (`services/youtube_health.py`): the yt-dlp
 *  installed, the day it was released and how old that makes it, and each kind of asking. */
export interface YouTubeHealth {
  version: string;
  released: string | null;
  age_days: number | null;
  old: boolean;
  kinds: YouTubeKind[];
}

export interface ServerStats {
  server: { version: string; started_at: number; now: number };
  library: LibraryStats;
  activity: ActivityStats;
  disk: DiskStats;
  /** Every room's shows over 30 nights. */
  shows: ShowStats & { rooms: Array<{ room: string; songs: number }> };
  /** Absent from a server older than the page. Read it with `youTubeHealth`. */
  youtube?: unknown;
  /** Absent from a server older than the page. Read it with `ownerWatch`. */
  watch?: unknown;
  /** Absent from a server older than the page. Read it with `cloudApp`. */
  cloud_app?: unknown;
  /** Absent from a server older than the page. Read it with `cloudLimit`. */
  cloud_limit?: unknown;
  /** Absent from a server older than the page. Read it with `asReports`. */
  reports?: unknown;
}

export interface FeedbackReport {
  id: string;
  at: number;
  kind: string;
  message: string;
  screen: string;
  version: string;
  browser: string;
  note: string;
}

export interface ClientErrorSample {
  kind: string;
  message: string;
  screen: string;
  count: number;
  first_at: number;
  last_at: number;
  version: string;
  browser: string;
}

export interface ServerReports {
  feedback: FeedbackReport[];
  errors: { total: number; samples: ClientErrorSample[] };
}

/** The owner's ceiling on cloud time in a day, and what the last 24 hours used of it. */
export interface CloudLimit {
  /** The limit, in minutes; never 0 here (a server without one gives no `CloudLimit`). */
  minutes: number;
  usedSeconds: number;
  /** No new job is sent to the cloud until the last 24 hours hold less than the limit. */
  reached: boolean;
  /** When that will be, in seconds since 1970; null while the limit is not reached. */
  clearsAt: number | null;
}

/** The cloud app (the workers deployed on Modal by hand) next to the server's own code. */
export interface CloudApp {
  /** `older`: deployed before the server's code changed what the app is made of, so it
   *  must be deployed again. `newer`: the server is behind the deployment. */
  state: 'current' | 'older' | 'newer';
  /** The version the server's code was written against. */
  expected: number;
  /** The version that last answered; 0 for a deployment from before it had one. */
  deployed: number;
  /** When it last answered, in seconds since 1970. */
  seenAt: number | null;
}

/** What watches the server for its owner: whether alerts are on, and the daily check. */
export interface OwnerWatch {
  alerts: {
    on: boolean;
    /** Where they go: a host or "Telegram", never the address. */
    to: string;
  };
  /** The last daily check of YouTube and the lyric lookup; `at` is null when none ran, and
   *  `quiet` says none has run for two days. */
  dailyCheck: { at: number | null; ok: boolean; failed: string; quiet: boolean };
  /** The updater's last run: `at` is null when none ever reported, `failed` says it ended
   *  badly, `note` is its last line and `quiet` that none has reported for hours. Null from
   *  a server that says nothing of it. */
  updater: { at: number | null; failed: boolean; note: string; quiet: boolean } | null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object';

/** Whether an answer is the page's data: its five parts, each with what the page reads. */
export function isServerStats(value: unknown): value is ServerStats {
  if (!isObject(value)) return false;
  const { server, library, activity, disk, shows } = value;
  return (
    isObject(server) &&
    isObject(library) &&
    typeof library.songs === 'number' &&
    Array.isArray(library.by_preset) &&
    Array.isArray(library.by_source) &&
    Array.isArray(library.makers) &&
    isObject(activity) &&
    Array.isArray(activity.days) &&
    isObject(activity.last_30_days) &&
    isObject(activity.all) &&
    Array.isArray(activity.failures) &&
    Array.isArray(activity.cloud_last_30_days) &&
    Array.isArray(activity.cloud_all) &&
    isObject(disk) &&
    Array.isArray(disk.folders) &&
    isObject(shows) &&
    Array.isArray(shows.rooms) &&
    parseShowStats(shows) !== null
  );
}

const PRESETS: Record<string, string> = {
  fast: 'Fast',
  balanced: 'Balanced',
  best: 'Best',
  other: 'Another way',
};

/** A stem quality as the studio names it. */
const YOUTUBE_KINDS: Record<string, string> = {
  search: 'Searches',
  song: 'Songs downloaded',
  video: 'Karaoke videos copied',
  music: 'House music fetched',
};

/** What a kind of asking is called on the page; null for one the page does not know. */
export function youTubeKindName(kind: string): string | null {
  return YOUTUBE_KINDS[kind] ?? null;
}

const REPORT_KINDS: Record<string, string> = {
  feedback: 'Feedback',
  problem: 'A problem',
  error: 'A page error',
  rejection: 'A promise that failed',
  boundary: 'A part of the page that stopped',
  video: 'A video that would not play',
};

/** What a report's kind is called on the page. */
export function reportKindWords(kind: string): string {
  return REPORT_KINDS[kind] ?? kind;
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Feedback and browser errors as the page reads them, or null when the server said nothing. */
export function asReports(value: unknown): ServerReports | null {
  if (!isObject(value) || !Array.isArray(value.feedback) || !isObject(value.errors)) return null;
  const feedback: FeedbackReport[] = [];
  for (const item of value.feedback) {
    if (!isObject(item) || typeof item.id !== 'string' || typeof item.message !== 'string')
      continue;
    feedback.push({
      id: item.id,
      at: typeof item.at === 'number' ? item.at : 0,
      kind: asText(item.kind) || 'feedback',
      message: item.message,
      screen: asText(item.screen) || 'studio',
      version: asText(item.version),
      browser: asText(item.browser),
      note: asText(item.note),
    });
  }
  const samples: ClientErrorSample[] = [];
  const rawSamples = Array.isArray(value.errors.samples) ? value.errors.samples : [];
  for (const item of rawSamples) {
    if (!isObject(item) || typeof item.message !== 'string') continue;
    samples.push({
      kind: asText(item.kind) || 'error',
      message: item.message,
      screen: asText(item.screen) || 'studio',
      count: typeof item.count === 'number' && item.count > 0 ? Math.floor(item.count) : 1,
      first_at: typeof item.first_at === 'number' ? item.first_at : 0,
      last_at: typeof item.last_at === 'number' ? item.last_at : 0,
      version: asText(item.version),
      browser: asText(item.browser),
    });
  }
  const total =
    typeof value.errors.total === 'number' && value.errors.total >= 0
      ? Math.floor(value.errors.total)
      : samples.reduce((sum, sample) => sum + sample.count, 0);
  return { feedback, errors: { total, samples } };
}

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
const moment = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

/** What the server said of YouTube, or null when it said nothing the page can read (an
 *  older server says nothing at all). Kinds the page has no name for are left out. */
export function youTubeHealth(value: unknown): YouTubeHealth | null {
  if (!isObject(value) || !Array.isArray(value.kinds)) return null;
  const kinds: YouTubeKind[] = [];
  for (const entry of value.kinds) {
    if (!isObject(entry) || typeof entry.kind !== 'string') continue;
    if (!youTubeKindName(entry.kind)) continue;
    const failing = isObject(entry.failing) ? entry.failing : null;
    kinds.push({
      kind: entry.kind,
      worked: count(entry.worked),
      failed: count(entry.failed),
      last_worked: moment(entry.last_worked),
      last_failed: moment(entry.last_failed),
      failing: failing
        ? {
            count: count(failing.count),
            since: moment(failing.since),
            error: typeof failing.error === 'string' ? failing.error : '',
          }
        : null,
    });
  }
  const age = typeof value.age_days === 'number' && value.age_days >= 0 ? value.age_days : null;
  return {
    version: typeof value.version === 'string' ? value.version : '',
    released: typeof value.released === 'string' ? value.released : null,
    age_days: age,
    old: value.old === true,
    kinds,
  };
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** What the server said of its cloud app, or null when it said nothing the page can read:
 *  an older server says nothing, and a server whose cloud has not answered yet knows
 *  nothing to say. */
export function cloudApp(value: unknown): CloudApp | null {
  if (!isObject(value)) return null;
  const { state } = value;
  if (state !== 'current' && state !== 'older' && state !== 'newer') return null;
  return {
    state,
    expected: count(value.expected),
    deployed: count(value.deployed),
    seenAt: moment(value.seen_at),
  };
}

/** The server's ceiling on cloud time, or null when it has none (or says nothing of one). */
export function cloudLimit(value: unknown): CloudLimit | null {
  if (!isObject(value) || count(value.minutes) <= 0) return null;
  return {
    minutes: count(value.minutes),
    usedSeconds: count(value.used_seconds),
    reached: value.reached === true,
    clearsAt: moment(value.clears_at),
  };
}

/** What the server said of its alerts and its daily check, or null when it said nothing the
 *  page can read (an older server says nothing at all). */
export function ownerWatch(value: unknown): OwnerWatch | null {
  if (!isObject(value) || !isObject(value.alerts)) return null;
  const check = isObject(value.daily_check) ? value.daily_check : {};
  return {
    alerts: { on: value.alerts.on === true, to: text(value.alerts.to) },
    dailyCheck: {
      at: moment(check.at),
      ok: check.ok === true,
      failed: text(check.failed),
      quiet: check.quiet === true,
    },
    updater: isObject(value.updater)
      ? {
          at: moment(value.updater.at),
          failed: typeof value.updater.status === 'number' && value.updater.status !== 0,
          note: text(value.updater.note),
          quiet: value.updater.quiet === true,
        }
      : null,
  };
}

/** The songs that failed in 30 days, the newest first; none from a server that lists none. */
export function failedSongs(value: unknown): FailedSong[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject).flatMap((entry) => {
    const at = moment(entry.at);
    if (at === null) return [];
    return [
      {
        at,
        title: text(entry.title),
        artist: text(entry.artist),
        by: text(entry.by),
        step: text(entry.step),
        reason: text(entry.reason),
        error: text(entry.error),
      },
    ];
  });
}

/** The ready songs that came out with less, or null when the server counted none (or is
 *  older than the count). */
export function fellBack(value: unknown): FellBack | null {
  if (!isObject(value)) return null;
  const songs = (Array.isArray(value.songs) ? value.songs : [])
    .filter(isObject)
    .flatMap((entry) => {
      const at = moment(entry.at);
      if (at === null) return [];
      return [
        {
          at,
          title: text(entry.title),
          artist: text(entry.artist),
          by: text(entry.by),
          fast_stems: entry.fast_stems === true,
          basic_timing: entry.basic_timing === true,
          by_ear: entry.by_ear === true,
        },
      ];
    });
  const found = {
    fast_stems: count(value.fast_stems),
    basic_timing: count(value.basic_timing),
    by_ear: count(value.by_ear),
    songs,
  };
  return found.fast_stems + found.basic_timing + found.by_ear > 0 ? found : null;
}

/** "Jolene, Dolly Parton": a song by its title and artist; "A song with no name yet" for
 *  one that failed before it had either. */
export function songWords(song: { title: string; artist: string }): string {
  if (!song.title) return 'A song with no name yet';
  return song.artist ? `${song.title}, ${song.artist}` : song.title;
}

/** "Fast stems, lyrics by ear": what a ready song fell back to. */
export function shortWords(song: ShortSong): string {
  const parts = [
    song.fast_stems ? 'Fast stems' : '',
    song.basic_timing ? 'basic timing' : '',
    song.by_ear ? 'lyrics by ear' : '',
  ].filter(Boolean);
  const words = parts.join(', ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function presetName(preset: string): string {
  return PRESETS[preset] ?? preset;
}

const CLOUD: Record<string, string> = {
  separate: 'Separating stems, on the cloud GPU',
  render: 'Exporting videos, on the cloud machines',
  song_loop: 'Making song loops, on the cloud GPU',
};

/** What a deployed function does, in words. */
export function cloudWorkName(what: string): string {
  return CLOUD[what] ?? what;
}

const JOBS: Record<string, [string, string]> = {
  stems: ['set of stems re-made', 'sets of stems re-made'],
  lyrics: ['lyric re-timing', 'lyric re-timings'],
  'vocal split': ['vocal split', 'vocal splits'],
  'song loop': ['song loop', 'song loops'],
};

/** "3 sets of stems re-made, 1 song loop": the other jobs that finished, in a sentence. */
export function otherJobsWords(jobs: WorkCounts['other_jobs']): string {
  return jobs
    .filter((job) => job.done > 0)
    .map((job) => {
      const [one, many] = JOBS[job.what] ?? [job.what, job.what];
      return `${job.done.toLocaleString()} ${job.done === 1 ? one : many}`;
    })
    .join(', ');
}
