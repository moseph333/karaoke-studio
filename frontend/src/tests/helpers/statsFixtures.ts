/**
 * What the two stats pages are answered in tests: a room's numbers as `GET /api/show/stats`
 * gives them (`services/show_stats.summary`) and the owner's as `GET /api/admin/stats` does
 * (`services/server_stats.summary`).
 */

import type { ServerStats, YouTubeHealth } from '../../utils/serverStats';
import type { ShowStats } from '../../utils/showStats';

/** Friday 5 December 2025, 21:00 UTC. */
export const A_FRIDAY_NIGHT = 1_764_968_400;

/** A room that has sung over three nights. `days` is the stretch the page asked for. */
export function showStats(days = 30): ShowStats {
  return {
    days,
    since: A_FRIDAY_NIGHT - 14 * 86400,
    songs: 42,
    singers: 17,
    nights: 3,
    from_phones: 25,
    library: 6,
    videos: 36,
    top_songs: [
      { title: 'Dancing Queen', artist: 'ABBA', source: 'song', count: 5, singers: 4 },
      { title: 'Neon Skyline', artist: 'The Static', source: 'library', count: 3, singers: 3 },
      {
        title: 'Wagon Wheel (Karaoke Version)',
        artist: 'Sing King',
        source: 'youtube',
        count: 1,
        singers: 1,
      },
    ],
    top_singers: [
      { singer: 'Maya', songs: 6, nights: 3 },
      { singer: 'Big Dave', songs: 4, nights: 1 },
    ],
    top_loved: [],
    by_night: [
      { day: '2025-12-05', name: 'Friday karaoke', songs: 20, singers: 12, from_phones: 14 },
      { day: '2025-11-28', name: 'Friday karaoke', songs: 15, singers: 9, from_phones: 8 },
      { day: '2025-11-21', name: '', songs: 7, singers: 5, from_phones: 3 },
    ],
  };
}

/** A room nobody has sung in over the stretch asked for; `since` says whether ever. */
export function quietShowStats(days = 1, since: number | null = null): ShowStats {
  return {
    days,
    since,
    songs: 0,
    singers: 0,
    nights: 0,
    from_phones: 0,
    library: 0,
    videos: 0,
    top_songs: [],
    top_singers: [],
    top_loved: [],
    by_night: [],
  };
}

const NO_WORK = {
  songs: 0,
  songs_failed: 0,
  songs_cancelled: 0,
  music_seconds: 0,
  song_seconds: null,
  videos: 0,
  videos_failed: 0,
  other_jobs: [],
};

function thirtyDays(): ServerStats['activity']['days'] {
  const days = Array.from({ length: 30 }, (_, at) => {
    const date = new Date(Date.UTC(2025, 10, 6 + at));
    return { day: date.toISOString().slice(0, 10), songs: 0, failed: 0, videos: 0 };
  });
  days[27] = { ...days[27], songs: 4, failed: 1, videos: 1 };
  days[29] = { ...days[29], songs: 9, failed: 2, videos: 2 };
  return days;
}

/** A server that has been busy: a library, a month of work, cloud time and two rooms. */
export function serverStats(): ServerStats {
  return {
    server: { version: '2.14.0', started_at: A_FRIDAY_NIGHT - 3 * 86400, now: A_FRIDAY_NIGHT },
    library: {
      songs: 120,
      making: 2,
      failed: 3,
      albums: 1,
      music_seconds: 27_000,
      added_7_days: 9,
      added_30_days: 31,
      with_video: 14,
      favourites: 22,
      by_preset: [
        { preset: 'best', songs: 80 },
        { preset: 'fast', songs: 35 },
        { preset: 'other', songs: 5 },
      ],
      by_source: [
        { source: 'YouTube', songs: 90 },
        { source: 'An uploaded file', songs: 30 },
      ],
      makers: [
        { name: 'Jo', songs: 70 },
        { name: 'Sam', songs: 50 },
      ],
      maker_count: 5,
    },
    activity: {
      since: A_FRIDAY_NIGHT - 60 * 86400,
      days: thirtyDays(),
      last_30_days: {
        songs: 13,
        songs_failed: 3,
        songs_cancelled: 1,
        music_seconds: 2_900,
        song_seconds: 190,
        videos: 3,
        videos_failed: 1,
        other_jobs: [
          { what: 'stems', done: 3 },
          { what: 'song loop', done: 1 },
        ],
      },
      all: { ...NO_WORK, songs: 58, videos: 12 },
      failures: [
        { cause: 'private', reason: 'The video is private, removed or blocked', count: 2 },
        { cause: 'youtube_sign_in', reason: 'YouTube asked for a sign-in', count: 1 },
      ],
      failed_songs: [
        {
          at: A_FRIDAY_NIGHT - 3600,
          title: 'Jolene',
          artist: 'Dolly Parton',
          by: 'Sam',
          step: 'downloading',
          cause: 'youtube_sign_in',
          reason: 'YouTube asked for a sign-in',
          error: 'ERROR: [youtube] abc: Sign in to confirm you’re not a bot',
        },
        {
          at: A_FRIDAY_NIGHT - 2 * 86400,
          title: '',
          artist: '',
          by: 'Jo',
          step: '',
          cause: 'private',
          reason: 'The video is private, removed or blocked',
          error: '',
        },
      ],
      fell_back: {
        fast_stems: 2,
        basic_timing: 0,
        by_ear: 1,
        songs: [
          {
            at: A_FRIDAY_NIGHT - 7200,
            title: 'Dancing Queen',
            artist: 'ABBA',
            by: 'Jo',
            fast_stems: true,
            basic_timing: false,
            by_ear: true,
          },
          {
            at: A_FRIDAY_NIGHT - 86400,
            title: 'Wagon Wheel',
            artist: '',
            by: 'Sam',
            fast_stems: true,
            basic_timing: false,
            by_ear: false,
          },
        ],
      },
      cloud_last_30_days: [
        { what: 'separate', runs: 12, seconds: 1_500 },
        { what: 'render', runs: 3, seconds: 400 },
      ],
      cloud_all: [
        { what: 'separate', runs: 50, seconds: 6_000 },
        { what: 'render', runs: 12, seconds: 1_200 },
      ],
    },
    disk: {
      used_by_studio: 12 * 1024 ** 3,
      folders: [
        { id: 'stems', name: 'Stems', bytes: 8 * 1024 ** 3, files: 480 },
        { id: 'downloads', name: 'Downloaded audio', bytes: 3 * 1024 ** 3, files: 120 },
        { id: 'other', name: 'Everything else', bytes: 1024 ** 3, files: 40 },
      ],
      disk_total: 40 * 1024 ** 3,
      disk_free: 18 * 1024 ** 3,
      min_free: 2 * 1024 ** 3,
    },
    shows: {
      ...showStats(30),
      rooms: [
        { room: 'main', songs: 60 },
        { room: 'back-bar', songs: 12 },
      ],
    },
    youtube: youTubeAnswering(),
    watch: alertsOn(),
    cloud_app: cloudAppCurrent(),
    cloud_limit: { minutes: 0, used_seconds: 1560, reached: false, clears_at: null },
    reports: {
      feedback: [
        {
          id: 'note-1',
          at: A_FRIDAY_NIGHT - 600,
          kind: 'problem',
          message: 'The search could not find the song I wanted.',
          screen: 'studio',
          version: '2.14.0',
          browser: 'Chrome on Linux',
          note: '',
        },
      ],
      errors: {
        total: 3,
        samples: [
          {
            kind: 'error',
            message: 'Cannot read properties of null',
            screen: 'studio',
            count: 2,
            first_at: A_FRIDAY_NIGHT - 3600,
            last_at: A_FRIDAY_NIGHT - 120,
            version: '2.14.0',
            browser: 'Chrome on Linux',
          },
        ],
      },
    },
  };
}

/** The cloud app as a server sees it after a deploy: the version its own code expects. */
export function cloudAppCurrent() {
  return { expected: 4, deployed: 4, seen_at: A_FRIDAY_NIGHT - 1800, state: 'current' };
}

/** A server that was updated past its cloud app, which nobody has deployed again. */
export function cloudAppOlder(deployed = 3) {
  return { expected: 4, deployed, seen_at: A_FRIDAY_NIGHT - 1800, state: 'older' };
}

/** Alerts go to an ntfy topic, and the daily check passed the morning after the night. */
export function alertsOn() {
  return {
    alerts: { on: true, to: 'ntfy.sh' },
    daily_check: { at: A_FRIDAY_NIGHT + 8 * 3600, ok: true, failed: '', quiet: false },
    updater: {
      at: A_FRIDAY_NIGHT + 9 * 3600,
      status: 0,
      note: 'Already at abc1234; nothing to update',
      quiet: false,
    },
  };
}

/** A server nobody gave an alert address, whose daily check has never run. */
export function alertsOff() {
  return {
    alerts: { on: false, to: '' },
    daily_check: { at: null, ok: null, failed: '', quiet: false },
    updater: { at: null, status: null, note: '', quiet: false },
  };
}

/** YouTube as a server sees it on a good week: everything asked of it worked, bar one song,
 *  with a yt-dlp three weeks old. */
export function youTubeAnswering(): YouTubeHealth {
  return {
    version: '2025.11.14',
    released: '2025-11-14',
    age_days: 21,
    old: false,
    kinds: [
      {
        kind: 'search',
        worked: 140,
        failed: 0,
        last_worked: A_FRIDAY_NIGHT - 60,
        last_failed: null,
        failing: null,
      },
      {
        kind: 'song',
        worked: 9,
        failed: 1,
        last_worked: A_FRIDAY_NIGHT - 3600,
        last_failed: A_FRIDAY_NIGHT - 7200,
        failing: null,
      },
      {
        kind: 'video',
        worked: 4,
        failed: 0,
        last_worked: A_FRIDAY_NIGHT - 900,
        last_failed: null,
        failing: null,
      },
      {
        kind: 'music',
        worked: 0,
        failed: 0,
        last_worked: null,
        last_failed: null,
        failing: null,
      },
    ],
  };
}

/** YouTube once downloads have stopped: searches still answer, songs and video copies have
 *  failed in a row, and the yt-dlp is three months old. */
export function youTubeFailing(): YouTubeHealth {
  const answering = youTubeAnswering();
  return {
    version: '2025.9.5',
    released: '2025-09-05',
    age_days: 91,
    old: true,
    kinds: answering.kinds.map((kind) =>
      kind.kind === 'song'
        ? {
            ...kind,
            failed: 6,
            last_failed: A_FRIDAY_NIGHT - 300,
            failing: {
              count: 5,
              since: A_FRIDAY_NIGHT - 5400,
              error: '[youtube] dQw4w9WgXcQ: Requested format is not available',
            },
          }
        : kind
    ),
  };
}

/** A server just installed: nothing in the library, nothing counted, no show yet. */
export function emptyServerStats(): ServerStats {
  const full = serverStats();
  return {
    server: full.server,
    library: {
      ...full.library,
      songs: 0,
      making: 0,
      failed: 0,
      albums: 0,
      music_seconds: 0,
      added_7_days: 0,
      added_30_days: 0,
      with_video: 0,
      favourites: 0,
      by_preset: [],
      by_source: [],
      makers: [],
      maker_count: 0,
    },
    activity: {
      since: null,
      days: full.activity.days.map((day) => ({ ...day, songs: 0, failed: 0, videos: 0 })),
      last_30_days: NO_WORK,
      all: NO_WORK,
      failures: [],
      cloud_last_30_days: [],
      cloud_all: [],
    },
    disk: { ...full.disk, used_by_studio: 0, folders: [] },
    shows: { ...quietShowStats(30), rooms: [] },
    youtube: {
      ...youTubeAnswering(),
      kinds: youTubeAnswering().kinds.map((kind) => ({
        ...kind,
        worked: 0,
        failed: 0,
        last_worked: null,
        last_failed: null,
      })),
    },
  };
}
