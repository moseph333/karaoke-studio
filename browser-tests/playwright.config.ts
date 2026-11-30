/**
 * Real-browser tests of Karaoke Studio: what jsdom cannot see (layout, real audio, two
 * windows talking, cookies on media requests, the service worker, other browser engines).
 *
 * Three studios are started from the built frontend (serve.sh): an open one and a locked one
 * (a studio, a show and an owner passphrase), each over a fresh demo library, and one with
 * no songs at all, where the tests that add to a library do it.
 * Run `npm test` here after `(cd ../frontend && npm run build)`; see README.md.
 */

import { defineConfig, devices } from '@playwright/test';
import { FRESH, LOCKED, OPEN, PASSPHRASES } from './tests/support/servers';

const CI = Boolean(process.env.CI);
// A branded browser already on this computer instead of a downloaded one, e.g.
// BROWSER_CHANNEL=chrome (handy where Playwright's own build does not run)
const channel = process.env.BROWSER_CHANNEL || undefined;

// Everything a developer's .env could set that would change what the tests see
const QUIET = {
  SEPARATION_REMOTE: '',
  RENDER_REMOTE: '',
  SONG_LOOP_REMOTE: '',
  SELF_UPDATE: '',
  PAGE_CONTENT_SECURITY_POLICY: '',
};

const server = (port: number, env: Record<string, string>) => ({
  command: `sh serve.sh ${port}`,
  url: `http://127.0.0.1:${port}/api/health`,
  env: { ...QUIET, ...env },
  reuseExistingServer: !CI,
  timeout: 180_000,
  // Asked to stop, so serve.sh removes its data folder
  gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 10_000 },
  stdout: 'pipe' as const,
  stderr: 'pipe' as const,
});

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [['github'], ['html', { open: 'never' }], ['list']] : [['list']],
  use: {
    baseURL: OPEN.url,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    server(OPEN.port, { APP_PASSWORD: '', SHOW_PASSWORD: '', ADMIN_PASSWORD: '' }),
    server(LOCKED.port, {
      APP_PASSWORD: PASSPHRASES.studio,
      SHOW_PASSWORD: PASSPHRASES.show,
      ADMIN_PASSWORD: PASSPHRASES.owner,
    }),
    server(FRESH.port, {
      APP_PASSWORD: '',
      SHOW_PASSWORD: '',
      ADMIN_PASSWORD: '',
      EMPTY_LIBRARY: '1',
    }),
  ],
  projects: [
    {
      name: 'chromium',
      grepInvert: /@phone/,
      use: {
        ...devices['Desktop Chrome'],
        channel,
        // A song may start without a click, as it does once a person has pressed Play
        launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
      },
    },
    {
      name: 'chromium-phone',
      grep: /@phone/,
      use: { ...devices['Pixel 7'], channel },
    },
    // The other engines run the tests marked @everywhere: the screens load, lay out and
    // answer, without the parts that need Chromium's switches
    { name: 'firefox', grep: /@everywhere/, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', grep: /@everywhere/, use: { ...devices['Desktop Safari'] } },
    { name: 'webkit-phone', grep: /@phone/, use: { ...devices['iPhone 14'] } },
  ],
});
