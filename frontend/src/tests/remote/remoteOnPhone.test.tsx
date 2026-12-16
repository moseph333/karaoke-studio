/**
 * The remote (`/?remote=1`): the host's phone reads the night and what the host screen says
 * of its player, shows a press at once, and leaves each press as a command for the host
 * screen. Without a host screen it says so and sends nothing.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RemoteApp } from '../../components/remote/RemoteApp';
import { ToastProvider } from '../../hooks/useToast';
import { REMOTE_IDLE_LOOKS, REMOTE_LOOK_MS } from '../../hooks/useShowRemote';
import { SHOW_UNDO_MS } from '../../hooks/useShowUndo';
import { setAuthToken, setShowToken } from '../../api';
import type { ShowQueue, ShowSource } from '../../utils/showQueue';
import { installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const SONG: ShowSource = {
  kind: 'library',
  projectId: 'demo',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
};

const entry = (id: string, singer: string, status: ShowQueue[number]['status'] = 'waiting') => ({
  id,
  singer,
  status,
  source: SONG,
});

let server: FakeShowServer;
let auth: { auth_required: boolean; authenticated: boolean; show: boolean };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  auth = { auth_required: false, authenticated: true, show: false };
  server = installFakeShowServer((url) => {
    if (url === '/api/auth/status') return json(auth);
    if (url.startsWith('/api/projects')) {
      return json({ demo: { id: 'demo', status: 'ready', ...SONG } });
    }
    return undefined;
  });
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setAuthToken(null);
  setShowToken(null);
});

function openRemote() {
  return render(
    <ToastProvider>
      <RemoteApp />
    </ToastProvider>
  );
}

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const nowSinging = () => screen.getByRole('region', { name: /^(Now singing|Up next)$/ });
const sentNames = () => server.remote.sent.map((command) => command.name);
const ONE_LOOK = REMOTE_LOOK_MS * REMOTE_IDLE_LOOKS;

describe('the remote without a host screen', () => {
  it('says nobody is there to steer and sends nothing', async () => {
    server.night = { ...server.night, rev: 2, queue: [entry('a', 'Ana')] };
    openRemote();

    const alert = await screen.findByTestId('remote-no-host');
    expect(alert).toHaveTextContent('No host screen is running the show');
    expect(
      within(alert).getByRole('link', { name: /Run the show on this screen/ })
    ).toHaveAttribute('href', expect.stringContaining('show=1'));

    await user().click(screen.getByRole('button', { name: 'Start the song' }));
    expect(server.remote.sent).toEqual([]);
    expect(await screen.findByText(/No host screen is running the show\. Open it/)).toBeVisible();
    // Nothing was pretended either
    expect(nowSinging()).toHaveAccessibleName('Up next');
  });

  it('does not spin "Starting" for a song the host screen went quiet on', async () => {
    // The night as last saved has a singer on stage, and no host screen answers
    server.night = { ...server.night, rev: 2, queue: [entry('a', 'Ana', 'playing')] };
    openRemote();
    await screen.findByTestId('remote-no-host');

    expect(nowSinging()).toHaveAccessibleName('Now singing');
    expect(screen.getByTestId('remote-last-known')).toHaveTextContent(
      'This is what the karaoke computer last said: Ana was on.'
    );
    // A button that waits for the host screen would wait for ever
    expect(screen.queryByRole('button', { name: 'Starting' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
  });

  it('lets go of the notice once a host screen opens', async () => {
    openRemote();
    await screen.findByTestId('remote-no-host');

    server.hostScreenSays();
    await pass(ONE_LOOK);

    expect(screen.queryByTestId('remote-no-host')).toBeNull();
  });

  it('asks who it is first on a server with a passphrase', async () => {
    auth = { auth_required: true, authenticated: false, show: true };
    openRemote();

    expect(await screen.findByRole('button', { name: 'Open the remote' })).toBeVisible();
    expect(screen.queryByTestId('remote-finding')).toBeNull();
  });
});

describe('the song on stage, from the phone', () => {
  beforeEach(() => {
    server.hostScreenSays();
    server.night = {
      ...server.night,
      rev: 3,
      title: 'Friday at the bar',
      queue: [entry('a', 'Ana'), entry('b', 'Bo')],
    };
  });

  it('shows the night by its name, with who is up', async () => {
    openRemote();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Friday at the bar' })
    ).toBeVisible();
    expect(nowSinging()).toHaveAccessibleName('Up next');
    expect(within(nowSinging()).getByText('Ana')).toBeVisible();
    expect(document.title).toBe('Friday at the bar · Remote');
  });

  it('starts the next singer: shown at once, and still shown once the host screen has', async () => {
    openRemote();
    await user().click(await screen.findByRole('button', { name: 'Start the song' }));

    // Before the host screen has heard of it
    expect(nowSinging()).toHaveAccessibleName('Now singing');
    await waitFor(() => expect(server.remote.sent).toHaveLength(1));
    expect(server.remote.sent[0]).toMatchObject({ name: 'start', entry: 'a' });
    expect(server.night.queue[0].status).toBe('waiting');

    server.hostScreenRuns();
    server.hostScreenSays({ entry: 'a', playing: true, time: 4, duration: 62 });
    await pass(ONE_LOOK);

    expect(nowSinging()).toHaveAccessibleName('Now singing');
    expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled();
    expect(screen.getByTestId('remote-time')).toHaveTextContent(/^0:0\d$/);
  });

  it('pauses, plays and sets the room’s volume on the host screen’s player', async () => {
    server.night.queue = [entry('a', 'Ana', 'playing'), entry('b', 'Bo')];
    server.hostScreenSays({ entry: 'a', playing: true, time: 10, duration: 62, volume: 0.8 });
    openRemote();
    const press = user();

    await press.click(await screen.findByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('button', { name: 'Play' })).toBeVisible();
    await press.click(screen.getByRole('button', { name: 'From the top' }));
    const volume = screen.getByRole('slider', { name: 'Volume in the room' });
    expect(volume).toHaveValue('0.8');
    // Dragged down and let go: the room hears it once, where the thumb stopped
    fireEvent.change(volume, { target: { value: '0.6' } });
    fireEvent.change(volume, { target: { value: '0.5' } });
    fireEvent.blur(volume);

    await waitFor(() => expect(sentNames()).toEqual(['pause', 'restart', 'volume']));
    expect(server.remote.sent[2]).toMatchObject({ volume: 0.5 });
  });

  it('ends the song with a way back, since a thumb slips', async () => {
    server.night.queue = [entry('a', 'Ana', 'playing'), entry('b', 'Bo')];
    server.hostScreenSays({ entry: 'a', playing: true, time: 10, duration: 62 });
    openRemote();
    const press = user();

    await press.click(await screen.findByRole('button', { name: 'Song is over' }));
    expect(nowSinging()).toHaveAccessibleName('Up next');
    expect(within(nowSinging()).getByText('Bo')).toBeVisible();
    expect(screen.getByText('Ana’s song is over')).toBeVisible();

    await press.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sentNames()).toEqual(['end', 'recall']));
    expect(server.remote.sent[1]).toMatchObject({ entry: 'a', head: true });
    // Called next again, ahead of Bo
    expect(within(nowSinging()).getByText('Ana')).toBeVisible();
  });

  it('keeps that way back under Now singing after the notice has left', async () => {
    server.night.queue = [entry('a', 'Ana', 'playing'), entry('b', 'Bo')];
    server.hostScreenSays({ entry: 'a', playing: true, time: 10, duration: 62 });
    openRemote();
    const press = user();
    await press.click(await screen.findByRole('button', { name: 'Song is over' }));

    // The notice is gone after ten seconds; the host was looking at the room
    await pass(SHOW_UNDO_MS + 500);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    const kept = screen.getByTestId('show-undo');
    expect(kept).toHaveTextContent('Ana’s song is over.');
    // No keys are named on a phone: the remote has none for it
    expect(kept).not.toHaveTextContent(/press/);

    await press.click(within(kept).getByRole('button', { name: 'Put Ana back' }));

    await waitFor(() => expect(sentNames()).toEqual(['end', 'recall']));
    expect(server.remote.sent[1]).toMatchObject({ entry: 'a', head: true });
    expect(within(nowSinging()).getByText('Ana')).toBeVisible();
    // Said where the button was, which is gone and gives its focus to the words
    const said = within(kept).getByRole('status');
    expect(said).toHaveTextContent('Ana is back, and is called next.');
    expect(said).toHaveFocus();
    expect(within(kept).queryByRole('button')).toBeNull();
  });

  it('stops offering it once the next song starts', async () => {
    server.night.queue = [entry('a', 'Ana', 'playing'), entry('b', 'Bo')];
    server.hostScreenSays({ entry: 'a', playing: true, time: 10, duration: 62 });
    openRemote();
    const press = user();
    await press.click(await screen.findByRole('button', { name: 'Song is over' }));
    expect(screen.getByRole('button', { name: 'Put Ana back' })).toBeVisible();

    await press.click(screen.getByRole('button', { name: 'Start the song' }));

    expect(nowSinging()).toHaveAccessibleName('Now singing');
    expect(screen.queryByRole('button', { name: 'Put Ana back' })).toBeNull();
  });

  it('offers to pick a cut-off song up where it stopped', async () => {
    server.hostScreenSays({ resume: { entry: 'a', at: 75 } });
    openRemote();

    await user().click(await screen.findByRole('button', { name: 'Resume at 1:15' }));

    await waitFor(() => expect(server.remote.sent).toHaveLength(1));
    expect(server.remote.sent[0]).toMatchObject({ name: 'start', entry: 'a', resume: true });
  });

  it('says what stops the song, in the host screen’s words', async () => {
    server.night.queue = [entry('a', 'Ana', 'playing')];
    server.hostScreenSays({
      entry: 'a',
      trouble: { kind: 'failed', message: 'That video is gone.', progress: 0 },
    });
    openRemote();

    expect(await screen.findByText('That video is gone.')).toBeVisible();
    await user().click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(sentNames()).toEqual(['retry']));
  });

  it('takes a press back when the server would not have it', async () => {
    server.remote.refuse = 'The host screen is not collecting just now.';
    openRemote();
    await user().click(await screen.findByRole('button', { name: 'Start the song' }));

    expect(await screen.findByText('The host screen is not collecting just now.')).toBeVisible();
    expect(nowSinging()).toHaveAccessibleName('Up next');
  });

  it('shows the night as it is when the host screen never carries a press out', async () => {
    openRemote();
    await user().click(await screen.findByRole('button', { name: 'Start the song' }));
    await waitFor(() => expect(server.remote.sent).toHaveLength(1));

    // The server gave up on the command: it lists it no more, and the night is unchanged
    server.remote.waiting = [];
    await pass(REMOTE_LOOK_MS * 2);

    expect(nowSinging()).toHaveAccessibleName('Up next');
  });
});

describe('the queue and the room, from the phone', () => {
  beforeEach(() => {
    server.hostScreenSays();
    server.night = {
      ...server.night,
      rev: 3,
      turns: false,
      queue: [entry('a', 'Ana'), entry('b', 'Bo'), entry('c', 'Cy')],
    };
  });

  const waitingNames = () =>
    within(screen.getByTestId('show-queue'))
      .getAllByRole('listitem')
      .map((row) => ['Ana', 'Bo', 'Cy', 'Dee', 'Gus'].find((n) => row.textContent?.includes(n)));

  it('moves a singer beside their neighbour and takes one off, with a way back', async () => {
    openRemote();
    const press = user();

    await press.click(await screen.findByRole('button', { name: 'Move Cy up' }));
    expect(waitingNames()).toEqual(['Ana', 'Cy', 'Bo']);
    await press.click(screen.getByRole('button', { name: 'Take Bo off the queue' }));
    expect(waitingNames()).toEqual(['Ana', 'Cy']);

    await waitFor(() => expect(sentNames()).toEqual(['move', 'take-off']));
    expect(server.remote.sent[0]).toMatchObject({ entry: 'c', anchor: 'b', after: false });

    // The same way back stays under Now singing, where a singer taken off goes back to
    // their place and not to the head of the line
    expect(screen.getByTestId('show-undo')).toHaveTextContent('Bo is off the queue.');
    await press.click(screen.getByRole('button', { name: 'Put Bo back' }));
    await waitFor(() => expect(sentNames()).toEqual(['move', 'take-off', 'recall']));
    expect(server.remote.sent[2]).not.toHaveProperty('head');
    expect(waitingNames()).toContain('Bo');
    expect(screen.getByTestId('show-undo')).toHaveTextContent('Bo is back in the queue.');
    // Its notice went with it: one way back was used, not two
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();

    // The host screen carries all three out: the phone shows the same line from the server
    server.hostScreenRuns();
    await pass(ONE_LOOK);
    expect(waitingNames()).toEqual(server.night.queue.map((e) => e.singer));
  });

  it('adds a singer with a song from the library', async () => {
    openRemote();
    const press = user();

    await press.click(await screen.findByRole('tab', { name: 'Add a singer' }));
    await press.type(screen.getByRole('textbox', { name: 'Singer' }), 'Dee');
    await press.click(screen.getByRole('tab', { name: 'Library' }));
    await press.click(await screen.findByRole('button', { name: /^Add the song Neon Skyline/ }));

    await waitFor(() => expect(sentNames()).toEqual(['add']));
    expect(server.remote.sent[0]).toMatchObject({
      singer: 'Dee',
      source: { kind: 'library', projectId: 'demo' },
    });
    expect(server.remote.sent[0]).toHaveProperty('entry', expect.stringMatching(/.{6,}/));
    // Said under the heading of the tab the thumb is on, not in a notice over the page
    expect(screen.getByTestId('show-add-joined')).toHaveTextContent(/^Dee is in the queue$/);
    expect(screen.getByText('Dee is in the queue')).toBeVisible();
    expect(document.querySelector('[data-toast-type]')).toBeNull();

    await press.click(screen.getByRole('tab', { name: 'Queue' }));
    expect(waitingNames()).toEqual(['Ana', 'Bo', 'Cy', 'Dee']);
  });

  it('adds a guest’s sign-up or turns it away, and counts them on the tab', async () => {
    // A venue that adds each singer itself
    server.night.signup.auto = false;
    server.guestSignsUp('Gus', SONG, 'g1');
    server.guestSignsUp('Dee', SONG, 'g2');
    openRemote();
    const press = user();

    expect(await screen.findByRole('tab', { name: /Queue \+2 signed up by phone/ })).toBeVisible();
    await press.click(screen.getByRole('button', { name: /^Add Gus/ }));
    await press.click(screen.getByRole('button', { name: /^Turn away Dee/ }));

    // Hidden at once under a notice that offers Undo; the host screen is asked when the
    // notice has left
    const notice = screen.getByText('Dee’s sign-up was turned away').closest('[data-toast-type]');
    await waitFor(() => expect(sentNames()).toEqual(['signup-add']));
    expect(screen.queryByRole('button', { name: /^Turn away Dee/ })).toBeNull();
    await press.click(
      within(notice as HTMLElement).getByRole('button', { name: 'Dismiss notification' })
    );

    await waitFor(() => expect(sentNames()).toEqual(['signup-add', 'signup-turn-away']));
    expect(waitingNames()).toEqual(['Ana', 'Bo', 'Cy', 'Gus']);
    expect(screen.getByRole('tab', { name: 'Queue' })).toBeVisible();
  });

  it('turns the house music down and off from the room tab', async () => {
    server.hostScreenSays({ house: { on: true, volume: 0.5, playing: 'Africa by Toto' } });
    openRemote();
    const press = user();
    await press.click(await screen.findByRole('tab', { name: 'The room' }));

    const house = within(screen.getByTestId('remote-house'));
    expect(house.getByTestId('remote-house-state')).toHaveTextContent('Playing Africa by Toto.');
    fireEvent.change(house.getByRole('slider', { name: 'House music volume' }), {
      target: { value: '0.2' },
    });
    fireEvent.pointerUp(house.getByRole('slider', { name: 'House music volume' }));
    await press.click(house.getByRole('switch', { name: 'Play house music' }));

    await waitFor(() => expect(sentNames()).toContain('house'));
    expect(server.remote.sent.find((c) => c.name === 'house')).toMatchObject({ on: false });
    // Shown at once, before the host screen has answered
    expect(house.getByRole('switch', { name: 'Play house music' })).not.toBeChecked();
    expect(house.getByTestId('remote-house-state')).toHaveTextContent('The music is off.');
  });

  it('has no house music to steer when the host screen says nothing of it', async () => {
    server.hostScreenSays();
    openRemote();
    await user().click(await screen.findByRole('tab', { name: 'The room' }));

    expect(screen.queryByTestId('remote-house')).toBeNull();
  });

  it('calls last call as a length of time, and counts down at once', async () => {
    server.night.signup = { open: true, auto: false, on_stage: true, code: 'ABCD2345' };
    openRemote();
    const press = user();
    await press.click(await screen.findByRole('tab', { name: 'The room' }));

    await press.click(screen.getByRole('button', { name: 'Last call in 5 minutes' }));

    await waitFor(() => expect(sentNames()).toEqual(['last-call']));
    expect(server.remote.sent[0]).toMatchObject({ name: 'last-call', seconds: 300 });
    expect(screen.getByTestId('show-last-call-left')).toHaveTextContent(/4:5\d|5:00/);

    await press.click(screen.getByRole('button', { name: 'Cancel last call' }));
    await waitFor(() => expect(sentNames()).toEqual(['last-call', 'last-call']));
    expect(server.remote.sent[1]).toMatchObject({ off: true });
  });

  it('calls the next singer up to their walk-up song, and stops it', async () => {
    server.hostScreenSays({
      walkUp: { entry: 'a', song: 'Eye of the Tiger by Survivor', ready: true, playing: false },
    });
    openRemote();
    const press = user();

    expect(await screen.findByTestId('remote-walk-up')).toHaveTextContent(
      'Walks up to Eye of the Tiger by Survivor.'
    );
    await press.click(screen.getByRole('button', { name: 'Call up Ana' }));

    await waitFor(() => expect(sentNames()).toEqual(['call-up']));
    expect(server.remote.sent[0]).toMatchObject({ entry: 'a' });
    expect(screen.getByTestId('remote-walk-up')).toHaveTextContent('Ana is walking up to');
    await press.click(screen.getByRole('button', { name: 'Stop the walk-up' }));
    await waitFor(() => expect(sentNames()).toEqual(['call-up', 'call-up-stop']));
  });

  it('opens sign-up by phone and shows the code to hold up', async () => {
    server.night.signup = { open: false, auto: false, on_stage: true, code: 'ABCD2345' };
    openRemote();
    const press = user();

    await press.click(await screen.findByRole('tab', { name: 'The room' }));
    expect(screen.queryByTestId('remote-signup-qr')).toBeNull();
    await press.click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));

    await waitFor(() => expect(server.remote.sent[0]).toMatchObject({ name: 'signup', on: true }));
    expect(screen.getByTestId('remote-signup-qr')).toBeVisible();
    expect(screen.getByText(/join=ABCD2345/)).toBeVisible();
  });

  it('puts a shout-out up on the TV and takes it down', async () => {
    openRemote();
    const press = user();

    await press.click(await screen.findByRole('tab', { name: 'The room' }));
    await press.type(screen.getByRole('textbox', { name: 'What it says' }), 'Happy birthday Sam!');
    await press.click(screen.getByRole('button', { name: 'Put it up' }));
    await press.click(await screen.findByRole('button', { name: 'Take the shout-out down' }));

    await waitFor(() => expect(sentNames()).toEqual(['shout', 'shout-down']));
    expect(server.remote.sent[0]).toMatchObject({ text: 'Happy birthday Sam!', confetti: false });
  });

  it('keeps a song the wheel drew a secret', async () => {
    server.night.queue = [
      {
        ...entry('r', 'Ria'),
        roulette: {
          shown: false,
          key: 'k1',
          song: { title: 'Neon Skyline', artist: '' },
          reel: [],
        },
      },
    ];
    openRemote();

    expect(await screen.findByRole('button', { name: 'Spin the wheel' })).toBeVisible();
    expect(screen.queryByText(/Neon Skyline/)).toBeNull();
    await user().click(screen.getByRole('button', { name: 'Spin the wheel' }));
    await waitFor(() => expect(server.remote.sent[0]).toMatchObject({ name: 'spin', entry: 'r' }));
  });

  it('says what the roulette’s wheel holds, and has the host screen change it', async () => {
    server.night.wheel = 'both';
    openRemote();
    const press = user();

    await press.click(await screen.findByRole('tab', { name: 'Add a singer' }));
    await press.click(screen.getByRole('tab', { name: 'Roulette' }));
    expect(screen.getByRole('radio', { name: 'Both' })).toBeChecked();

    await press.click(screen.getByRole('radio', { name: 'Library' }));

    await waitFor(() =>
      expect(server.remote.sent[0]).toMatchObject({ name: 'wheel', wheel: 'library' })
    );
    // Shown at once, before the host screen has said it did it
    expect(screen.getByRole('radio', { name: 'Library' })).toBeChecked();
  });

  it('asks nothing while the phone is in a pocket', async () => {
    openRemote();
    await screen.findByTestId('show-queue');
    const reads = () =>
      vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith('/api/show/remote?'))
        .length;
    const before = reads();

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await pass(ONE_LOOK * 3);
    expect(reads()).toBe(before);

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await pass(50);
    expect(reads()).toBe(before + 1);
  });
});
