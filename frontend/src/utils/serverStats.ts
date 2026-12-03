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
  failures: Array<{ reason: string; count: number }>;
  cloud_last_30_days: CloudRun[];
  cloud_all: CloudRun[];
}

export interface DiskStats {
  used_by_studio: number;
  folders: Array<{ id: string; name: string; bytes: number; files: number }>;
  disk_total: number | null;
  disk_free: number | null;
  /** Below this much free, the server takes no new songs; 0 when it has no such limit. */
  min_free: number;
}

export interface ServerStats {
  server: { version: string; started_at: number; now: number };
  library: LibraryStats;
  activity: ActivityStats;
  disk: DiskStats;
  /** Every room's shows over 30 nights. */
  shows: ShowStats & { rooms: Array<{ room: string; songs: number }> };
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
