/**
 * The host screen's Stats button: it opens the room's stats over the night, which carries on
 * behind them, and it is there only where the server keeps the night (and so counts it).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowApp } from '../../components/show/ShowApp';
import { ShowScreen } from '../../components/show/ShowScreen';
import { SAVE_DELAY_MS } from '../../hooks/useShowSync';
import { ToastProvider } from '../../hooks/useToast';
import { setAuthToken, setShowToken } from '../../api';
import { SHOW_QUEUE_STORAGE_KEY } from '../../utils/showQueue';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { VIDEO, installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { showStats } from '../helpers/statsFixtures';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

let server: FakeShowServer;
/** Every question the stats page asked the server. */
let asked: URLSearchParams[];
let sung: number;

beforeEach(() => {
  asked = [];
  sung = 20;
  installFakeLocks();
  installFakeYouTube();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = installFakeShowServer((url) => {
    if (url === '/api/auth/status') {
      return json({ auth_required: false, authenticated: true, show: false });
    }
    if (url.startsWith('/api/show/videos/')) {
      return json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true });
    }
    if (url.startsWith('/api/show/stats')) {
      const params = new URL(url, 'http://studio').searchParams;
      asked.push(params);
      return json({ ...showStats(Number(params.get('days'))), songs: sung });
    }
    return undefined;
  });
  localStorage.setItem(
    SHOW_QUEUE_STORAGE_KEY,
    JSON.stringify([{ id: 'a', singer: 'Ana', status: 'waiting', source: VIDEO }])
  );
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  removeFakeLocks();
  removeFakeYouTube();
  setAuthToken(null);
  setShowToken(null);
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

async function openHostScreen(address = '/?show=1') {
  window.history.replaceState(null, '', address);
  render(
    <ToastProvider>
      <ShowApp />
    </ToastProvider>
  );
  await screen.findByRole('heading', { name: 'Add a singer' });
}

describe('where the server keeps the night', () => {
  it('opens the room’s stats over the host screen', async () => {
    await openHostScreen();
    await pass(SAVE_DELAY_MS + 50);

    await user().click(screen.getByRole('button', { name: 'Stats' }));

    const page = await screen.findByRole('dialog', { name: 'Show stats' });
    expect(await within(page).findByTestId('show-stats-figures')).toHaveTextContent('20');
    expect(asked).toHaveLength(1);
    expect(asked[0].get('room')).toBe('main');
    expect(asked[0].get('days')).toBe('1');
    // The night is still there behind it
    expect(screen.getByRole('heading', { name: 'Add a singer', hidden: true })).toBeInTheDocument();
  });

  it('asks for the numbers of the room this screen runs', async () => {
    await openHostScreen('/?show=1&room=back-bar');
    await pass(SAVE_DELAY_MS + 50);

    await user().click(screen.getByRole('button', { name: 'Stats' }));

    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].get('room')).toBe('back-bar');
  });

  it('asks nothing until the page is opened', async () => {
    await openHostScreen();
    await pass(SAVE_DELAY_MS + 50);

    expect(server.saves).toHaveLength(1);
    expect(asked).toHaveLength(0);
  });

  it('reads the numbers again when the night is saved while the page is open', async () => {
    await openHostScreen();
    await pass(SAVE_DELAY_MS + 50);
    await user().click(screen.getByRole('button', { name: 'Stats' }));
    const page = await screen.findByRole('dialog', { name: 'Show stats' });
    await within(page).findByTestId('show-stats-figures');
    expect(asked).toHaveLength(1);

    // The night changes behind the page (as when the song on stage ends) and is saved
    sung = 21;
    await user().click(screen.getByRole('switch', { name: /Take turns/, hidden: true }));
    await pass(SAVE_DELAY_MS + 50);

    expect(server.saves).toHaveLength(2);
    await waitFor(() => expect(asked).toHaveLength(2));
    await waitFor(() =>
      expect(within(page).getByTestId('show-stats-figures')).toHaveTextContent('21')
    );
  });

  it('closes back to the night', async () => {
    await openHostScreen();
    await user().click(screen.getByRole('button', { name: 'Stats' }));
    const page = await screen.findByRole('dialog', { name: 'Show stats' });

    await user().click(within(page).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Show stats' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Stats' })).toBeInTheDocument();
  });
});

describe('a host screen whose night is only in this browser', () => {
  it('offers no stats: nothing counts its songs', async () => {
    render(
      <ToastProvider>
        <ShowScreen />
      </ToastProvider>
    );
    await screen.findByRole('heading', { name: 'Add a singer' });

    expect(screen.queryByRole('button', { name: 'Stats' })).toBeNull();
    expect(asked).toHaveLength(0);
  });
});
