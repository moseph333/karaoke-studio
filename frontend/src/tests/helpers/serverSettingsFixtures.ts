import { type MockInstance, vi } from 'vitest';
import type { ServerSettingValue, ServerSettingsState } from '../../types';
import { CAPABILITIES } from './qualityFixtures';
import { serverStats } from './statsFixtures';

export const ADMIN_PASSPHRASE = 'owner-only-words';
export const ADMIN_TOKEN = 'admin.token';

const MODELS = [
  { id: 'wan22', label: 'Best', note: 'Wan 2.2 (5B), about 8 minutes a loop' },
  { id: 'ltx', label: 'Fast', note: 'LTX-Video 0.9.7 (distilled), about 2 minutes a loop' },
];
const PRESETS = [
  { id: 'fast', label: 'Fast', note: 'Demucs. Always offered: the others fall back to it' },
  { id: 'balanced', label: 'Balanced', note: 'Mel-Band RoFormer' },
  { id: 'best', label: 'Best', note: 'Two RoFormer models averaged' },
];

/** What a server answers before its owner has changed anything (as GET /api/admin/settings
 * does: every value is the environment's). */
export function serverSettings(): ServerSettingsState {
  const untouched = (value: ServerSettingValue, options?: typeof MODELS) => ({
    value,
    default: value,
    overridden: false,
    ...(options ? { options } : {}),
  });
  return {
    settings: {
      'song_loop.enabled': untouched(true),
      'song_loop.models': untouched(['wan22', 'ltx'], MODELS),
      'song_loop.default_model': untouched('wan22', MODELS),
      'separation.presets': untouched(['fast', 'balanced', 'best'], PRESETS),
      'separation.default': untouched('best', PRESETS),
      'separation.cloud': untouched(true),
      'render.cloud': untouched(true),
      'render.prewarm': untouched(true),
      'separation.prewarm': untouched(true),
      'cloud.daily_minutes': untouched(0),
      'limits.song_minutes': untouched(60),
      'limits.album_minutes': untouched(120),
      'search.sources': untouched(
        ['deezer', 'itunes', 'suggest'],
        [
          { id: 'deezer', label: 'Deezer', note: "Songs from Deezer's catalog" },
          { id: 'itunes', label: 'iTunes Store', note: "Songs from the iTunes Store's catalog" },
          { id: 'suggest', label: 'Spelling help', note: 'Respells a mistyped search' },
        ]
      ),
      'alignment.engine': untouched('auto', [
        { id: 'auto', label: 'Automatic', note: 'The neural aligner when its model can run' },
        { id: 'ctc', label: 'Neural', note: 'The neural aligner' },
        { id: 'dsp', label: 'Signal only', note: 'Signal analysis alone' },
      ]),
      'listening.model': untouched('small', [
        { id: 'small', label: 'Small', note: 'Whisper small: hears more of what is sung' },
        { id: 'base', label: 'Base', note: 'Whisper base: faster, misses more words' },
        { id: 'off', label: 'Off', note: 'Only songs the cloud GPU separated are checked' },
      ]),
    },
    cloud: { ready: true, reason: null },
  };
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });

export interface AdminServer {
  /** Whether the server has an admin passphrase. */
  enabled: boolean;
  state: ServerSettingsState;
  /** The `values` of every PUT the page sent. */
  saves: Array<Record<string, ServerSettingValue | null>>;
  /** Answers the next save with this instead (a refusal, a full disk). */
  failNextSave: { status: number; detail: string } | null;
  capabilityRequests: number;
  /** What `GET /api/admin/stats` answers, and how often it was asked. */
  stats: unknown;
  statsRequests: string[];
  /** How many test alerts the page asked for, and what the next one is answered. */
  testAlerts: number;
  testAlertAnswer: () => Response;
  /** What `GET /api/admin/bin` answers (the deleted songs the server keeps); null is a
   *  server from before the bin, which answers 404. A restore or a delete takes the song out. */
  bin: BinAnswer | null;
  /** Every request the page made about the bin, as "METHOD path". */
  binRequests: string[];
  /** Answers the next change to the bin with this instead (a song in the way, a full disk). */
  failNextBinChange: { status: number; detail: string } | null;
  spy: MockInstance<typeof fetch>;
}

export interface BinAnswer {
  keep_days: number;
  songs: Array<Record<string, unknown> & { entry: string; bytes: number }>;
  bytes: number;
}

/** A song in the bin, as the server lists it: deleted a day ago, six days left. */
export function binnedSong(id: string, title: string, over: Record<string, unknown> = {}) {
  return {
    entry: `1764968400-${id}`,
    id,
    title,
    artist: 'The Band',
    made_by: 'Miho',
    deleted_by: 'Ken',
    deleted_at: 1_764_968_400,
    seconds_left: 6 * 24 * 3600,
    bytes: 52_428_800,
    ...over,
  };
}

/** A stand-in for the server behind the page: the studio is open (no studio passphrase), the
 * admin passphrase is ADMIN_PASSPHRASE, and saved changes are kept and shown as changed. */
export function mockAdminServer(options: { enabled?: boolean } = {}): AdminServer {
  const server: AdminServer = {
    enabled: options.enabled ?? true,
    state: serverSettings(),
    saves: [],
    failNextSave: null,
    capabilityRequests: 0,
    stats: serverStats(),
    statsRequests: [],
    testAlerts: 0,
    testAlertAnswer: () => json({ sent: true, to: 'ntfy.sh' }),
    bin: { keep_days: 7, songs: [], bytes: 0 },
    binRequests: [],
    failNextBinChange: null,
    spy: undefined as unknown as MockInstance<typeof fetch>,
  };
  const isOwner = (init?: RequestInit) =>
    new Headers(init?.headers).get('X-Admin-Token') === ADMIN_TOKEN;
  const refuse = () =>
    json({ detail: "Enter the admin passphrase to change this server's settings." }, 403);

  server.spy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/api/auth/status')) {
        return json({ auth_required: false, authenticated: true, admin: server.enabled });
      }
      if (url.includes('/api/admin/status')) {
        return json({ enabled: server.enabled, authenticated: server.enabled && isOwner(init) });
      }
      if (url.includes('/api/admin/login')) {
        const { password } = JSON.parse(String(init?.body)) as { password: string };
        return password === ADMIN_PASSPHRASE
          ? json({ status: 'ok', token: ADMIN_TOKEN })
          : json({ detail: 'Incorrect admin passphrase' }, 403);
      }
      if (url.includes('/api/admin/alerts/test')) {
        if (!isOwner(init)) return refuse();
        server.testAlerts += 1;
        return server.testAlertAnswer();
      }
      if (url.includes('/api/admin/bin')) {
        if (!isOwner(init)) return refuse();
        const path = new URL(url, 'http://studio.test').pathname;
        server.binRequests.push(`${method} ${path}`);
        const bin = server.bin;
        if (!bin) return json({ detail: 'Not Found' }, 404);
        if (method === 'GET') return json(bin);
        if (server.failNextBinChange) {
          const { status, detail } = server.failNextBinChange;
          server.failNextBinChange = null;
          return json({ detail }, status);
        }
        const [, entry] = /\/api\/admin\/bin\/([^/]+)/.exec(path) ?? [];
        const named = entry ? decodeURIComponent(entry) : null;
        if (named && !bin.songs.some((song) => song.entry === named)) {
          return json({ detail: 'That song is not in the bin any more.' }, 404);
        }
        bin.songs = named ? bin.songs.filter((song) => song.entry !== named) : [];
        bin.bytes = bin.songs.reduce((sum, song) => sum + song.bytes, 0);
        return json(path.endsWith('/restore') ? { restored: named, ...bin } : bin);
      }
      if (url.includes('/api/admin/stats')) {
        if (!isOwner(init)) return refuse();
        server.statsRequests.push(url);
        return json(server.stats);
      }
      if (url.includes('/api/admin/feedback/') && method === 'DELETE') {
        if (!isOwner(init)) return refuse();
        const stats = server.stats as { reports?: { feedback?: Array<{ id: string }> } };
        const id = decodeURIComponent(url.split('/api/admin/feedback/')[1] ?? '');
        if (stats.reports?.feedback) {
          stats.reports.feedback = stats.reports.feedback.filter((item) => item.id !== id);
        }
        return json(stats.reports ?? { feedback: [], errors: { total: 0, samples: [] } });
      }
      if (url.includes('/api/admin/client-errors') && method === 'DELETE') {
        if (!isOwner(init)) return refuse();
        const stats = server.stats as {
          reports?: { feedback?: unknown; errors?: { total: number; samples: unknown[] } };
        };
        if (stats.reports) stats.reports.errors = { total: 0, samples: [] };
        return json(stats.reports ?? { feedback: [], errors: { total: 0, samples: [] } });
      }
      if (url.includes('/api/admin/settings')) {
        if (!isOwner(init)) return refuse();
        if (method !== 'PUT') return json(server.state);
        const { values } = JSON.parse(String(init?.body)) as {
          values: Record<string, ServerSettingValue | null>;
        };
        server.saves.push(values);
        if (server.failNextSave) {
          const { status, detail } = server.failNextSave;
          server.failNextSave = null;
          return json({ detail }, status);
        }
        for (const [id, value] of Object.entries(values)) {
          const entry = server.state.settings[id];
          server.state.settings[id] =
            value === null
              ? { ...entry, value: entry.default, overridden: false }
              : { ...entry, value, overridden: true };
        }
        return json(server.state);
      }
      if (url.includes('/api/capabilities')) {
        server.capabilityRequests += 1;
        const offered = server.state.settings['separation.presets'].value as string[];
        return json({
          ...CAPABILITIES,
          separation: {
            ...CAPABILITIES.separation,
            presets: CAPABILITIES.separation.presets.filter((preset) =>
              offered.includes(preset.id)
            ),
          },
        });
      }
      if (url.includes('/api/projects')) return json([]);
      return json({});
    });
  return server;
}
