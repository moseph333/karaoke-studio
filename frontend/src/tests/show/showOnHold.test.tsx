/**
 * A singer on hold: called, and not there. They keep their place at the head of the line
 * while the singers behind them are called; the host ends the hold when they are back.
 * The rule (`utils/showQueue`), the host screen's row, what the TV's cards call, the
 * remote's command and what a guest's phone makes of it.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowApp } from '../../components/show/ShowApp';
import { JoinYourSongs } from '../../components/join/JoinYourSongs';
import { ToastProvider } from '../../hooks/useToast';
import { HOST_BEAT_MS, SAVE_DELAY_MS } from '../../hooks/useShowSync';
import { setAuthToken, setShowToken } from '../../api';
import { calledAhead, yourTurn, type LineEntry, type ShowLine } from '../../utils/showJoin';
import {
  SHOW_QUEUE_STORAGE_KEY,
  calledEntries,
  nextEntry,
  showQueueReducer,
  validShowQueue,
  waitingEntries,
  type ShowQueue,
} from '../../utils/showQueue';
import { applyCommand, asCommands, type RemoteView } from '../../utils/showRemote';
import { DEFAULT_SIGNUP } from '../../utils/showNight';
import { STAGE_CHANNEL_NAME, type StageMessage, type StageScene } from '../../utils/stageLink';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { VIDEO, installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';

const entry = (
  id: string,
  singer: string,
  status: ShowQueue[number]['status'] = 'waiting',
  hold = false
): ShowQueue[number] => ({ id, singer, status, source: VIDEO, ...(hold ? { hold: true } : {}) });

const names = (queue: ShowQueue) => queue.map((e) => (e.hold ? `${e.singer} (hold)` : e.singer));

describe('the rule', () => {
  const line: ShowQueue = [entry('a', 'Ana'), entry('b', 'Bo'), entry('c', 'Cy')];

  it('keeps a held singer in their place and calls the one behind them', () => {
    const held = showQueueReducer(line, { type: 'hold', id: 'a', on: true });

    expect(names(waitingEntries(held))).toEqual(['Ana (hold)', 'Bo', 'Cy']);
    expect(names(calledEntries(held))).toEqual(['Bo', 'Cy']);
    expect(nextEntry(held)?.singer).toBe('Bo');
  });

  it('ends the hold with the same action, and the singer is next again', () => {
    const held = showQueueReducer(line, { type: 'hold', id: 'a', on: true });
    const back = showQueueReducer(held, { type: 'hold', id: 'a', on: false });

    expect(back).toEqual(line);
    expect(nextEntry(back)?.singer).toBe('Ana');
  });

  it('changes nothing when asked twice, or for somebody who is not waiting', () => {
    const held = showQueueReducer(line, { type: 'hold', id: 'a', on: true });
    expect(showQueueReducer(held, { type: 'hold', id: 'a', on: true })).toBe(held);
    expect(showQueueReducer(line, { type: 'hold', id: 'a', on: false })).toBe(line);
    expect(showQueueReducer(line, { type: 'hold', id: 'nobody', on: true })).toBe(line);

    const sung = [entry('a', 'Ana', 'done'), entry('p', 'Pat', 'playing'), entry('b', 'Bo')];
    expect(showQueueReducer(sung, { type: 'hold', id: 'a', on: true })).toBe(sung);
    expect(showQueueReducer(sung, { type: 'hold', id: 'p', on: true })).toBe(sung);
  });

  it('has nobody next when everybody waiting is on hold', () => {
    const all = line.reduce<ShowQueue>(
      (queue, e) => showQueueReducer(queue, { type: 'hold', id: e.id, on: true }),
      line
    );
    expect(nextEntry(all)).toBeNull();
    expect(waitingEntries(all)).toHaveLength(3);
  });

  it('ends the hold when the singer’s song is started', () => {
    const held = showQueueReducer(line, { type: 'hold', id: 'a', on: true });
    const started = showQueueReducer(held, { type: 'start', id: 'a' });

    expect(started[0]).toEqual(entry('a', 'Ana', 'playing'));
  });

  it('ends the hold when the singer is taken off, and they come back without it', () => {
    const held = showQueueReducer(line, { type: 'hold', id: 'a', on: true });
    const off = showQueueReducer(held, { type: 'set-aside', id: 'a' });
    expect(off[0]).toEqual(entry('a', 'Ana', 'skipped'));

    const back = showQueueReducer(off, { type: 'recall', id: 'a' });
    expect(back[0]).toEqual(entry('a', 'Ana'));
  });

  it('lets a held singer be moved like anybody waiting', () => {
    const held = showQueueReducer(line, { type: 'hold', id: 'a', on: true });
    const moved = showQueueReducer(held, { type: 'move', id: 'a', by: 1 });

    expect(names(moved)).toEqual(['Bo', 'Ana (hold)', 'Cy']);
  });

  it('reads a hold only as true, and only of somebody waiting', () => {
    const read = validShowQueue([
      { ...entry('a', 'Ana'), hold: true },
      { ...entry('b', 'Bo'), hold: 'yes' },
      { ...entry('c', 'Cy'), hold: false },
      { ...entry('d', 'Dana', 'done'), hold: true },
    ]);

    expect(read).toEqual([
      entry('a', 'Ana', 'waiting', true),
      entry('b', 'Bo'),
      entry('c', 'Cy'),
      entry('d', 'Dana', 'done'),
    ]);
  });
});

describe('the remote’s command', () => {
  const view = (queue: ShowQueue): RemoteView => ({
    queue,
    inbox: [],
    turns: true,
    wheel: 'videos',
    signup: DEFAULT_SIGNUP,
    status: null,
  });

  it('is read with the entry it names and whether the hold is on', () => {
    expect(
      asCommands([
        { id: 'c-hold-1', name: 'hold', entry: 'a', on: true },
        { id: 'c-hold-2', name: 'hold', entry: 'a', on: false },
        { id: 'c-hold-3', name: 'hold', entry: 'a' },
        { id: 'c-hold-4', name: 'hold', on: true },
      ])
    ).toEqual([
      { id: 'c-hold-1', name: 'hold', entry: 'a', on: true },
      { id: 'c-hold-2', name: 'hold', entry: 'a', on: false },
    ]);
  });

  it('gives the same night applied twice', () => {
    const start = view([entry('a', 'Ana'), entry('b', 'Bo')]);
    const once = applyCommand(start, { name: 'hold', entry: 'a', on: true });
    const twice = applyCommand(once, { name: 'hold', entry: 'a', on: true });

    expect(names(once.queue)).toEqual(['Ana (hold)', 'Bo']);
    expect(twice).toBe(once);
    expect(applyCommand(start, { name: 'hold', entry: 'gone', on: true })).toBe(start);
  });
});

describe('a guest’s phone', () => {
  const waiting = (singer: string, more: Partial<LineEntry> = {}): LineEntry => ({
    singer,
    title: `${singer}’s song`,
    yours: false,
    ...more,
  });
  const lineOf = (entries: LineEntry[], now: LineEntry | null = null): ShowLine => ({
    title: 'Karaoke night',
    theme: '',
    open: true,
    held: true,
    hostOn: true,
    now,
    waiting: entries,
    pending: [],
    limit: 3,
    firstTimers: false,
    lastCall: null,
    sung: 0,
    cheers: false,
    // A singer was called and was not there: the night is under way
    moving: true,
  });
  const nothing = () => Promise.resolve();

  it('is next when the singer ahead of it is on hold', () => {
    const mine = waiting('Bo', { yours: true, id: 'b' });
    const line = lineOf([waiting('Ana', { hold: true }), mine, waiting('Cy')]);

    expect(calledAhead(line, mine)).toBe(0);
    expect(yourTurn(line)).toEqual({ kind: 'up', song: 'Bo’s song', key: 'b' });

    render(
      <JoinYourSongs line={line} justSignedUp={false} onTakeBack={nothing} onChangeSong={nothing} />
    );
    expect(screen.getByTestId('join-place')).toHaveTextContent('You are next.');
    expect(screen.getByTestId('join-own-songs')).toHaveTextContent('next to sing');
  });

  it('is told it is on hold, not that it is next', () => {
    const mine = waiting('Ana', { yours: true, id: 'a', hold: true, wait: 0 });
    const line = lineOf([mine, waiting('Bo')]);

    expect(yourTurn(line)).toBeNull();

    render(
      <JoinYourSongs line={line} justSignedUp={false} onTakeBack={nothing} onChangeSong={nothing} />
    );
    expect(screen.getByTestId('join-on-hold')).toHaveTextContent(
      'Your place is kept: tell the host when you are back.'
    );
    expect(screen.queryByTestId('join-place')).not.toBeInTheDocument();
    expect(screen.getByTestId('join-own-songs')).toHaveTextContent('on hold');
  });

  it('counts its place among the singers who are called', () => {
    const mine = waiting('Dana', { yours: true, id: 'd' });
    const line = lineOf([waiting('Ana', { hold: true }), waiting('Bo'), waiting('Cy'), mine]);

    render(
      <JoinYourSongs line={line} justSignedUp={false} onTakeBack={nothing} onChangeSong={nothing} />
    );
    expect(screen.getByTestId('join-place')).toHaveTextContent('You are 3rd in the line.');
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
    // A stage window, as far as the host screen can tell: it is sent the scenes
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

  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const last = <T,>(list: T[]): T => list[list.length - 1];
  const savedQueue = () => last(server.saves).queue as ShowQueue;
  const queueRegion = () => screen.getByRole('region', { name: /^Queue/ });
  const upNext = () => screen.getByRole('region', { name: /^(Up next|Nobody is on)$/ });

  async function open(queue: ShowQueue) {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(queue));
    render(
      <ToastProvider>
        <ShowApp />
      </ToastProvider>
    );
    await screen.findByRole('heading', { name: 'Add a singer' });
    await pass(SAVE_DELAY_MS + 50);
  }

  it('holds a singer’s place from their row, calls the next one and saves it', async () => {
    await open([entry('a', 'Ana'), entry('b', 'Bo'), entry('c', 'Cy')]);
    expect(within(upNext()).getByText('Ana')).toBeInTheDocument();

    await user().click(screen.getByRole('button', { name: 'Put Ana on hold' }));

    // Still first in the queue, and said to be on hold
    const rows = within(queueRegion()).getAllByTestId('show-queue-row');
    expect(rows[0]).toHaveTextContent('Ana');
    expect(within(rows[0]).getByTestId('queue-on-hold')).toHaveTextContent('On hold');
    expect(screen.getByTestId('show-queue-held')).toHaveTextContent('1 on hold');
    expect(screen.getByTestId('show-queue-said')).toHaveTextContent(
      'Ana is on hold and keeps their place'
    );
    // The one behind them is called
    expect(within(upNext()).getByText('Bo')).toBeInTheDocument();
    expect(within(upNext()).queryByText('Ana')).not.toBeInTheDocument();

    await pass(SAVE_DELAY_MS + 50);
    expect(savedQueue().map((e) => [e.singer, e.hold === true])).toEqual([
      ['Ana', true],
      ['Bo', false],
      ['Cy', false],
    ]);

    await user().click(screen.getByRole('button', { name: 'Ana is back' }));

    expect(screen.queryByTestId('queue-on-hold')).not.toBeInTheDocument();
    expect(within(upNext()).getByText('Ana')).toBeInTheDocument();
    await pass(SAVE_DELAY_MS + 50);
    expect(savedQueue().some((e) => e.hold)).toBe(false);
  });

  it('leaves a held singer off the TV’s cards', async () => {
    await open([entry('a', 'Ana'), entry('b', 'Bo'), entry('c', 'Cy')]);
    await user().click(screen.getByRole('button', { name: 'Put Ana on hold' }));
    stage.postMessage({ type: 'hello' });
    await pass(50);

    const card = last(scenes);
    expect(card.kind).toBe('upnext');
    if (card.kind !== 'upnext') return;
    expect(card.now.singer).toBe('Bo');
    expect(card.next.map((billing) => billing.singer)).toEqual(['Cy']);
  });

  it('says so when everybody waiting is on hold', async () => {
    await open([entry('a', 'Ana')]);
    await user().click(screen.getByRole('button', { name: 'Put Ana on hold' }));

    expect(upNext()).toHaveTextContent('Everybody waiting is on hold.');
    expect(within(queueRegion()).getAllByTestId('show-queue-row')).toHaveLength(1);
  });

  it('ends the hold when the singer is started from their row', async () => {
    await open([entry('a', 'Ana', 'waiting', true), entry('b', 'Bo')]);
    expect(within(upNext()).getByText('Bo')).toBeInTheDocument();

    await user().click(screen.getByRole('button', { name: 'Start Ana' }));
    await pass(SAVE_DELAY_MS + 50);

    expect(savedQueue()[0]).toMatchObject({ singer: 'Ana', status: 'playing' });
    expect(savedQueue()[0].hold).toBeUndefined();
  });

  it('does what the phone asks: a hold, and the end of it', async () => {
    await open([entry('a', 'Ana'), entry('b', 'Bo')]);

    server.remoteAsks({ name: 'hold', entry: 'a', on: true });
    await pass(HOST_BEAT_MS + 50);
    await pass(50);
    expect(screen.getByTestId('queue-on-hold')).toBeInTheDocument();
    expect(within(upNext()).getByText('Bo')).toBeInTheDocument();

    server.remoteAsks({ name: 'hold', entry: 'a', on: false });
    await pass(HOST_BEAT_MS + 50);
    await pass(50);
    expect(screen.queryByTestId('queue-on-hold')).not.toBeInTheDocument();
    expect(within(upNext()).getByText('Ana')).toBeInTheDocument();
  });
});
