/**
 * The night on the server: the host screen saves its queue there, another computer finds
 * it, one screen is the host across devices, a venue whose connection drops carries on, and
 * guests' sign-ups reach the host, who adds them or turns them away. A song its singer took
 * back from their phone comes off the queue, and the host can put it back.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowApp } from '../../components/show/ShowApp';
import { ToastProvider } from '../../hooks/useToast';
import { HOST_BEAT_MS, SAVE_DELAY_MS } from '../../hooks/useShowSync';
import { TURN_AWAY_UNDO_MS } from '../../hooks/useTurnAway';
import { ELSEWHERE_POLL_MS, NIGHT_RETRY_MS, NIGHT_WAIT_MS } from '../../hooks/useShowNight';
import { setAuthToken, setShowToken } from '../../api';
import {
  SHOW_QUEUE_STORAGE_KEY,
  SHOW_SAVED_AT_STORAGE_KEY,
  type ShowQueue,
} from '../../utils/showQueue';
import {
  SHOW_HOST_ID_STORAGE_KEY,
  SHOW_SYNC_STORAGE_KEY,
  loadShowSync,
  startsFromServer,
  type ShowNight,
} from '../../utils/showNight';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { VIDEO, installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';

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
  const view = render(
    <ToastProvider>
      <ShowApp />
    </ToastProvider>
  );
  return { close: () => view.unmount() };
}

const hostScreen = () => screen.findByRole('heading', { name: 'Add a singer' });
const waitingNames = () =>
  within(screen.getByRole('region', { name: /^Queue/ }))
    .queryAllByRole('listitem')
    .map((row) => row.textContent ?? '');
/** Who is waiting, in order, by the names these tests use. */
const NAMES = ['Ana', 'Bo', 'Cy', 'Dana', 'Eli', 'Zed', 'New'];
const waitingSingers = () =>
  waitingNames().map((row) => NAMES.find((name) => row.includes(name)) ?? row);
const last = <T,>(list: T[]): T => list[list.length - 1];
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

async function addSinger(name: string) {
  const typing = user();
  await typing.type(screen.getByRole('textbox', { name: 'Singer' }), name);
  await typing.click(screen.getByRole('tab', { name: 'Library' }));
}

describe('which copy of the night a host screen starts from', () => {
  const night = (rev: number, savedAt = 1000): ShowNight => ({
    rev,
    title: 'Friday',
    theme: '',
    turns: true,
    wheel: 'both',
    queue: [entry('a', 'Ana')],
    savedAt,
    signup: {
      open: false,
      auto: false,
      on_stage: true,
      code: '',
      limit: 3,
      first_timers: false,
      lastCall: null,
    },
    inbox: [],
    hostHere: true,
  });
  const here = (queue: ShowQueue, sync: { rev: number; dirty: boolean } | null, savedAt = 0) => ({
    queue,
    savedAt,
    sync,
  });

  it('is this browser’s while the server has none or the same one', () => {
    expect(startsFromServer(null, here([entry('a', 'Ana')], null))).toBe(false);
    expect(startsFromServer(night(0), here([entry('a', 'Ana')], null))).toBe(false);
    expect(startsFromServer(night(4), here([entry('a', 'Ana')], { rev: 4, dirty: true }))).toBe(
      false
    );
  });

  it('is the server’s once another screen has saved, or this browser has nothing', () => {
    expect(startsFromServer(night(5), here([entry('a', 'Ana')], { rev: 4, dirty: false }))).toBe(
      true
    );
    expect(startsFromServer(night(5), here([], null))).toBe(true);
    expect(startsFromServer(night(5), here([entry('z', 'Zed')], null))).toBe(true);
  });

  it('is this browser’s when the night was run from here while the server was away', () => {
    const ranHere = here([entry('a', 'Ana')], { rev: 3, dirty: true }, 2_000_000);

    expect(startsFromServer(night(5, 1000), ranHere)).toBe(false);
    // Unless the server's copy is the later one
    expect(startsFromServer(night(5, 3000), ranHere)).toBe(true);
  });
});

describe('the night’s theme and the server’s copy', () => {
  it('saves the theme the host picks, and takes it off again', async () => {
    openHostScreen();
    await hostScreen();
    await pass(SAVE_DELAY_MS + 50);
    expect(last(server.saves)).toMatchObject({ theme: '' });

    await user().selectOptions(screen.getByLabelText('Theme of the night'), 'Christmas');
    await pass(SAVE_DELAY_MS + 50);

    expect(last(server.saves)).toMatchObject({ theme: 'christmas' });
    expect(server.night.theme).toBe('christmas');

    await user().selectOptions(screen.getByLabelText('Theme of the night'), 'No theme');
    await pass(SAVE_DELAY_MS + 50);

    expect(last(server.saves)).toMatchObject({ theme: '' });
    expect(server.night.theme).toBe('');
  });

  it('saves what the roulette’s wheel holds', async () => {
    openHostScreen();
    await hostScreen();
    await pass(SAVE_DELAY_MS + 50);
    expect(last(server.saves)).toMatchObject({ wheel: 'videos' });

    await user().click(screen.getByRole('tab', { name: 'Roulette' }));
    await user().click(screen.getByRole('radio', { name: 'Library' }));
    await pass(SAVE_DELAY_MS + 50);

    expect(last(server.saves)).toMatchObject({ wheel: 'library' });
    expect(server.night.wheel).toBe('library');
  });

  it('opens another computer’s host screen with the wheel the night has', async () => {
    server.night = { ...server.night, rev: 3, wheel: 'both', queue: [entry('a', 'Ana')] };

    openHostScreen();
    await hostScreen();
    await user().click(screen.getByRole('tab', { name: 'Roulette' }));

    expect(screen.getByRole('radio', { name: 'Both' })).toBeChecked();
  });

  it('opens another computer’s host screen in the theme the night has', async () => {
    server.night = { ...server.night, rev: 3, theme: 'halloween', queue: [entry('a', 'Ana')] };

    openHostScreen();
    await hostScreen();

    expect(screen.getByLabelText('Theme of the night')).toHaveValue('halloween');
    expect(document.documentElement).toHaveAttribute('data-show-theme', 'halloween');
  });

  it('reads a theme this version does not have as no theme', async () => {
    server.night = { ...server.night, rev: 3, theme: 'easter', queue: [entry('a', 'Ana')] };

    openHostScreen();
    await hostScreen();

    expect(screen.getByLabelText('Theme of the night')).toHaveValue('');
    expect(document.documentElement).not.toHaveAttribute('data-show-theme');
  });
});

describe('the host screen and the server’s copy', () => {
  it('saves the queue it has, and every change after, on top of the last', async () => {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    openHostScreen();
    await hostScreen();

    await pass(SAVE_DELAY_MS + 50);

    expect(server.saves).toHaveLength(1);
    expect(server.saves[0]).toMatchObject({ rev: 0, title: 'Karaoke night', turns: true });
    expect((server.saves[0].queue as ShowQueue).map((e) => e.singer)).toEqual(['Ana']);
    expect(loadShowSync()).toEqual({ rev: 1, dirty: false });

    await user().click(screen.getByRole('switch', { name: /Take turns/ }));
    await pass(SAVE_DELAY_MS + 50);

    expect(server.saves).toHaveLength(2);
    expect(server.saves[1]).toMatchObject({ rev: 1, turns: false });
    expect(server.night.rev).toBe(2);
  });

  it('opens on the night another computer left on the server', async () => {
    server.night = {
      ...server.night,
      rev: 7,
      title: 'Friday at the bar',
      queue: [entry('a', 'Ana', 'done'), entry('b', 'Bo', 'playing'), entry('c', 'Cy')],
      saved_at: Math.floor(Date.now() / 1000) - 60,
    };
    openHostScreen();
    await hostScreen();

    expect(screen.getByRole('textbox', { name: 'Name of the night' })).toHaveValue(
      'Friday at the bar'
    );
    // The song that was on when that computer went is called again, ahead of who waited
    expect(waitingSingers()).toEqual(['Bo', 'Cy']);
    // The server is told so, once: guests and a remote read from it who is on stage
    await pass(SAVE_DELAY_MS + HOST_BEAT_MS);
    expect(server.saves).toHaveLength(1);
    expect((server.saves[0].queue as ShowQueue).map((e) => [e.singer, e.status])).toEqual([
      ['Ana', 'done'],
      ['Bo', 'waiting'],
      ['Cy', 'waiting'],
    ]);
    expect(JSON.parse(localStorage.getItem(SHOW_QUEUE_STORAGE_KEY)!)).toHaveLength(3);
  });

  it('saves nothing back for a night the server left with nobody on stage', async () => {
    server.night = {
      ...server.night,
      rev: 7,
      queue: [entry('a', 'Ana', 'done'), entry('c', 'Cy')],
      saved_at: Math.floor(Date.now() / 1000) - 60,
    };
    openHostScreen();
    await hostScreen();

    expect(waitingSingers()).toEqual(['Cy']);
    // It is the server's own copy
    await pass(SAVE_DELAY_MS + HOST_BEAT_MS);
    expect(server.saves).toHaveLength(0);
  });

  it('tells the server a song was cut off when this browser reopens on its own queue', async () => {
    const left = [entry('a', 'Ana', 'playing'), entry('b', 'Bo')];
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(left));
    localStorage.setItem(SHOW_HOST_ID_STORAGE_KEY, 'this-pc');
    localStorage.setItem(SHOW_SYNC_STORAGE_KEY, JSON.stringify({ rev: 3, dirty: false }));
    server.host = 'this-pc';
    server.night = { ...server.night, rev: 3, queue: left, saved_at: 1000 };
    openHostScreen();
    await hostScreen();

    expect(waitingSingers()).toEqual(['Ana', 'Bo']);
    await pass(SAVE_DELAY_MS + 50);
    expect(server.saves).toHaveLength(1);
    expect((server.night.queue as ShowQueue).map((e) => e.status)).toEqual(['waiting', 'waiting']);
  });

  it('keeps this browser’s queue when it is the one the server has', async () => {
    const mine = [entry('a', 'Ana'), entry('z', 'Zed')];
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(mine));
    localStorage.setItem(SHOW_SYNC_STORAGE_KEY, JSON.stringify({ rev: 3, dirty: false }));
    server.night = { ...server.night, rev: 3, queue: mine, saved_at: 5 };
    openHostScreen();
    await hostScreen();

    await pass(SAVE_DELAY_MS + 50);

    expect(waitingNames()).toHaveLength(2);
    expect(server.saves).toHaveLength(0);
  });

  it('says how old a night taken from the server is', async () => {
    const lastWeek = Date.now() - 7 * 24 * 60 * 60 * 1000;
    server.night = {
      ...server.night,
      rev: 2,
      queue: [entry('a', 'Ana')],
      saved_at: Math.floor(lastWeek / 1000),
    };
    localStorage.setItem(SHOW_SAVED_AT_STORAGE_KEY, String(Date.now()));
    openHostScreen();
    await hostScreen();

    expect(screen.getByTestId('show-old-queue')).toHaveTextContent(/This queue is from/);
  });
});

describe('a venue whose connection drops', () => {
  it('carries on from its own copy, and saves what changed when the server is back', async () => {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    openHostScreen();
    await hostScreen();
    await pass(SAVE_DELAY_MS + 50);
    expect(server.saves).toHaveLength(1);

    server.away = true;
    await user().click(screen.getByRole('switch', { name: /Take turns/ }));
    await pass(SAVE_DELAY_MS + 50);

    // Not saved, and the browser knows it is ahead of the server
    expect(server.saves).toHaveLength(1);
    expect(loadShowSync()).toEqual({ rev: 1, dirty: true });
    expect(screen.getByRole('heading', { name: 'Add a singer' })).toBeInTheDocument();

    server.away = false;
    await pass(HOST_BEAT_MS + 50);

    await waitFor(() => expect(server.saves).toHaveLength(2));
    expect(server.saves[1]).toMatchObject({ rev: 1, turns: false });
    expect(loadShowSync()).toEqual({ rev: 2, dirty: false });
  });

  it('opens without the server at all', async () => {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (String(input).startsWith('/api/show/')) throw new TypeError('Failed to fetch');
      return answer(input, init);
    });
    openHostScreen();

    await hostScreen();

    expect(waitingNames()).toHaveLength(1);
    // Nothing about phone sign-ups is offered: there is no server copy to take them
    expect(screen.queryByTestId('show-signup-panel')).not.toBeInTheDocument();
  });
});

describe('a server that answers late when the host screen opens', () => {
  /** Opens the host screen while the server is away: it opens on this browser's copy. */
  async function openWithoutTheServer() {
    server.away = true;
    openHostScreen();
    await pass(NIGHT_WAIT_MS + 50);
    await hostScreen();
  }
  const serverIsBack = async () => {
    server.away = false;
    await pass(NIGHT_RETRY_MS + 50);
  };

  it('says sign-up by phone is not ready yet, and that it is still trying', async () => {
    await openWithoutTheServer();

    expect(screen.getByTestId('show-no-server')).toHaveTextContent(
      'The server has not answered yet'
    );
    expect(screen.queryByTestId('show-signup-panel')).not.toBeInTheDocument();
  });

  it('brings sign-up by phone back when the server answers, without starting over', async () => {
    // The same night on both sides: this browser last saved revision 1
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    localStorage.setItem(SHOW_SYNC_STORAGE_KEY, JSON.stringify({ rev: 1, dirty: false }));
    server.night = { ...server.night, rev: 1, queue: [entry('a', 'Ana')] };
    await openWithoutTheServer();
    // What the host does meanwhile: a name half typed, and a switch
    await user().type(screen.getByRole('textbox', { name: 'Singer' }), 'Bo');
    await user().click(screen.getByRole('switch', { name: /Take turns/ }));

    await serverIsBack();

    expect(await screen.findByTestId('show-signup-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('show-no-server')).not.toBeInTheDocument();
    // The screen was not mounted anew: that would stop a song on stage
    expect(screen.getByRole('textbox', { name: 'Singer' })).toHaveValue('Bo');
    // And the night as it stands here is saved on top of the server's
    await pass(SAVE_DELAY_MS + 50);
    await waitFor(() => expect(server.saves.length).toBeGreaterThan(0));
    expect(last(server.saves)).toMatchObject({ rev: 1, turns: false });
    expect(server.host).toBe(localStorage.getItem(SHOW_HOST_ID_STORAGE_KEY));
  });

  it('saves the room’s own sign-up settings, never the ones the screen opened with', async () => {
    // A venue with sign-up open, that adds each singer itself and keeps the code off the TV
    const room = { open: true, auto: false, on_stage: false, code: 'ABCD' };
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    localStorage.setItem(SHOW_SYNC_STORAGE_KEY, JSON.stringify({ rev: 1, dirty: false }));
    server.night = { ...server.night, rev: 1, queue: [entry('a', 'Ana')], signup: room };
    await openWithoutTheServer();
    await user().click(screen.getByRole('switch', { name: /Take turns/ }));

    await serverIsBack();
    await pass(SAVE_DELAY_MS + 50);

    await waitFor(() => expect(server.saves.length).toBeGreaterThan(0));
    // Not for one save: a guest signing up in that moment would be told sign-up is closed
    for (const saved of server.saves) {
      expect(saved.signup).toMatchObject({ open: true, auto: false, on_stage: false });
    }
    expect(server.night.signup).toMatchObject(room);
    expect(screen.getByTestId('show-signup-panel')).toBeInTheDocument();
  });

  it('takes the server’s night when nothing was done here meanwhile', async () => {
    // Another computer ran the show earlier; this browser has nothing of it
    server.night = { ...server.night, rev: 3, queue: [entry('a', 'Ana'), entry('b', 'Bo')] };
    await openWithoutTheServer();
    expect(waitingNames()).toHaveLength(0);

    await serverIsBack();

    await waitFor(() => expect(waitingNames()).toHaveLength(2));
    expect(await screen.findByTestId('show-signup-panel')).toBeInTheDocument();
    // The server's queue was not replaced by this screen's empty one
    await pass(SAVE_DELAY_MS + HOST_BEAT_MS);
    expect(server.night.queue).toHaveLength(2);
  });

  it('keeps its own queue, and says so, when both sides hold a night of their own', async () => {
    server.night = { ...server.night, rev: 3, queue: [entry('a', 'Ana'), entry('b', 'Bo')] };
    await openWithoutTheServer();
    await user().type(screen.getByRole('textbox', { name: 'Name of the night' }), ' at home');

    await serverIsBack();

    expect(await screen.findByText(/The server holds another queue/)).toBeInTheDocument();
    expect(screen.queryByTestId('show-signup-panel')).not.toBeInTheDocument();
    // Neither queue was written over the other
    await pass(SAVE_DELAY_MS + HOST_BEAT_MS);
    expect(server.saves).toHaveLength(0);
    expect(server.night.queue).toHaveLength(2);
    expect(waitingNames()).toHaveLength(0);
  });

  it('steps aside when the server answers that another screen runs the show', async () => {
    await openWithoutTheServer();
    server.savedElsewhere([entry('a', 'Ana')]);

    await serverIsBack();

    expect(
      await screen.findByRole('heading', { name: 'The show is running on another screen' })
    ).toBeInTheDocument();
  });
});

describe('one host across devices', () => {
  it('a second device is told the show is run elsewhere, and can take it', async () => {
    server.savedElsewhere([entry('a', 'Ana'), entry('b', 'Bo')], 'Friday');
    openHostScreen();

    expect(
      await screen.findByRole('heading', { name: 'The show is running on another screen' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Add a singer' })).not.toBeInTheDocument();
    expect(server.saves).toHaveLength(0);

    // Taking a show from another device asks first: it is one press from stopping a room
    await user().click(screen.getByRole('button', { name: 'Run the show here' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Take the show from the other');
    expect(server.beats.some((beat) => beat.take)).toBe(false);
    await user().click(screen.getByRole('button', { name: 'Take the show' }));

    await hostScreen();
    expect(server.beats.some((beat) => beat.take)).toBe(true);
    expect(server.host).toBe(localStorage.getItem(SHOW_HOST_ID_STORAGE_KEY));
    // With the queue the other device had
    expect(waitingNames()).toHaveLength(2);
    expect(screen.getByRole('textbox', { name: 'Name of the night' })).toHaveValue('Friday');
  });

  it('leaves the show where it is when the question is answered no', async () => {
    server.savedElsewhere([entry('a', 'Ana')]);
    openHostScreen();
    await screen.findByRole('heading', { name: 'The show is running on another screen' });

    await user().click(screen.getByRole('button', { name: 'Run the show here' }));
    await user().click(screen.getByRole('button', { name: 'Leave it there' }));

    expect(server.beats.some((beat) => beat.take)).toBe(false);
    expect(screen.getByRole('button', { name: 'Run the show here' })).toHaveFocus();
  });

  it('with a song on there, lights the remote and says what taking the show stops', async () => {
    server.savedElsewhere([entry('a', 'Ana')]);
    server.hostPlaying = true;
    openHostScreen();
    await screen.findByRole('heading', { name: 'The show is running on another screen' });

    expect(screen.getByTestId('show-elsewhere-about')).toHaveTextContent(
      'A song is playing there now.'
    );
    // The lit choice is the one that stops nothing
    const remote = screen.getByRole('link', { name: 'Use this screen as a remote' });
    expect(remote).toHaveAttribute('href', expect.stringContaining('remote=1'));
    expect(remote.className).toContain('bg-theme-accent');
    const take = screen.getByRole('button', { name: 'Run the show here' });
    expect(take.className).not.toContain('bg-theme-accent');

    await user().click(take);
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'The song playing on the other screen stops.'
    );
  });

  it('says so when the other screen went quiet with a song on', async () => {
    server.savedElsewhere([entry('a', 'Ana')]);
    server.hostPlaying = true;
    server.hostQuiet = 200;
    openHostScreen();
    await screen.findByRole('heading', { name: 'The show is running on another screen' });

    expect(screen.getByTestId('show-elsewhere-about')).toHaveTextContent(
      'That screen has not answered for 3 minutes, and a song was on when it last did.'
    );
  });

  it('the screen that was the host steps aside when another takes the show', async () => {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    openHostScreen();
    await hostScreen();
    await pass(SAVE_DELAY_MS + 50);

    server.savedElsewhere([entry('a', 'Ana'), entry('n', 'New')]);
    await pass(HOST_BEAT_MS + 50);

    expect(
      await screen.findByRole('heading', { name: 'The show is running on another screen' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Add a singer' })).not.toBeInTheDocument();
  });

  it('a screen that is waiting runs the show once the other one has gone', async () => {
    server.savedElsewhere([entry('a', 'Ana')]);
    openHostScreen();
    await screen.findByRole('heading', { name: 'The show is running on another screen' });

    // The other device closed, and its hold on the show ran out
    server.host = null;
    await pass(ELSEWHERE_POLL_MS + 50);

    await hostScreen();
    expect(waitingNames()).toHaveLength(1);
  });
});

describe('more than one show on a server', () => {
  it('offers a separate show where another screen runs this one', async () => {
    server.savedElsewhere([entry('a', 'Ana')]);
    openHostScreen();
    await screen.findByRole('heading', { name: 'The show is running on another screen' });

    const separate = screen.getByRole('link', { name: 'Run a separate show here' });

    // A room of its own, which leaves the other show alone
    expect(separate.getAttribute('href')).toMatch(/^\/\?show=1&room=show-[a-z0-9]+$/);
    expect(server.saves).toHaveLength(0);
  });

  it('runs in the room its address names, with a queue of its own in the browser', async () => {
    window.history.replaceState(null, '', '/?show=1&room=home');
    // The venue's own queue, in this same browser, is not this room's
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    openHostScreen();
    await hostScreen();

    expect(waitingNames()).toHaveLength(0);
    expect(screen.getByTestId('show-room')).toHaveTextContent('A separate show (home).');
    expect(screen.getByRole('link', { name: 'Go to the main show' })).toHaveAttribute(
      'href',
      '/?show=1'
    );

    await user().click(screen.getByRole('switch', { name: /Take turns/ }));
    await pass(SAVE_DELAY_MS + 50);

    expect(last(server.saves)).toMatchObject({ room: 'home', turns: false });
    expect(server.beats.every((beat) => beat.room === 'home')).toBe(true);
    expect(localStorage.getItem(`${SHOW_QUEUE_STORAGE_KEY}:home`)).toBe('[]');
    expect(JSON.parse(localStorage.getItem(SHOW_QUEUE_STORAGE_KEY)!)).toHaveLength(1);
    expect(localStorage.getItem(`${SHOW_SYNC_STORAGE_KEY}:home`)).not.toBeNull();
  });
});

describe('sign-ups from phones', () => {
  // A venue that adds each singer itself, which most of these are about: a room nobody has
  // set up adds sign-ups by themselves (the tests that say so set it back)
  beforeEach(() => {
    server.night.signup.auto = false;
  });
  const openSignUp = async () => {
    openHostScreen();
    await hostScreen();
    await user().click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));
    await pass(SAVE_DELAY_MS + 50);
  };

  it('says on the switch what turning it off costs, and what the host more likely means', async () => {
    openHostScreen();
    await hostScreen();
    const taking = screen.getByRole('switch', { name: 'Take sign-ups by phone' });
    // Nothing to lose yet
    expect(taking).not.toHaveAccessibleDescription();

    await user().click(taking);
    await pass(SAVE_DELAY_MS + 50);

    // Off, every phone stops following the line: read with the switch's name
    expect(taking).toHaveAccessibleDescription(
      'Turning this off also stops guests’ phones following the line. To take no more new songs, call last call.'
    );
  });

  it('opening sign-up shows the venue’s code as a QR and an address', async () => {
    openHostScreen();
    await hostScreen();
    expect(screen.queryByTestId('show-signup-qr')).not.toBeInTheDocument();

    await user().click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));
    await pass(SAVE_DELAY_MS + 50);

    const code = server.night.signup.code;
    expect(code).not.toBe('');
    const address = `${window.location.origin}/?join=${code}`;
    expect(await screen.findByTestId('show-signup-qr')).toHaveAttribute('data-qr-value', address);
    expect(screen.getByTestId('show-signup-url')).toHaveTextContent(`/?join=${code}`);
    expect(last(server.saves)).toMatchObject({ signup: { open: true, auto: false } });
    expect(screen.getByRole('link', { name: 'Print slips with this code' })).toHaveAttribute(
      'href',
      `${window.location.origin}/?slips=${code}`
    );
  });

  it('wait for the host, who adds a singer when they come up', async () => {
    await openSignUp();
    const dana = server.guestSignsUp('Dana', VIDEO);
    server.guestSignsUp('Eli', { ...VIDEO, title: 'Jolene' });

    await pass(HOST_BEAT_MS + 50);

    const waiting = await screen.findByTestId('show-signups');
    expect(within(waiting).getByText('Dana')).toBeInTheDocument();
    expect(within(waiting).getByText('Eli')).toBeInTheDocument();
    // Nobody is in the queue until the host says so
    expect(waitingNames()).toHaveLength(0);
    // Said without tickets, which a night at home does not have
    expect(waiting).toHaveTextContent('Add each singer when they come up to you.');
    expect(document.body).not.toHaveTextContent(/ticket/i);

    await user().click(
      screen.getByRole('button', { name: 'Add Dana to the queue: Dancing Queen' })
    );

    expect(waitingNames()).toHaveLength(1);
    expect(waitingNames()[0]).toContain('Dana');
    expect(within(screen.getByTestId('show-signups')).queryByText('Dana')).toBeNull();
    await waitFor(() => expect(server.taken).toEqual([[dana.id]]));
    // The queue entry is the sign-up, by its id: the guest's phone finds its place by it
    await pass(SAVE_DELAY_MS + 50);
    expect((last(server.saves).queue as ShowQueue).map((e) => e.id)).toEqual([dana.id]);
  });

  it('are said in one notice as they are added, the last in place of the one before', async () => {
    await openSignUp();
    server.guestSignsUp('Dana', VIDEO);
    server.guestSignsUp('Eli', { ...VIDEO, title: 'Jolene' });
    await pass(HOST_BEAT_MS + 50);

    await user().click(
      await screen.findByRole('button', { name: 'Add Dana to the queue: Dancing Queen' })
    );
    expect(await screen.findByText('Dana is in the queue')).toBeInTheDocument();
    await user().click(screen.getByRole('button', { name: 'Add Eli to the queue: Jolene' }));

    expect(await screen.findByText('Eli is in the queue')).toBeInTheDocument();
    expect(screen.queryByText('Dana is in the queue')).toBeNull();
    expect(document.querySelectorAll('[data-toast-type="success"]')).toHaveLength(1);
    // Add a singer says nothing of a singer who was not added from it
    expect(screen.getByTestId('show-add-joined')).toBeEmptyDOMElement();
  });

  it('keep the keyboard in the list when one is added: the next sign-up takes the focus', async () => {
    await openSignUp();
    server.guestSignsUp('Dana', VIDEO);
    server.guestSignsUp('Eli', { ...VIDEO, title: 'Jolene' });
    await pass(HOST_BEAT_MS + 50);
    const add = await screen.findByRole('button', { name: 'Add Dana to the queue: Dancing Queen' });

    add.focus();
    await user().click(add);

    const left = screen.getAllByTestId('show-signup');
    expect(left).toHaveLength(1);
    expect(left[0]).toHaveTextContent('Eli');
    expect(document.activeElement).toBe(left[0]);

    // With nobody left the list's heading has it
    const last = screen.getByRole('button', { name: 'Add Eli to the queue: Jolene' });
    last.focus();
    await user().click(last);
    expect(document.activeElement).toBe(document.getElementById('show-signups-heading'));
  });

  it('can be turned away, which adds nobody', async () => {
    await openSignUp();
    const dana = server.guestSignsUp('Dana', VIDEO);
    await pass(HOST_BEAT_MS + 50);

    await user().click(
      await screen.findByRole('button', { name: 'Turn away Dana: Dancing Queen' })
    );

    expect(waitingNames()).toHaveLength(0);
    expect(screen.queryAllByTestId('show-signup')).toHaveLength(0);
    // The server hears of it when the notice that offers Undo has left, not before
    await pass(HOST_BEAT_MS + 50);
    expect(server.taken).toEqual([]);
    await pass(TURN_AWAY_UNDO_MS);
    await waitFor(() => expect(server.taken).toEqual([[dana.id]]));
    expect(screen.queryAllByTestId('show-signup')).toHaveLength(0);
    // And it hears that the host turned it away, which it passes on to Dana's phone
    expect(server.turnedAway).toEqual([[dana.id]]);
  });

  it('says nothing of turning away for a sign-up the host adds', async () => {
    await openSignUp();
    const dana = server.guestSignsUp('Dana', VIDEO);
    await pass(HOST_BEAT_MS + 50);

    await user().click(
      await screen.findByRole('button', { name: 'Add Dana to the queue: Dancing Queen' })
    );

    await waitFor(() => expect(server.taken).toEqual([[dana.id]]));
    expect(server.turnedAway).toEqual([]);
  });

  it('a sign-up turned away by mistake is put back with Undo, and the server never hears', async () => {
    await openSignUp();
    server.guestSignsUp('Dana', VIDEO);
    server.guestSignsUp('Eli', { ...VIDEO, title: 'Jolene' });
    await pass(HOST_BEAT_MS + 50);

    await user().click(
      await screen.findByRole('button', { name: 'Turn away Dana: Dancing Queen' })
    );
    expect(screen.getAllByTestId('show-signup')).toHaveLength(1);
    expect(screen.getByText('Dana’s sign-up was turned away')).toBeInTheDocument();

    await user().click(screen.getByRole('button', { name: 'Undo' }));

    // Back where she was, ahead of Eli
    expect(screen.getAllByTestId('show-signup').map((row) => row.textContent)).toEqual([
      expect.stringContaining('Dana'),
      expect.stringContaining('Eli'),
    ]);
    await pass(TURN_AWAY_UNDO_MS + HOST_BEAT_MS);
    expect(server.taken).toEqual([]);
    expect(server.night.inbox).toHaveLength(2);
  });

  it('are said as they arrive, and the list keeps its place while it is empty', async () => {
    await openSignUp();
    // Sign-up is open and nobody has signed up: the section is there already, so the
    // queue under it does not jump when somebody does
    expect(screen.getByTestId('show-signups')).toHaveTextContent('Nobody is waiting');

    server.guestSignsUp('Dana', VIDEO);
    await pass(HOST_BEAT_MS + 50);
    expect(await screen.findByText('Dana signed up by phone')).toBeInTheDocument();

    server.guestSignsUp('Eli', VIDEO);
    server.guestSignsUp('Fay', VIDEO);
    await pass(HOST_BEAT_MS + 50);
    // One notice at a time: the newer one replaces the one before
    expect(await screen.findByText('2 singers signed up by phone')).toBeInTheDocument();
    expect(screen.queryByText('Dana signed up by phone')).not.toBeInTheDocument();
  });

  it('join by themselves in a room nobody has set up, by turns', async () => {
    // The server's own start for a room: nobody at a night at home adds each singer
    server.night.signup.auto = true;
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    await openSignUp();
    expect(
      screen.getByRole('switch', { name: /Add sign-ups to the queue by themselves/ })
    ).toHaveAttribute('aria-checked', 'true');
    server.guestSignsUp('Dana', VIDEO);
    server.guestSignsUp('Eli', VIDEO);

    await pass(HOST_BEAT_MS + 50);

    await waitFor(() => expect(waitingNames()).toHaveLength(3));
    expect(waitingSingers()).toEqual(['Ana', 'Dana', 'Eli']);
    expect(screen.queryByTestId('show-signups')).not.toBeInTheDocument();
    await waitFor(() => expect(server.night.inbox).toHaveLength(0));
    expect(last(server.saves)).toMatchObject({ signup: { open: true, auto: true } });
  });

  it('join by themselves once a venue that added each singer switches that on', async () => {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    await openSignUp();
    await user().click(
      screen.getByRole('switch', { name: /Add sign-ups to the queue by themselves/ })
    );
    server.guestSignsUp('Dana', VIDEO);
    server.guestSignsUp('Eli', VIDEO);

    await pass(HOST_BEAT_MS + 50);

    await waitFor(() => expect(waitingNames()).toHaveLength(3));
    expect(waitingSingers()).toEqual(['Ana', 'Dana', 'Eli']);
    expect(screen.queryByTestId('show-signups')).not.toBeInTheDocument();
    await waitFor(() => expect(server.night.inbox).toHaveLength(0));
  });

  it('are not shown twice when the server still lists one the host dealt with', async () => {
    await openSignUp();
    const dana = server.guestSignsUp('Dana', VIDEO);
    await pass(HOST_BEAT_MS + 50);
    await user().click(
      await screen.findByRole('button', { name: 'Add Dana to the queue: Dancing Queen' })
    );
    // The acknowledgement did not get through: the server lists her again
    server.night.inbox.push(dana);
    server.taken.length = 0;

    await pass(HOST_BEAT_MS + 50);

    expect(screen.queryAllByTestId('show-signup')).toHaveLength(0);
    expect(waitingNames()).toHaveLength(1);
    // And the server is told again
    await waitFor(() => expect(server.taken).toEqual([[dana.id]]));
  });

  it('the TV shows the code between singers only while the host has that on', async () => {
    await openSignUp();
    await addSinger('Ana');

    const onStage = screen.getByRole('switch', { name: 'Show the code on the TV between singers' });
    expect(onStage).toBeChecked();

    await user().click(onStage);
    await pass(SAVE_DELAY_MS + 50);

    expect(last(server.saves)).toMatchObject({ signup: { on_stage: false } });
  });

  it('a new night drops the sign-ups nobody collected', async () => {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify([entry('a', 'Ana')]));
    // Tonight's queue: the screen does not offer a new night by itself
    localStorage.setItem(SHOW_SAVED_AT_STORAGE_KEY, String(Date.now()));
    await openSignUp();
    server.guestSignsUp('Dana', VIDEO);
    await pass(HOST_BEAT_MS + 50);
    await screen.findByTestId('show-signup');

    const code = server.night.signup.code;
    await user().click(screen.getByRole('button', { name: 'Start a new night' }));
    // The question says what else goes: the host may not have looked at the sign-ups
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'and so is the sign-up from a phone that nobody has added. That phone is told.'
    );
    await user().click(await screen.findByRole('button', { name: 'Clear the queue' }));
    await pass(SAVE_DELAY_MS + 50);

    await waitFor(() => expect(server.night.inbox).toHaveLength(0));
    expect(screen.queryAllByTestId('show-signup')).toHaveLength(0);
    expect(server.saves.some((save) => save.new_night === true)).toBe(true);
    // The venue's code is the same: it is on the slips
    expect(server.night.signup.code).toBe(code);
  });
});

describe('a song its singer took back from their phone', () => {
  const queued = (id: string, singer: string) => {
    localStorage.setItem(
      SHOW_QUEUE_STORAGE_KEY,
      JSON.stringify([...loadQueue(), entry(id, singer)])
    );
  };
  const loadQueue = (): ShowQueue =>
    JSON.parse(localStorage.getItem(SHOW_QUEUE_STORAGE_KEY) ?? '[]') as ShowQueue;
  const open = async () => {
    openHostScreen();
    await hostScreen();
    await pass(SAVE_DELAY_MS + 50);
  };

  it('comes off the queue, and the server is told once that is saved', async () => {
    queued('g1', 'Dana');
    queued('x', 'Bo');
    await open();
    expect(waitingSingers()).toEqual(['Dana', 'Bo']);

    server.night.cancels = ['g1'];
    await pass(HOST_BEAT_MS + 50);

    expect(waitingSingers()).toEqual(['Bo']);
    expect(await screen.findByText('Dana took their song back')).toBeInTheDocument();
    // Saved without them first: until then the guest's phone shows the song as leaving
    await pass(SAVE_DELAY_MS + 50);
    const saved = last(server.saves).queue as ShowQueue;
    expect(saved.find((e) => e.id === 'g1')?.status).toBe('skipped');
    expect(server.heard).toEqual([]);

    await pass(HOST_BEAT_MS);

    expect(server.heard).toEqual([['g1']]);
    expect(server.night.cancels).toEqual([]);
  });

  it('can be undone by the host, who keeps the singer in the line', async () => {
    queued('g1', 'Dana');
    queued('x', 'Bo');
    await open();
    server.night.cancels = ['g1'];
    await pass(HOST_BEAT_MS + 50);
    expect(waitingSingers()).toEqual(['Bo']);

    await user().click(await screen.findByRole('button', { name: 'Undo' }));

    expect(waitingSingers()).toEqual(['Dana', 'Bo']);
    // The server naming it again, before it has been told, does not take them off again
    await pass(HOST_BEAT_MS * 2 + SAVE_DELAY_MS);
    expect(waitingSingers()).toEqual(['Dana', 'Bo']);
    expect(server.heard).toEqual([['g1']]);
  });

  it('is named once, however long the server takes to hear', async () => {
    queued('g1', 'Dana');
    await open();
    server.night.cancels = ['g1'];
    await pass(HOST_BEAT_MS + 50);
    await screen.findByText('Dana took their song back');

    // The server is away: nothing is saved, so nothing is acknowledged
    server.away = true;
    await pass(HOST_BEAT_MS * 3);
    server.away = false;
    await pass(HOST_BEAT_MS * 2 + SAVE_DELAY_MS);

    // The notice has run its time and was not put up again
    expect(screen.queryByText('Dana took their song back')).not.toBeInTheDocument();
    expect(waitingNames()).toHaveLength(0);
    expect(server.heard).toEqual([['g1']]);
  });

  it('leaves the singer who is on stage, and one the host never had, alone', async () => {
    localStorage.setItem(
      SHOW_QUEUE_STORAGE_KEY,
      JSON.stringify([entry('g1', 'Dana', 'done'), entry('x', 'Bo')])
    );
    await open();

    server.night.cancels = ['g1', 'never-here'];
    await pass(HOST_BEAT_MS + 50);

    expect(waitingSingers()).toEqual(['Bo']);
    expect(screen.queryByText(/took their song back/)).not.toBeInTheDocument();
    // Heard all the same, so the server stops naming them
    await pass(HOST_BEAT_MS);
    expect(server.heard).toEqual([['g1', 'never-here']]);
  });

  it('drops a sign-up that was waiting for the host from the list', async () => {
    server.night.signup.auto = false;
    openHostScreen();
    await hostScreen();
    await user().click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));
    await pass(SAVE_DELAY_MS + 50);
    const dana = server.guestSignsUp('Dana', VIDEO);
    await pass(HOST_BEAT_MS + 50);
    expect(within(await screen.findByTestId('show-signups')).getByText('Dana')).toBeInTheDocument();

    server.guestTakesBack(dana.id);
    await pass(HOST_BEAT_MS + 50);

    expect(screen.queryAllByTestId('show-signup')).toHaveLength(0);
    expect(waitingNames()).toHaveLength(0);
    expect(screen.queryByText(/took their song back/)).not.toBeInTheDocument();
  });

  it('takes off a sign-up the host added in the moment before hearing it was gone', async () => {
    server.night.signup.auto = false;
    openHostScreen();
    await hostScreen();
    await user().click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));
    await pass(SAVE_DELAY_MS + 50);
    const dana = server.guestSignsUp('Dana', VIDEO);
    await pass(HOST_BEAT_MS + 50);

    // Taken back on the phone, and added here before the next heartbeat says so
    server.guestTakesBack(dana.id);
    await user().click(
      screen.getByRole('button', { name: 'Add Dana to the queue: Dancing Queen' })
    );
    expect(waitingSingers()).toEqual(['Dana']);
    await pass(HOST_BEAT_MS + 50);

    expect(waitingNames()).toHaveLength(0);
    expect(await screen.findByText('Dana took their song back')).toBeInTheDocument();
  });
});
