/**
 * The Server stats page (`components/admin/ServerStatsDialog`): locked like Server settings,
 * then what the server holds, what it made, what that took and what its shows have sung.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServerStatsDialog } from '../../components/admin/ServerStatsDialog';
import { ADMIN_TOKEN_KEY } from '../../utils/adminSession';
import type { ServerStats } from '../../utils/serverStats';
import { assertZeroHorizontalOverflow, setTestViewport } from '../helpers/responsiveTestUtils';
import {
  ADMIN_PASSPHRASE,
  ADMIN_TOKEN,
  AdminServer,
  mockAdminServer,
} from '../helpers/serverSettingsFixtures';
import { dayWords, momentWords } from '../../utils/statsFormat';
import {
  A_FRIDAY_NIGHT,
  alertsOff,
  alertsOn,
  cloudAppOlder,
  emptyServerStats,
  serverStats,
  youTubeFailing,
} from '../helpers/statsFixtures';

let server: AdminServer;

function open(props: Partial<React.ComponentProps<typeof ServerStatsDialog>> = {}) {
  const onClose = vi.fn();
  render(<ServerStatsDialog isOpen onClose={onClose} {...props} />);
  return onClose;
}

/** The page, already unlocked in this browser. */
async function openUnlocked(props: Partial<React.ComponentProps<typeof ServerStatsDialog>> = {}) {
  localStorage.setItem(ADMIN_TOKEN_KEY, ADMIN_TOKEN);
  const onClose = open(props);
  await screen.findByRole('heading', { name: 'The library' });
  return onClose;
}

const section = (id: string) => within(screen.getByTestId(`server-stats-${id}`));

/** The figure under a label, in a section: its number and its note. */
const figure = (id: string, label: string) =>
  section(id).getByText(label, { selector: 'dt' }).parentElement as HTMLElement;

beforeEach(() => {
  server = mockAdminServer();
});

afterEach(() => {
  vi.restoreAllMocks();
  setTestViewport(1280);
});

describe('opening the page', () => {
  it('asks for the admin passphrase first and shows no number', async () => {
    open();

    const field = await screen.findByLabelText('Admin passphrase');
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByText(/read its stats/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The library' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Count again' })).toBeNull();
    expect(server.statsRequests).toHaveLength(0);
  });

  it('unlocks with the passphrase, which Server settings then takes too', async () => {
    const user = userEvent.setup();
    open();

    await user.type(await screen.findByLabelText('Admin passphrase'), ADMIN_PASSPHRASE);
    await user.click(screen.getByRole('button', { name: 'Unlock' }));

    expect(await screen.findByRole('heading', { name: 'The library' })).toBeInTheDocument();
    expect(localStorage.getItem(ADMIN_TOKEN_KEY)).toBe(ADMIN_TOKEN);
    expect(server.statsRequests[0]).toContain(`tz=${-new Date().getTimezoneOffset()}`);
  });

  it('refuses a wrong passphrase and stays locked', async () => {
    const user = userEvent.setup();
    open();

    await user.type(await screen.findByLabelText('Admin passphrase'), 'a guess');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));

    expect(await screen.findByText('Incorrect admin passphrase')).toBeInTheDocument();
    expect(screen.getByLabelText('Admin passphrase')).toBeInvalid();
    expect(screen.queryByRole('heading', { name: 'The library' })).toBeNull();
  });

  it('says why on a server with no admin passphrase', async () => {
    server.enabled = false;
    open();

    expect(await screen.findByText(/has no admin passphrase/)).toBeInTheDocument();
    expect(screen.getByText(/its stats cannot be read/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Admin passphrase')).toBeNull();
  });

  it('locks again when the server no longer takes this browser’s unlock', async () => {
    localStorage.setItem(ADMIN_TOKEN_KEY, 'an.old.token');
    open();

    expect(await screen.findByLabelText('Admin passphrase')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The library' })).toBeNull();
  });

  it('says so when the answer is not the stats, and asks again on request', async () => {
    const user = userEvent.setup();
    localStorage.setItem(ADMIN_TOKEN_KEY, ADMIN_TOKEN);
    server.stats = { library: 'unknown' };
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('The stats could not be read');

    server.stats = serverStats();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'The library' })).toBeInTheDocument();
  });
});

describe('the library', () => {
  it('counts the songs, the music and what is waiting', async () => {
    await openUnlocked();

    expect(figure('library', 'Songs')).toHaveTextContent('120');
    expect(figure('library', 'Songs')).toHaveTextContent('2 being made, 3 failed');
    expect(figure('library', 'Music')).toHaveTextContent('7 h 30 min');
    expect(figure('library', 'Added in 30 days')).toHaveTextContent('31');
    expect(figure('library', 'Added in 30 days')).toHaveTextContent('9 in the last 7');
    expect(figure('library', 'With a video')).toHaveTextContent('14');
    expect(figure('library', 'With a video')).toHaveTextContent('22 are favourites');
  });

  it('splits the songs by stems, by where they came from and by who made them', async () => {
    await openUnlocked();

    const stems = section('library').getByRole('list', {
      name: 'Songs by how their stems were made',
    });
    expect(within(stems).getAllByRole('listitem')[0]).toHaveTextContent('Best');
    expect(within(stems).getAllByRole('listitem')[0]).toHaveTextContent('80 songs');
    expect(within(stems).getAllByRole('listitem')[2]).toHaveTextContent('Another way');
    const sources = section('library').getByRole('list', {
      name: 'Songs by where they came from',
    });
    expect(within(sources).getAllByRole('listitem')[1]).toHaveTextContent('An uploaded file');
    expect(
      section('library').getByRole('heading', { name: 'Who made them: the first 2 of 5' })
    ).toBeInTheDocument();
  });

  it('draws parts of the library against the whole library', async () => {
    await openUnlocked();

    const stems = section('library').getByRole('list', {
      name: 'Songs by how their stems were made',
    });
    const bars = Array.from(stems.querySelectorAll<HTMLElement>('[aria-hidden="true"] > div'));
    expect(bars[1].style.width).toBe(`${(35 / 120) * 100}%`);
  });
});

describe('the last 30 days', () => {
  it('counts songs made, how long one takes and the videos', async () => {
    await openUnlocked();

    expect(figure('work', 'Songs made')).toHaveTextContent('13');
    expect(figure('work', 'Songs made')).toHaveTextContent('3 failed, 1 cancelled');
    expect(figure('work', 'A song takes')).toHaveTextContent('3 min');
    expect(figure('work', 'Videos exported')).toHaveTextContent('3');
    expect(figure('work', 'Videos exported')).toHaveTextContent('1 failed');
    expect(section('work').getByText(/Also finished/)).toHaveTextContent(
      'Also finished: 3 sets of stems re-made, 1 song loop.'
    );
    expect(section('work').getByText(/Counted since/)).toHaveTextContent(
      '58 songs made and 12 videos exported in all.'
    );
  });

  it('draws a column for each day and says each day in words', async () => {
    await openUnlocked();

    const days = screen.getByRole('list', { name: 'Songs made on each of the last 30 days' });
    const columns = within(days).getAllByRole('listitem');
    expect(columns).toHaveLength(30);
    expect(columns[29]).toHaveTextContent('9 songs made, 2 failed');
    expect(columns[28]).toHaveTextContent('0 songs made');
    expect(columns[29].getAttribute('title')).toMatch(/9 songs made, 2 failed$/);
    // The tallest day fills the chart: its made and failed parts add up to all of it
    const parts = Array.from(columns[29].querySelectorAll<HTMLElement>('[aria-hidden="true"]'));
    expect(parts.map((part) => part.className.match(/bg-theme-\w+/)?.[0])).toEqual([
      'bg-theme-danger',
      'bg-theme-text',
    ]);
    const heights = parts.map((part) => Number.parseFloat(part.style.height));
    expect(heights[0] + heights[1]).toBeCloseTo(100);
    expect(columns[0].querySelector('[aria-hidden="true"]')).toBeNull();
    const chart = screen.getByTestId('server-stats-days');
    expect(chart).toHaveTextContent('Tallest day: 11');
    expect(within(chart).getByText('Made')).toBeInTheDocument();
    expect(within(chart).getByText('Failed')).toBeInTheDocument();
  });

  it('lists why songs failed by cause, the commonest first', async () => {
    await openUnlocked();

    const rows = within(screen.getByTestId('server-stats-failures')).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('The video is private, removed or blocked');
    expect(rows[0]).toHaveTextContent('2 times');
    expect(rows[1]).toHaveTextContent('YouTube asked for a sign-in');
  });

  it('names the songs that failed: whose, where they stopped and why', async () => {
    await openUnlocked();

    const rows = within(screen.getByTestId('server-stats-failed-songs')).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Jolene, Dolly Parton');
    expect(rows[0]).toHaveTextContent(`made by Sam, ${momentWords(A_FRIDAY_NIGHT - 3600)}`);
    expect(rows[0]).toHaveTextContent('Failed while downloading. YouTube asked for a sign-in.');
    expect(rows[0]).toHaveTextContent('Sign in to confirm you’re not a bot');
    // It failed before it had a name or said where it was
    expect(rows[1]).toHaveTextContent('A song with no name yet');
    expect(rows[1]).toHaveTextContent('made by Jo');
    expect(rows[1]).not.toHaveTextContent('Failed while');
    expect(rows[1]).toHaveTextContent('The video is private, removed or blocked.');
  });

  it('names the ready songs that came out with less than was asked for', async () => {
    await openUnlocked();

    expect(screen.getByTestId('server-stats-fell-back-counts')).toHaveTextContent(
      '2 songs got Fast stems, 1 song got lyrics written by ear.'
    );
    const rows = within(screen.getByTestId('server-stats-fell-back')).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Dancing Queen, ABBA');
    expect(rows[0]).toHaveTextContent('made by Jo');
    expect(rows[0]).toHaveTextContent('Fast stems, lyrics by ear.');
    expect(rows[1]).toHaveTextContent('Wagon Wheel');
    expect(rows[1]).toHaveTextContent('Fast stems.');
  });

  it('draws neither list for a server older than them', async () => {
    const stats = serverStats();
    delete stats.activity.failed_songs;
    delete stats.activity.fell_back;
    server.stats = stats;
    await openUnlocked();

    expect(screen.getByTestId('server-stats-failures')).toBeInTheDocument();
    expect(screen.queryByTestId('server-stats-failed-songs')).toBeNull();
    expect(screen.queryByTestId('server-stats-fell-back')).toBeNull();
  });
});

describe('the cloud and the disk', () => {
  it('adds up how long the cloud machines ran, by what they did', async () => {
    await openUnlocked();

    const rows = section('cloud').getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Separating stems, on the cloud GPU');
    expect(rows[0]).toHaveTextContent('25 min in 12 runs');
    expect(rows[1]).toHaveTextContent('7 min in 3 runs');
    expect(section('cloud').getByText(/in all since counting began/)).toHaveTextContent(
      '2 h in all'
    );
  });

  it('leaves the cloud out on a server that never used it', async () => {
    server.stats = {
      ...serverStats(),
      activity: { ...serverStats().activity, cloud_all: [], cloud_last_30_days: [] },
    };
    await openUnlocked();

    expect(screen.queryByTestId('server-stats-cloud')).toBeNull();
  });

  it('says the cloud app is the one this server expects, and when it last answered', async () => {
    await openUnlocked();

    expect(section('cloud').getByTestId('cloud-app-current')).toHaveTextContent(
      `The cloud app is version 4, the one this server expects (it last answered ${momentWords(
        A_FRIDAY_NIGHT - 1800
      )}).`
    );
    expect(section('cloud').queryByRole('alert')).toBeNull();
  });

  it('says to deploy a cloud app that is older than the server', async () => {
    server.stats = { ...serverStats(), cloud_app: cloudAppOlder() };
    await openUnlocked();

    const alert = section('cloud').getByRole('alert');
    expect(alert).toHaveTextContent(
      'The cloud app is older than this server: it is version 3, and this server expects version 4.'
    );
    expect(alert).toHaveTextContent('modal deploy gpu/modal_app.py');
  });

  it('says so of a cloud app deployed before it had a version', async () => {
    server.stats = { ...serverStats(), cloud_app: cloudAppOlder(0) };
    await openUnlocked();

    expect(section('cloud').getByRole('alert')).toHaveTextContent(
      'it was deployed before it had a version, and this server expects version 4'
    );
  });

  it('says an older cloud app even where no cloud run is left in the log', async () => {
    server.stats = {
      ...serverStats(),
      activity: { ...serverStats().activity, cloud_all: [], cloud_last_30_days: [] },
      cloud_app: cloudAppOlder(),
    };
    await openUnlocked();

    expect(section('cloud').getByRole('alert')).toHaveTextContent('older than this server');
  });

  it('says when the server is behind its cloud app', async () => {
    server.stats = {
      ...serverStats(),
      cloud_app: { expected: 4, deployed: 5, seen_at: A_FRIDAY_NIGHT, state: 'newer' },
    };
    await openUnlocked();

    expect(section('cloud').getByTestId('cloud-app-newer')).toHaveTextContent(
      'The cloud app is version 5, newer than the version 4 this server expects.'
    );
  });

  it.each([
    ['a server from before the version', undefined],
    ['a server whose cloud has not answered', { expected: 4, deployed: null, state: 'unknown' }],
  ])('says nothing of the cloud app on %s', async (_which, cloud_app) => {
    server.stats = { ...serverStats(), cloud_app };
    await openUnlocked();

    expect(section('cloud').getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(section('cloud').queryByText(/The cloud app/)).toBeNull();
  });

  it('says nothing of a limit on cloud time where the owner set none', async () => {
    await openUnlocked();

    expect(section('cloud').queryByTestId('cloud-limit')).toBeNull();
  });

  it('says how much of the day’s cloud time is used', async () => {
    server.stats = {
      ...serverStats(),
      cloud_limit: { minutes: 90, used_seconds: 42 * 60, reached: false, clears_at: null },
    };
    await openUnlocked();

    const line = section('cloud').getByTestId('cloud-limit');
    expect(line).toHaveTextContent(
      'In the last 24 hours the cloud ran 42 min of the 1 h 30 min it may in a day (the limit in Server settings).'
    );
    expect(line).not.toHaveAttribute('role');
  });

  it('says when the cloud has run its limit, what happens meanwhile and until when', async () => {
    const clearsAt = A_FRIDAY_NIGHT + 5 * 3600;
    server.stats = {
      ...serverStats(),
      cloud_limit: { minutes: 60, used_seconds: 62 * 60, reached: true, clears_at: clearsAt },
    };
    await openUnlocked();

    const line = section('cloud').getByRole('status');
    expect(line).toHaveTextContent(
      'The cloud has run its limit for a day: 1 h 2 min of 1 h in the last 24 hours.'
    );
    expect(line).toHaveTextContent(`No new job is sent to it until about ${momentWords(clearsAt)}`);
    expect(line).toHaveTextContent('stems are made with Fast here, videos render here');
  });

  it('says what fills the disk and how much is free', async () => {
    await openUnlocked();

    expect(figure('disk', 'Used by the studio')).toHaveTextContent('12 GB');
    expect(figure('disk', 'Free on the disk')).toHaveTextContent('18 GB');
    expect(figure('disk', 'Free on the disk')).toHaveTextContent('of 40 GB');
    const rows = within(screen.getByTestId('server-stats-folders')).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Stems');
    expect(rows[0]).toHaveTextContent('8 GB in 480 files');
    expect(section('disk').queryByRole('alert')).toBeNull();
  });

  it('warns when the disk is too full for new songs', async () => {
    const stats = serverStats();
    server.stats = { ...stats, disk: { ...stats.disk, disk_free: 1024 ** 3 } };
    await openUnlocked();

    expect(section('disk').getByRole('alert')).toHaveTextContent(
      'The disk is nearly full: the server takes no new songs below 2 GB free.'
    );
  });
});

describe('YouTube', () => {
  it('counts what was asked of YouTube and what failed', async () => {
    await openUnlocked();

    expect(figure('youtube', 'Searches')).toHaveTextContent('140');
    expect(figure('youtube', 'Songs downloaded')).toHaveTextContent('9');
    expect(figure('youtube', 'Songs downloaded')).toHaveTextContent('1 failed');
    expect(figure('youtube', 'Karaoke videos copied')).toHaveTextContent('4');
    expect(figure('youtube', 'House music fetched')).toHaveTextContent('0');
    expect(section('youtube').queryByRole('alert')).toBeNull();
    expect(section('youtube').queryByRole('status')).toBeNull();
  });

  it('says which yt-dlp is installed and how old it is', async () => {
    await openUnlocked();

    expect(
      section('youtube').getByText(
        `Counted since the server started. It asks with yt-dlp 2025.11.14, released ${dayWords(
          '2025-11-14'
        )} (21 days ago).`
      )
    ).toBeInTheDocument();
  });

  it('says so when downloads have stopped, with what yt-dlp said', async () => {
    server.stats = { ...serverStats(), youtube: youTubeFailing() };
    await openUnlocked();

    const alert = section('youtube').getByRole('alert');
    expect(alert).toHaveTextContent(
      `Songs downloaded: the last 5 failed, since ${momentWords(
        A_FRIDAY_NIGHT - 5400
      )}. An update of the server installs the newest yt-dlp, which is the usual cure.`
    );
    expect(alert).toHaveTextContent('[youtube] dQw4w9WgXcQ: Requested format is not available');
    // Searches still answer, and say nothing
    expect(section('youtube').getAllByRole('alert')).toHaveLength(1);
  });

  it('calls a yt-dlp of three months old', async () => {
    server.stats = { ...serverStats(), youtube: youTubeFailing() };
    await openUnlocked();

    expect(section('youtube').getByRole('status')).toHaveTextContent(
      'That is old. YouTube changes every few weeks, and a yt-dlp this old often stops ' +
        'downloading: an update of the server installs the newest.'
    );
  });

  it('says that nothing was asked on a server just started', async () => {
    server.stats = emptyServerStats();
    await openUnlocked();

    expect(
      section('youtube').getByText('Nothing has been asked of YouTube since the server started.')
    ).toBeInTheDocument();
    expect(section('youtube').queryByText('Searches')).toBeNull();
    expect(section('youtube').getByText(/^It asks with yt-dlp 2025\.11\.14/)).toBeInTheDocument();
  });

  it('is left out for a server that says nothing of YouTube', async () => {
    const { youtube: _unsaid, ...older } = serverStats();
    server.stats = older;
    await openUnlocked();

    expect(screen.queryByTestId('server-stats-youtube')).toBeNull();
    expect(screen.getByRole('heading', { name: 'The disk' })).toBeInTheDocument();
  });

  it('reads past what it does not know', async () => {
    server.stats = {
      ...serverStats(),
      youtube: {
        version: 7,
        kinds: [{ kind: 'livestream', worked: 3 }, 'noise', { kind: 'search', worked: '9' }],
      },
    };
    await openUnlocked();

    expect(section('youtube').queryByText('livestream')).toBeNull();
    expect(
      section('youtube').getByText('Nothing has been asked of YouTube since the server started.')
    ).toBeInTheDocument();
  });
});

describe('the shows', () => {
  it('counts every room together and names each room', async () => {
    await openUnlocked();

    expect(figure('shows', 'Songs sung')).toHaveTextContent('42');
    expect(figure('shows', 'Singers')).toHaveTextContent('17');
    const songs = section('shows').getByRole('list', { name: 'The songs sung most at shows' });
    expect(within(songs).getAllByRole('listitem')[0]).toHaveTextContent('Dancing Queen ABBA');
    expect(section('shows').getByText(/Every room together/)).toHaveTextContent(
      'main 60, back-bar 12.'
    );
  });
});

describe('feedback and browser errors', () => {
  it('lists a note and a browser error, and lets the owner dismiss the note', async () => {
    const user = userEvent.setup();
    await openUnlocked();

    const reports = section('reports');
    expect(reports.getByText('The search could not find the song I wanted.')).toBeInTheDocument();
    expect(reports.getByText('Cannot read properties of null')).toBeInTheDocument();

    await user.click(
      reports.getByRole('button', { name: 'Dismiss: The search could not find the song I wanted.' })
    );
    await waitFor(() =>
      expect(reports.queryByText('The search could not find the song I wanted.')).toBeNull()
    );
  });
});

describe('a server just installed', () => {
  it('says what will be counted instead of drawing empty lists', async () => {
    server.stats = emptyServerStats();
    await openUnlocked();

    expect(figure('library', 'Songs')).toHaveTextContent('0');
    expect(section('library').queryByRole('list')).toBeNull();
    expect(figure('work', 'A song takes')).toHaveTextContent('No song yet');
    expect(section('work').getByText(/Nothing has been counted yet/)).toBeInTheDocument();
    expect(screen.queryByTestId('server-stats-failures')).toBeNull();
    expect(screen.queryByTestId('server-stats-failed-songs')).toBeNull();
    expect(screen.queryByTestId('server-stats-fell-back')).toBeNull();
    expect(screen.queryByTestId('server-stats-folders')).toBeNull();
    expect(section('shows').getByText(/No show has sung a song yet/)).toBeInTheDocument();
    // No day has anything, so the chart needs no key
    expect(within(screen.getByTestId('server-stats-days')).queryByText('Failed')).toBeNull();
  });
});

describe('its footer', () => {
  it('counts again on request', async () => {
    const user = userEvent.setup();
    await openUnlocked();
    expect(server.statsRequests).toHaveLength(1);

    const stats = serverStats() as ServerStats;
    server.stats = { ...stats, library: { ...stats.library, songs: 121 } };
    await user.click(screen.getByRole('button', { name: 'Count again' }));

    await waitFor(() => expect(figure('library', 'Songs')).toHaveTextContent('121'));
    expect(server.statsRequests).toHaveLength(2);
  });

  it('goes to Server settings where the studio offers that', async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    await openUnlocked({ onOpenSettings });

    await user.click(screen.getByRole('button', { name: 'Server settings' }));

    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('says which version is running, and since when', async () => {
    await openUnlocked();

    expect(screen.getByText(/Karaoke Studio 2\.14\.0, running since .*2025/)).toBeInTheDocument();
  });

  it('closes', async () => {
    const user = userEvent.setup();
    const onClose = await openUnlocked();

    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('on a phone', () => {
  it('fits the screen', async () => {
    setTestViewport(375);
    await openUnlocked({ onOpenSettings: vi.fn() });

    assertZeroHorizontalOverflow(screen.getByRole('dialog', { name: 'Server stats' }), 375);
  });
});

describe('whether the owner would be told', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it('says alerts are on and where they go, never the address', async () => {
    await openUnlocked();

    expect(section('alerts').getByText(/Alerts are on, and go to ntfy\.sh\./)).toBeInTheDocument();
    expect(section('alerts').queryByTestId('server-stats-alerts-off')).toBeNull();
  });

  it('sends a test when asked and says it went', async () => {
    await openUnlocked();

    await userEvent.click(section('alerts').getByRole('button', { name: 'Send a test' }));

    expect(await section('alerts').findByRole('status')).toHaveTextContent(
      'Sent. It should be on your phone now.'
    );
    expect(server.testAlerts).toBe(1);
  });

  it('says so when the alert address did not take the test', async () => {
    server.testAlertAnswer = () => json({ sent: false, to: 'ntfy.sh' });
    await openUnlocked();

    await userEvent.click(section('alerts').getByRole('button', { name: 'Send a test' }));

    expect(await section('alerts').findByRole('alert')).toHaveTextContent(
      'The alert address did not take the message.'
    );
  });

  it('shows the server’s own words when it refuses the test', async () => {
    server.testAlertAnswer = () => json({ detail: 'Alerts are off. Set ALERT_WEBHOOK_URL.' }, 409);
    await openUnlocked();

    await userEvent.click(section('alerts').getByRole('button', { name: 'Send a test' }));

    expect(await section('alerts').findByRole('alert')).toHaveTextContent(
      'Alerts are off. Set ALERT_WEBHOOK_URL.'
    );
  });

  it('says alerts are off, what that means and what to set, with no test to send', async () => {
    server.stats = { ...serverStats(), watch: alertsOff() };
    await openUnlocked();

    const off = section('alerts').getByTestId('server-stats-alerts-off');
    expect(off).toHaveTextContent('Alerts are off, so nothing tells you when a song fails');
    expect(off).toHaveTextContent('ALERT_WEBHOOK_URL');
    expect(section('alerts').queryByRole('button', { name: 'Send a test' })).toBeNull();
    expect(server.testAlerts).toBe(0);
  });

  it('says when the daily check last ran and that it passed', async () => {
    await openUnlocked();

    expect(section('alerts').getByTestId('server-stats-daily-check')).toHaveTextContent(
      `last ran ${momentWords(A_FRIDAY_NIGHT + 8 * 3600)} and passed.`
    );
  });

  it('says what failed in a daily check that failed', async () => {
    server.stats = {
      ...serverStats(),
      watch: {
        ...alertsOn(),
        daily_check: {
          at: A_FRIDAY_NIGHT,
          ok: false,
          failed: 'download: Sign in to confirm',
          quiet: false,
        },
      },
    };
    await openUnlocked();

    expect(section('alerts').getByTestId('server-stats-daily-check')).toHaveTextContent(
      `last ran ${momentWords(A_FRIDAY_NIGHT)} and failed.`
    );
    expect(section('alerts').getByText('download: Sign in to confirm')).toBeInTheDocument();
  });

  it('says a daily check that never ran has not run', async () => {
    server.stats = { ...serverStats(), watch: alertsOff() };
    await openUnlocked();

    expect(section('alerts').getByTestId('server-stats-daily-check')).toHaveTextContent(
      'has not run on this server yet'
    );
  });

  it('says when the updater last ran and what it came to', async () => {
    await openUnlocked();

    expect(section('alerts').getByTestId('server-stats-updater')).toHaveTextContent(
      `The updater last ran ${momentWords(A_FRIDAY_NIGHT + 9 * 3600)}.`
    );
    expect(
      section('alerts').getByText('Already at abc1234; nothing to update')
    ).toBeInTheDocument();
  });

  it('says so when the updater’s last run did not end well', async () => {
    server.stats = {
      ...serverStats(),
      watch: {
        ...alertsOn(),
        updater: { at: A_FRIDAY_NIGHT, status: 1, note: 'The build failed', quiet: false },
      },
    };
    await openUnlocked();

    expect(section('alerts').getByTestId('server-stats-updater')).toHaveTextContent(
      `The updater last ran ${momentWords(A_FRIDAY_NIGHT)} and did not end well.`
    );
    expect(section('alerts').getByText('The build failed')).toBeInTheDocument();
  });

  it('warns when the updater has stopped reporting', async () => {
    server.stats = {
      ...serverStats(),
      watch: {
        ...alertsOn(),
        updater: { at: A_FRIDAY_NIGHT, status: 0, note: 'nothing to update', quiet: true },
      },
    };
    await openUnlocked();

    expect(section('alerts').getByText(/its timer may have stopped/)).toBeInTheDocument();
  });

  it('warns when the daily check has stopped running', async () => {
    server.stats = {
      ...serverStats(),
      watch: {
        ...alertsOn(),
        daily_check: { at: A_FRIDAY_NIGHT, ok: true, failed: '', quiet: true },
      },
    };
    await openUnlocked();

    expect(section('alerts').getByText(/It should run every day/)).toBeInTheDocument();
  });

  it('says no updater has reported on a server without one', async () => {
    server.stats = { ...serverStats(), watch: alertsOff() };
    await openUnlocked();

    expect(section('alerts').getByTestId('server-stats-updater')).toHaveTextContent(
      'No updater has reported in on this server.'
    );
    expect(section('alerts').queryByText(/its timer may have stopped/)).toBeNull();
  });

  it('says nothing of the updater for a server that says nothing of it', async () => {
    const { updater: _updater, ...watch } = alertsOn();
    server.stats = { ...serverStats(), watch };
    await openUnlocked();

    expect(section('alerts').queryByTestId('server-stats-updater')).toBeNull();
    expect(section('alerts').getByTestId('server-stats-daily-check')).toBeInTheDocument();
  });

  it('shows no alerts section for a server that says nothing of them', async () => {
    const { watch: _watch, ...older } = serverStats();
    server.stats = older;
    await openUnlocked();

    expect(screen.queryByTestId('server-stats-alerts')).toBeNull();
    expect(screen.getByRole('heading', { name: 'The library' })).toBeInTheDocument();
  });
});
