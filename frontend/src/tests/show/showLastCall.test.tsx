/**
 * How many songs one phone may have waiting, which the host sets, and last call: the host
 * says when sign-up stops taking new songs, the TV and the phones count down to it, and
 * the line stays as it is. The rules (`utils/showNight`), the host's panel, the TV's card,
 * what the host screen saves and sends to the stage, and a guest's page.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp, LINE_POLL_MS } from '../../components/join/JoinApp';
import { ShowApp } from '../../components/show/ShowApp';
import { ShowSignUpPanel } from '../../components/show/ShowSignUpPanel';
import { ShowIdleCard, UpNextCard } from '../../components/stage-window/StageCards';
import { ToastProvider } from '../../hooks/useToast';
import { SAVE_DELAY_MS } from '../../hooks/useShowSync';
import { setAuthToken, setShowToken } from '../../api';
import { asLine } from '../../utils/showJoin';
import {
  DEFAULT_SIGNUP,
  LAST_CALL_MINUTES,
  PHONE_SONGS,
  asSignupSettings,
  cleanPhoneSongs,
  clockLeft,
  lastCallLeft,
  lastCallToSave,
  minutesLeft,
  type ShowSignupSettings,
} from '../../utils/showNight';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue } from '../../utils/showQueue';
import { STAGE_CHANNEL_NAME, type StageMessage, type StageScene } from '../../utils/stageLink';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { VIDEO, installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';

const MINUTE = 60_000;
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

describe('the rules', () => {
  it('holds the songs one phone may have waiting to what a host can set', () => {
    expect(PHONE_SONGS).toEqual({ min: 1, max: 5, default: 3 });
    expect(cleanPhoneSongs(2)).toBe(2);
    expect(cleanPhoneSongs(0)).toBe(1);
    expect(cleanPhoneSongs(40)).toBe(5);
    expect(cleanPhoneSongs(2.5)).toBe(3);
    expect(cleanPhoneSongs('2')).toBe(3);
    expect(cleanPhoneSongs(undefined)).toBe(3);
  });

  it('counts a last call down in seconds, and never under nothing', () => {
    expect(lastCallLeft(null)).toBeNull();
    expect(lastCallLeft(10_000, 4_000)).toBe(6);
    expect(lastCallLeft(10_000, 9_500)).toBe(1);
    expect(lastCallLeft(10_000, 10_000)).toBe(0);
    expect(lastCallLeft(10_000, 99_000)).toBe(0);
  });

  it('tells the server the seconds left, or that there is no last call', () => {
    expect(lastCallToSave(null)).toBe(-1);
    expect(lastCallToSave(310_000, 10_000)).toBe(300);
    expect(lastCallToSave(10_000, 20_000)).toBe(0);
  });

  it('writes the time left as a clock and as a room is told it', () => {
    expect(clockLeft(272)).toBe('4:32');
    expect(clockLeft(7)).toBe('0:07');
    expect(clockLeft(0)).toBe('0:00');
    expect(minutesLeft(600)).toBe('10 minutes');
    expect(minutesLeft(241)).toBe('5 minutes');
    expect(minutesLeft(60)).toBe('1 minute');
    expect(minutesLeft(59)).toBe('less than a minute');
  });

  it('offers last call now and in a few minutes', () => {
    expect(LAST_CALL_MINUTES[0]).toBe(0);
    expect(LAST_CALL_MINUTES.every((minutes) => minutes >= 0 && minutes <= 60)).toBe(true);
  });

  describe('read from the server', () => {
    beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
    afterEach(() => vi.useRealTimers());

    it('takes the limit and the seconds left of a last call, by this computer’s clock', () => {
      const settings = asSignupSettings({ open: true, code: 'ABC', limit: 2, last_call: 300 });

      expect(settings).toMatchObject({ open: true, limit: 2, lastCall: 1_000_000 + 300_000 });
      expect(asSignupSettings({ open: true, last_call: 0 })?.lastCall).toBe(1_000_000);
    });

    it('has the usual limit and no last call from a server that says neither', () => {
      const settings = asSignupSettings({ open: true, auto: false, on_stage: true, code: 'ABC' });

      expect(settings).toMatchObject({ limit: 3, lastCall: null });
      expect(asSignupSettings({ last_call: null })?.lastCall).toBeNull();
      expect(asSignupSettings({ last_call: -1 })?.lastCall).toBeNull();
      expect(asSignupSettings({ limit: 99 })?.limit).toBe(5);
    });

    it('reads a guest’s line: the limit, and what is left of last call', () => {
      expect(asLine({ limit: 1, last_call: 240 })).toMatchObject({ limit: 1, lastCall: 240 });
      expect(asLine({ limit: 3, last_call: 0 }).lastCall).toBe(0);
      expect(asLine({ limit: 3 }).lastCall).toBeNull();
    });
  });
});

describe('the host’s panel', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true, now: 1_000_000 }));
  afterEach(() => vi.useRealTimers());

  const open: ShowSignupSettings = { ...DEFAULT_SIGNUP, open: true, code: 'K7Q2M9XD' };
  const panel = (signup: ShowSignupSettings = open) => {
    const onChange = vi.fn();
    const view = render(
      <ShowSignUpPanel signup={signup} onChange={onChange} onNewCode={vi.fn()} />
    );
    return { onChange, view };
  };

  it('sets how many songs one phone may have waiting', async () => {
    const { onChange } = panel();
    const group = screen.getByRole('radiogroup', { name: 'Songs one phone can have waiting' });

    expect(within(group).getByRole('radio', { name: '3 songs a phone' })).toBeChecked();
    await user().click(within(group).getByRole('radio', { name: '1 song a phone' }));

    expect(onChange).toHaveBeenCalledWith({ limit: 1 });
  });

  it('calls last call in a few minutes, by this computer’s clock', async () => {
    const { onChange } = panel();

    await user().click(screen.getByRole('button', { name: 'Last call in 10 minutes' }));

    const [[change]] = onChange.mock.calls as [[{ lastCall: number }]];
    expect(change.lastCall - Date.now()).toBeGreaterThan(10 * MINUTE - 2_000);
    expect(change.lastCall - Date.now()).toBeLessThanOrEqual(10 * MINUTE);
  });

  it('calls last call now', async () => {
    const { onChange } = panel();

    await user().click(screen.getByRole('button', { name: 'Last call now' }));

    const [[change]] = onChange.mock.calls as [[{ lastCall: number }]];
    expect(change.lastCall).toBeLessThanOrEqual(Date.now());
  });

  it('counts a last call down and offers to cancel it', async () => {
    const { onChange } = panel({ ...open, lastCall: Date.now() + 5 * MINUTE });

    expect(screen.getByTestId('show-last-call-left')).toHaveTextContent(
      'Phones can sign up for 5:00 more.'
    );
    await pass(28_000);
    expect(screen.getByTestId('show-last-call-left')).toHaveTextContent('4:32');
    expect(screen.queryByRole('button', { name: /^Last call (in|now)/ })).toBeNull();

    await user().click(screen.getByRole('button', { name: 'Cancel last call' }));
    expect(onChange).toHaveBeenCalledWith({ lastCall: null });
  });

  it('says when last call has passed, and takes new songs again when asked', async () => {
    const { onChange } = panel({ ...open, lastCall: Date.now() + 2_000 });

    await pass(2_500);

    expect(screen.getByTestId('show-last-call-over')).toHaveTextContent(
      'Last call has passed. Phones take no new songs; the line stays as it is.'
    );
    await user().click(screen.getByRole('button', { name: 'Take new songs again' }));
    expect(onChange).toHaveBeenCalledWith({ lastCall: null });
  });

  it('offers neither while sign-up is closed', () => {
    panel({ ...DEFAULT_SIGNUP });

    expect(screen.queryByTestId('show-last-call')).toBeNull();
    expect(screen.queryByTestId('show-phone-songs')).toBeNull();
  });
});

describe('the TV’s cards', () => {
  const ADDRESS = 'https://karaoke.example/?join=K7Q2M9XD';

  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true, now: 1_000_000 }));
  afterEach(() => vi.useRealTimers());

  it('count down to last call beside the code, and drop the code when it has passed', async () => {
    render(<ShowIdleCard title="Friday" next={[]} join={ADDRESS} lastCall={Date.now() + 90_000} />);

    expect(screen.getByTestId('stage-last-call')).toHaveTextContent('Last call 1:30');
    await pass(60_000);
    expect(screen.getByTestId('stage-last-call')).toHaveTextContent('Last call 0:30');

    await pass(31_000);
    expect(screen.queryByTestId('stage-sign-up')).toBeNull();
  });

  it('say nothing of last call while there is none', () => {
    render(
      <UpNextCard title="Friday" now={{ singer: 'Ana', title: 'Halo' }} next={[]} join={ADDRESS} />
    );

    expect(screen.getByTestId('stage-sign-up')).toBeInTheDocument();
    expect(screen.queryByTestId('stage-last-call')).toBeNull();
  });
});

describe('the host screen', () => {
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  let server: FakeShowServer;
  let stage: BroadcastChannel;
  let scenes: StageScene[];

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
    scenes = [];
    stage = new BroadcastChannel(STAGE_CHANNEL_NAME);
    stage.onmessage = (event: MessageEvent<StageMessage>) => {
      if (event.data.type === 'scene' && event.data.scene) scenes.push(event.data.scene);
    };
  });

  afterEach(() => {
    stage.close();
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
    vi.unstubAllGlobals();
    removeFakeLocks();
    removeFakeYouTube();
    setAuthToken(null);
    setShowToken(null);
  });

  const last = <T,>(list: T[]): T => list[list.length - 1];
  const savedSignup = () => last(server.saves).signup as Record<string, unknown>;
  const sceneNow = async () => {
    stage.postMessage({ type: 'hello' } as StageMessage);
    await pass(100);
    return last(scenes) as StageScene & { join?: string; lastCall?: number };
  };

  async function open(queue: ShowQueue = []) {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(queue));
    render(
      <ToastProvider>
        <ShowApp />
      </ToastProvider>
    );
    await screen.findByRole('heading', { name: 'Add a singer' });
    await pass(SAVE_DELAY_MS + 50);
    // Sign-up opens, and the server makes the venue's code
    fireEvent.click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));
    await pass(SAVE_DELAY_MS + 50);
    await screen.findByTestId('show-signup-qr');
  }

  it('saves how many songs one phone may have waiting', async () => {
    await open();
    expect(savedSignup()).toMatchObject({ open: true, limit: 3, last_call: -1 });

    fireEvent.click(screen.getByRole('radio', { name: '2 songs a phone' }));
    await pass(SAVE_DELAY_MS + 50);

    expect(savedSignup()).toMatchObject({ limit: 2, last_call: -1 });
  });

  it('calls last call: the server is told the seconds left and the TV counts down', async () => {
    await open([{ id: 'a', singer: 'Ana', status: 'waiting', source: VIDEO }]);
    expect((await sceneNow()).join).toBeTruthy();
    expect(await sceneNow()).not.toHaveProperty('lastCall');

    fireEvent.click(screen.getByRole('button', { name: 'Last call in 5 minutes' }));
    await pass(SAVE_DELAY_MS + 50);

    const told = savedSignup().last_call as number;
    expect(told).toBeGreaterThan(290);
    expect(told).toBeLessThanOrEqual(300);
    const scene = await sceneNow();
    expect(scene.join).toBeTruthy();
    expect((scene.lastCall ?? 0) - Date.now()).toBeGreaterThan(4 * MINUTE);
    expect(screen.getByTestId('show-last-call-left')).toBeInTheDocument();
  });

  it('takes the code off the TV once last call has passed, and puts it back when cancelled', async () => {
    await open([{ id: 'a', singer: 'Ana', status: 'waiting', source: VIDEO }]);

    fireEvent.click(screen.getByRole('button', { name: 'Last call now' }));
    await pass(SAVE_DELAY_MS + 50);

    expect(savedSignup()).toMatchObject({ open: true, last_call: 0 });
    expect(screen.getByTestId('show-last-call-over')).toBeInTheDocument();
    const over = await sceneNow();
    expect(over).not.toHaveProperty('join');
    expect(over).not.toHaveProperty('lastCall');

    fireEvent.click(screen.getByRole('button', { name: 'Take new songs again' }));
    await pass(SAVE_DELAY_MS + 50);

    expect(savedSignup()).toMatchObject({ last_call: -1 });
    expect((await sceneNow()).join).toBeTruthy();
  });

  it('ends a last call when sign-up is switched off and on again', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Last call in 15 minutes' }));
    await pass(SAVE_DELAY_MS + 50);
    expect(savedSignup().last_call as number).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));
    await pass(SAVE_DELAY_MS + 50);
    expect(savedSignup()).toMatchObject({ open: false, last_call: -1 });

    fireEvent.click(screen.getByRole('switch', { name: 'Take sign-ups by phone' }));
    await pass(SAVE_DELAY_MS + 50);
    expect(screen.getByRole('button', { name: 'Last call now' })).toBeInTheDocument();
  });
});

describe('a guest’s page', () => {
  const CODE = 'K7Q2M9XD';
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  let line: Record<string, unknown>;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    line = {
      title: 'Friday at Sluggos',
      theme: '',
      open: true,
      held: true,
      host_on: true,
      now: null,
      waiting: [],
      pending: [],
      limit: 3,
      sung: 0,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).startsWith('/api/show/line') ? json(line) : json({})
      )
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const opened = async () => {
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
  };

  it('says how long the host still takes new songs, and keeps the form', async () => {
    line.last_call = 280;
    await opened();

    expect(screen.getByTestId('join-last-call')).toHaveTextContent(
      'Last call: the host takes new songs for 5 minutes more.'
    );
    expect(screen.getByRole('textbox', { name: 'Your name' })).toBeInTheDocument();
  });

  it('puts the form away once last call has passed, and says the line will be sung', async () => {
    line.last_call = 30;
    await opened();
    expect(screen.getByTestId('join-last-call')).toHaveTextContent('less than a minute');

    line.last_call = 0;
    await pass(LINE_POLL_MS + 50);

    expect(screen.getByTestId('join-last-call-over')).toHaveTextContent(
      'Last call has passed: the host is not taking more songs tonight.'
    );
    expect(screen.queryByRole('textbox', { name: 'Your name' })).toBeNull();
  });

  it('says nothing of last call on an ordinary night', async () => {
    await opened();

    expect(screen.queryByTestId('join-last-call')).toBeNull();
    expect(screen.queryByTestId('join-last-call-over')).toBeNull();
  });

  it('names the limit as the host set it: one song', async () => {
    line.limit = 1;
    line.waiting = [{ singer: 'Dana', title: 'Halo', yours: true, id: 'g1' }];
    await opened();

    expect(screen.getByTestId('join-limit')).toHaveTextContent(
      'You have 1 song waiting, which is as many as one phone can have.'
    );
  });
});
