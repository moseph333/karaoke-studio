/**
 * Whose show "Run a show" opens. A server keeps a main show, the house's, and anybody who
 * can open the host screen landed in it: a friend hosting at home found the owner's queue,
 * code and house music. A browser that has never run a show here is asked once, when the
 * server already keeps a night somebody else made: carry on with the main show, or run a
 * show of its own, in a room named after its nickname. The answer is remembered, and "Run
 * a show" opens that room from then on.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowApp } from '../../components/show/ShowApp';
import { ToastProvider } from '../../hooks/useToast';
import { NIGHT_RETRY_MS, NIGHT_WAIT_MS } from '../../hooks/useShowNight';
import { setAuthToken, setAuthUser, setShowToken } from '../../api';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue } from '../../utils/showQueue';
import { SHOW_SYNC_STORAGE_KEY } from '../../utils/showNight';
import {
  MAIN_ROOM,
  SHOW_ROOM_STORAGE_KEY,
  ownRoomName,
  rememberRoom,
  rememberedRoom,
} from '../../utils/showRoom';
import { openShowRoom, showUrl } from '../../utils/stageWindowOpen';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { VIDEO, installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';

// Leaving for another room is a page load, which jsdom does not do
vi.mock('../../utils/stageWindowOpen', async (original) => ({
  ...(await original<typeof import('../../utils/stageWindowOpen')>()),
  openShowRoom: vi.fn(),
}));

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const entry = (id: string, singer: string, status: ShowQueue[number]['status'] = 'waiting') => ({
  id,
  singer,
  status,
  source: VIDEO,
});

let server: FakeShowServer;

beforeEach(() => {
  installFakeLocks();
  installFakeYouTube();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(openShowRoom).mockClear();
  // A browser that has never run a show here: `tests/setup.ts` says otherwise for every
  // other test
  localStorage.removeItem(SHOW_ROOM_STORAGE_KEY);
  server = installFakeShowServer((url) => {
    if (url === '/api/auth/status') {
      return json({ auth_required: false, authenticated: true, show: false });
    }
    if (url.startsWith('/api/show/videos/')) {
      return json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true });
    }
    return undefined;
  });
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

function openHostScreen() {
  return render(
    <ToastProvider>
      <ShowApp />
    </ToastProvider>
  );
}

const hostScreen = () => screen.findByRole('heading', { name: 'Add a singer' });
const question = () => screen.findByTestId('show-which');
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

/** The owner's night, kept on the server: two waiting, one sung. */
function theHouseHasANight() {
  server.night = {
    ...server.night,
    rev: 7,
    title: 'Friday at Joe’s',
    saved_at: Math.floor(Date.now() / 1000) - 3600,
    queue: [entry('a', 'Ana', 'done'), entry('b', 'Bo'), entry('c', 'Cy')],
  };
}

describe('a browser that has never run a show here', () => {
  it('is asked whose show it is before it touches the one the server keeps', async () => {
    theHouseHasANight();
    openHostScreen();

    const asked = await question();
    expect(asked).toHaveTextContent('Friday at Joe’s');
    expect(asked).toHaveTextContent('2 waiting, 1 sung');
    expect(screen.queryByRole('heading', { name: 'Add a singer' })).not.toBeInTheDocument();
    // It has not said it is the host: the owner's screen, opened a moment later, would have
    // been told the show runs elsewhere
    await pass(NIGHT_WAIT_MS + NIGHT_RETRY_MS);
    expect(server.beats).toEqual([]);
    expect(server.saves).toEqual([]);
    // Asked on the page, not in a dialog over it, and with one lit choice
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Run a show of my own',
      'Carry on with the main show',
    ]);
  });

  it('carries on with the main show when it says so, and is not asked again', async () => {
    theHouseHasANight();
    const first = openHostScreen();
    await user().click(
      within(await question()).getByRole('button', { name: 'Carry on with the main show' })
    );

    await hostScreen();
    expect(screen.getByRole('region', { name: /^Queue/ })).toHaveTextContent('Bo');
    expect(rememberedRoom()).toBe(MAIN_ROOM);
    expect(openShowRoom).not.toHaveBeenCalled();

    // Another day, with nothing of the show left in this browser but the answer
    first.unmount();
    localStorage.removeItem(SHOW_QUEUE_STORAGE_KEY);
    localStorage.removeItem(SHOW_SYNC_STORAGE_KEY);
    openHostScreen();
    await hostScreen();
    expect(screen.queryByTestId('show-which')).not.toBeInTheDocument();
  });

  it('runs a show of its own in a room named after its nickname', async () => {
    theHouseHasANight();
    setAuthUser('Dana');
    openHostScreen();

    await user().click(
      within(await question()).getByRole('button', { name: 'Run a show of my own' })
    );

    expect(openShowRoom).toHaveBeenCalledWith('dana');
    // Nothing of the main show was touched on the way out
    expect(server.beats).toEqual([]);
    expect(server.saves).toEqual([]);
  });

  it('is not asked on a server nobody has run a show on: its show is the main one', async () => {
    openHostScreen();

    await hostScreen();
    expect(screen.queryByTestId('show-which')).not.toBeInTheDocument();
    expect(rememberedRoom()).toBe(MAIN_ROOM);
  });

  it('is not asked in a room its address names', async () => {
    theHouseHasANight();
    window.history.replaceState(null, '', '/?show=1&room=dana');
    openHostScreen();

    await hostScreen();
    expect(screen.queryByTestId('show-which')).not.toBeInTheDocument();
    // That room is the one "Run a show" opens from now on
    expect(rememberedRoom()).toBe('dana');
  });

  it('is asked when the server answers late, before it takes the night up', async () => {
    theHouseHasANight();
    server.away = true;
    openHostScreen();
    await pass(2 * NIGHT_WAIT_MS + 100);
    await hostScreen();

    server.away = false;
    await pass(NIGHT_RETRY_MS + 50);

    expect(await question()).toHaveTextContent('Friday at Joe’s');
    expect(server.beats).toEqual([]);
  });
});

describe('a browser that has run the main show before', () => {
  it('opens it as it always did', async () => {
    theHouseHasANight();
    // From before the question existed: nothing remembered, but the show's own notes are here
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(server.night.queue));
    localStorage.setItem(SHOW_SYNC_STORAGE_KEY, JSON.stringify({ rev: 7, dirty: false }));
    openHostScreen();

    await hostScreen();
    expect(screen.queryByTestId('show-which')).not.toBeInTheDocument();
    expect(rememberedRoom()).toBe(MAIN_ROOM);
  });
});

describe('“Run a show” on the home screen', () => {
  it('opens the main show until this browser has run another', () => {
    expect(showUrl()).toBe('/?show=1');

    rememberRoom('dana');
    expect(showUrl()).toBe('/?show=1&room=dana');

    rememberRoom(MAIN_ROOM);
    expect(showUrl()).toBe('/?show=1');
  });

  it('forgets a remembered room that could not be one', () => {
    localStorage.setItem(SHOW_ROOM_STORAGE_KEY, '../etc');

    expect(rememberedRoom()).toBeNull();
    expect(showUrl()).toBe('/?show=1');
  });
});

describe('a room of somebody’s own', () => {
  it.each([
    ['Dana', 'dana'],
    ['  Dana  Reyes ', 'dana-reyes'],
    ['José & Zoë!', 'jose-zoe'],
    ['DJ_K3V', 'dj-k3v'],
    ['x'.repeat(50), 'x'.repeat(32)],
  ])('is named after the nickname %s', (nickname, room) => {
    expect(ownRoomName(nickname)).toBe(room);
  });

  it('is never the main room', () => {
    expect(ownRoomName('Main')).toBe('main-show');
  });

  it.each(['Friend', '', '!!!', '日本語'])(
    'gets a name of its own when the nickname %j says nothing',
    (nickname) => {
      const room = ownRoomName(nickname);

      expect(room).toMatch(/^show-[a-z0-9]{1,6}$/);
      expect(ownRoomName(nickname)).not.toBe(room);
    }
  );
});
