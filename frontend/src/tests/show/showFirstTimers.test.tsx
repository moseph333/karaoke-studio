/**
 * A first-timers night: the host's switch, somebody's word on whether a singer is here for
 * the first time (the guest's from their phone, the host's on the row), what the room's
 * history makes of a name when nobody said, and the welcome the TV's cards give.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowApp } from '../../components/show/ShowApp';
import { ShowQueueList } from '../../components/show/ShowQueueList';
import { UpNextCard, WalkOnCard } from '../../components/stage-window/StageCards';
import { ToastProvider } from '../../hooks/useToast';
import { HOST_BEAT_MS, SAVE_DELAY_MS } from '../../hooks/useShowSync';
import { setAuthToken, setShowToken } from '../../api';
import type { PastNight, PastSinger } from '../../utils/showHistory';
import { asLine } from '../../utils/showJoin';
import { DEFAULT_SIGNUP, asSignupSettings, asSignups } from '../../utils/showNight';
import {
  SHOW_QUEUE_STORAGE_KEY,
  showQueueReducer,
  validShowQueue,
  type ShowEntry,
  type ShowQueue,
} from '../../utils/showQueue';
import {
  FIRST_TIME_NIGHTS,
  FIRST_TIME_NOTE,
  entryNote,
  isFirstTimer,
} from '../../utils/showWalkOn';
import { STAGE_CHANNEL_NAME, type StageMessage, type StageScene } from '../../utils/stageLink';
import { installFakeLocks, removeFakeLocks } from '../helpers/fakeLocks';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { VIDEO, installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';

const entry = (id: string, singer: string, more: Partial<ShowEntry> = {}): ShowEntry => ({
  id,
  singer,
  status: 'waiting',
  source: VIDEO,
  ...more,
});

const NOW = Date.UTC(2026, 11, 8, 22);
const DAY = 24 * 60 * 60;
/** A history old enough to know its regulars: nights on earlier days, and who sang. */
const nightsAgo = (days: number): PastNight =>
  ({ id: `n${days}`, endedAt: NOW / 1000 - days * DAY }) as PastNight;
const regular = (name: string, songs: number, daysAgo = 7): PastSinger =>
  ({ name, songs, lastAt: NOW / 1000 - daysAgo * DAY }) as PastSinger;
const young = { singers: [], nights: [] };
const grown = {
  singers: [regular('Ana', 4)],
  nights: Array.from({ length: FIRST_TIME_NIGHTS }, (_, at) => nightsAgo(at + 1)),
};

describe('the rule', () => {
  const line: ShowQueue = [entry('a', 'Ana'), entry('b', 'Bo')];

  it('keeps the host’s word on an entry, yes or no', () => {
    const yes = showQueueReducer(line, { type: 'first', id: 'b', on: true });
    expect(yes[1]).toEqual(entry('b', 'Bo', { first: true }));
    expect(yes[0]).toBe(line[0]);

    const no = showQueueReducer(yes, { type: 'first', id: 'b', on: false });
    expect(no[1]).toEqual(entry('b', 'Bo', { first: false }));
  });

  it('changes nothing when told what it knows, or of somebody who is not there', () => {
    const yes = showQueueReducer(line, { type: 'first', id: 'b', on: true });
    expect(showQueueReducer(yes, { type: 'first', id: 'b', on: true })).toBe(yes);
    expect(showQueueReducer(line, { type: 'first', id: 'nobody', on: true })).toBe(line);
  });

  it('adds a singer with what was said of them, and with nothing when nobody said', () => {
    const add = (first?: boolean) =>
      showQueueReducer([], { type: 'add', id: 'n', singer: 'Nia', source: VIDEO, first });

    expect(add(true)[0].first).toBe(true);
    expect(add(false)[0].first).toBe(false);
    expect('first' in add()[0]).toBe(false);
  });

  it('drops the word when a singer who has sung goes again, and keeps it for an undo', () => {
    const sung: ShowQueue = [entry('b', 'Bo', { first: true, status: 'done' })];

    // Put back by mistake: still their first song
    expect(showQueueReducer(sung, { type: 'recall', id: 'b' })[0].first).toBe(true);
    // Going again: they have sung here now
    expect('first' in showQueueReducer(sung, { type: 'again', id: 'b' })[0]).toBe(false);
    // Passed over and back: they have not sung yet
    const skipped: ShowQueue = [entry('b', 'Bo', { first: true, status: 'skipped' })];
    expect(showQueueReducer(skipped, { type: 'again', id: 'b' })[0].first).toBe(true);
    // The host's no stands either way
    const not: ShowQueue = [entry('b', 'Bo', { first: false, status: 'done' })];
    expect(showQueueReducer(not, { type: 'again', id: 'b' })[0].first).toBe(false);
  });

  it('reads only a yes or a no', () => {
    const read = validShowQueue([
      { ...entry('a', 'Ana'), first: true },
      { ...entry('b', 'Bo'), first: false },
      { ...entry('c', 'Cy'), first: 'yes' },
      { ...entry('d', 'Dana'), first: 1 },
    ]);

    expect(read).toEqual([
      entry('a', 'Ana', { first: true }),
      entry('b', 'Bo', { first: false }),
      entry('c', 'Cy'),
      entry('d', 'Dana'),
    ]);
  });
});

describe('whether somebody is here for the first time', () => {
  it('takes somebody’s word before the history’s guess', () => {
    // The history knows Ana well; the host says it is her first time all the same
    const marked = entry('a', 'Ana', { first: true });
    expect(isFirstTimer(marked, [marked], grown, NOW)).toBe(true);
    expect(entryNote(marked, [marked], grown, NOW)).toBe(FIRST_TIME_NOTE);

    // The history has never heard of Zed; the host says he has sung here before
    const known = entry('z', 'Zed', { first: false });
    expect(isFirstTimer(known, [known], grown, NOW)).toBe(false);
    expect(entryNote(known, [known], grown, NOW)).toBeNull();
  });

  it('asks the history when nobody said, and a young history says nothing', () => {
    const zed = entry('z', 'Zed');
    expect(isFirstTimer(zed, [zed], grown, NOW)).toBe(true);
    expect(entryNote(zed, [zed], grown, NOW)).toBe(FIRST_TIME_NOTE);
    expect(isFirstTimer(zed, [zed], young, NOW)).toBe(false);
    expect(entryNote(zed, [zed], young, NOW)).toBeNull();

    const ana = entry('a', 'Ana');
    expect(isFirstTimer(ana, [ana], grown, NOW)).toBe(false);
    expect(entryNote(ana, [ana], grown, NOW)).toBe('Welcome back');
  });

  it('keeps the history’s other notes when the host says they are no first-timer', () => {
    const ana = entry('a', 'Ana', { first: false });
    expect(entryNote(ana, [ana], grown, NOW)).toBe('Welcome back');
  });

  it('never guesses for a duet, and takes somebody’s word for one', () => {
    const duet = entry('d', 'Zed', { partners: ['Yan'] });
    expect(isFirstTimer(duet, [duet], grown, NOW)).toBe(false);

    const said = { ...duet, first: true };
    expect(isFirstTimer(said, [said], grown, NOW)).toBe(true);
  });

  it('welcomes nobody twice: once a song of theirs has been on, they have sung', () => {
    const second = entry('b2', 'Bo', { first: true });
    const afterOne: ShowQueue = [entry('b1', 'Bo', { first: true, status: 'done' }), second];
    expect(isFirstTimer(second, afterOne, young, NOW)).toBe(false);

    const onNow: ShowQueue = [entry('b1', 'bo ', { status: 'playing' }), second];
    expect(isFirstTimer(second, onNow, young, NOW)).toBe(false);

    // As a partner of somebody else's song, too
    const sangAlong: ShowQueue = [entry('x', 'Ana', { partners: ['Bo'], status: 'done' }), second];
    expect(isFirstTimer(second, sangAlong, young, NOW)).toBe(false);

    // Two songs waiting: both are still their first until one has been on
    const waiting: ShowQueue = [entry('b1', 'Bo', { first: true }), second];
    expect(isFirstTimer(second, waiting, young, NOW)).toBe(true);
    // Somebody passed over has not sung
    const passed: ShowQueue = [entry('b1', 'Bo', { status: 'skipped' }), second];
    expect(isFirstTimer(second, passed, young, NOW)).toBe(true);
  });
});

describe('what the server says', () => {
  it('reads the switch among the sign-up settings, off until it says on', () => {
    expect(DEFAULT_SIGNUP.first_timers).toBe(false);
    expect(asSignupSettings({ open: true })?.first_timers).toBe(false);
    expect(asSignupSettings({ open: true, first_timers: true })?.first_timers).toBe(true);
    expect(asSignupSettings({ open: true, first_timers: 'yes' })?.first_timers).toBe(false);
  });

  it('reads a guest’s word on their sign-up, and only a yes', () => {
    const signups = asSignups([
      { id: 'g1', singer: 'Bo', source: VIDEO, first: true },
      { id: 'g2', singer: 'Cy', source: VIDEO, first: false },
      { id: 'g3', singer: 'Dee', source: VIDEO },
    ]);

    expect(signups.map((signup) => signup.first)).toEqual([true, undefined, undefined]);
  });

  it('tells a guest’s page whether it is a first-timers night', () => {
    expect(asLine({}).firstTimers).toBe(false);
    expect(asLine({ first_timers: true }).firstTimers).toBe(true);
    expect(asLine({ first_timers: 1 }).firstTimers).toBe(false);
  });
});

describe('the queue’s rows', () => {
  const waiting: ShowQueue = [entry('a', 'Ana'), entry('b', 'Bo', { partners: ['Cy'] })];
  const nothing = () => undefined;

  function list(props: Partial<React.ComponentProps<typeof ShowQueueList>> = {}) {
    return render(
      <ShowQueueList
        waiting={waiting}
        finished={[]}
        videos={{}}
        busy={false}
        onStart={nothing}
        onMove={nothing}
        onPlace={nothing}
        onRemove={nothing}
        onAgain={nothing}
        onClearFinished={nothing}
        {...props}
      />
    );
  }

  it('has no switch and no word on anybody until the list is given them', () => {
    list();

    expect(screen.queryByRole('switch', { name: /First-timers night/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^First time here/ })).toBeNull();
    expect(screen.queryByTestId('queue-first-timer')).toBeNull();
  });

  it('offers the switch, and says nothing of anybody while it is off', async () => {
    const onFirstTimersChange = vi.fn();
    list({
      firstTimers: false,
      onFirstTimersChange,
      isFirstTimer: () => true,
      onFirstTimer: nothing,
    });

    const turn = screen.getByRole('switch', { name: /First-timers night/ });
    expect(turn).toHaveAttribute('aria-checked', 'false');
    // Under the singers, with the queue's other switch
    expect(screen.getByTestId('show-queue-rules')).toContainElement(turn);
    expect(
      screen.getByTestId('show-queue').compareDocumentPosition(turn) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^First time here/ })).toBeNull();
    expect(screen.queryByTestId('queue-first-timer')).toBeNull();

    await userEvent.click(turn);
    expect(onFirstTimersChange).toHaveBeenCalledWith(true);
  });

  it('says who is here for the first time, and takes the host’s word either way', async () => {
    const onFirstTimer = vi.fn();
    list({
      firstTimers: true,
      onFirstTimersChange: nothing,
      isFirstTimer: (each) => each.id === 'a',
      onFirstTimer,
    });

    const [ana, duet] = screen.getAllByTestId('show-queue-row');
    expect(within(ana).getByTestId('queue-first-timer')).toHaveTextContent('First time here');
    expect(within(duet).queryByTestId('queue-first-timer')).toBeNull();
    // A pressed button for the one who is, by the names the row is called by
    const isNew = screen.getByRole('button', { name: 'First time here: Ana' });
    const notNew = screen.getByRole('button', { name: 'First time here: Bo & Cy' });
    expect(isNew).toHaveAttribute('aria-pressed', 'true');
    expect(notNew).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(isNew);
    expect(onFirstTimer).toHaveBeenLastCalledWith('a', false);
    expect(screen.getByTestId('show-queue-said')).toHaveTextContent('Ana has sung here before');

    await userEvent.click(notNew);
    expect(onFirstTimer).toHaveBeenLastCalledWith('b', true);
    expect(screen.getByTestId('show-queue-said')).toHaveTextContent(
      'Bo & Cy is singing here for the first time'
    );
  });
});

describe('the TV’s cards', () => {
  const billing = { singer: 'Bo', title: 'Jolene' };

  it('welcome a first-timer who is called, in place of the history’s note', () => {
    render(
      <UpNextCard
        title="Friday"
        now={{ ...billing, note: FIRST_TIME_NOTE, first: true }}
        next={[]}
      />
    );

    expect(screen.getByTestId('stage-first-timer')).toHaveTextContent('First time at the mic');
    expect(screen.getByTestId('stage-confetti')).toHaveAttribute('aria-hidden', 'true');
    // Said once, not twice
    expect(screen.queryByTestId('stage-singer-note')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Bo');
  });

  it('say only the note on a night that is not a first-timers night', () => {
    render(<UpNextCard title="Friday" now={{ ...billing, note: FIRST_TIME_NOTE }} next={[]} />);

    expect(screen.queryByTestId('stage-first-timer')).toBeNull();
    expect(screen.queryByTestId('stage-confetti')).toBeNull();
    expect(screen.getByTestId('stage-singer-note')).toHaveTextContent(FIRST_TIME_NOTE);
  });

  it('let the host’s shout-out head the card, with the note under the name', () => {
    render(
      <UpNextCard
        title="Friday"
        now={{ ...billing, note: FIRST_TIME_NOTE, first: true }}
        next={[]}
        shout={{ text: 'Happy birthday Sam!' }}
      />
    );

    expect(screen.getByTestId('stage-shout')).toHaveTextContent('Happy birthday Sam!');
    expect(screen.queryByTestId('stage-first-timer')).toBeNull();
    expect(screen.getByTestId('stage-singer-note')).toHaveTextContent(FIRST_TIME_NOTE);
  });

  it('count a first-timer in with a welcome', () => {
    const until = Date.now() + 3000;
    const { unmount } = render(
      <WalkOnCard
        title="Friday"
        now={{ ...billing, note: FIRST_TIME_NOTE, first: true }}
        until={until}
      />
    );

    const card = screen.getByTestId('stage-walk-on');
    expect(card).toHaveTextContent('Friday · A big welcome for');
    expect(within(card).getByTestId('stage-first-timer')).toHaveTextContent(
      'First time at the mic'
    );
    expect(within(card).getByTestId('stage-confetti')).toBeInTheDocument();
    expect(within(card).queryByTestId('stage-singer-note')).toBeNull();
    expect(within(card).getByTestId('stage-count')).toHaveTextContent('3');
    unmount();

    render(<WalkOnCard title="Friday" now={billing} until={until} />);
    expect(screen.getByTestId('stage-walk-on')).toHaveTextContent('Friday · Give it up for');
    expect(screen.queryByTestId('stage-first-timer')).toBeNull();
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
  const savedSwitch = () => (last(server.saves).signup as { first_timers?: boolean }).first_timers;
  const theSwitch = () => screen.getByRole('switch', { name: /First-timers night/ });
  const calledCard = async () => {
    stage.postMessage({ type: 'hello' });
    await pass(50);
    const card = last(scenes);
    if (card.kind !== 'upnext') throw new Error(`the card is ${card.kind}`);
    return card;
  };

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

  it('starts with the switch off, and no word on anybody', async () => {
    await open([entry('a', 'Ana'), entry('b', 'Bo')]);

    expect(theSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('button', { name: /^First time here/ })).toBeNull();
    expect((await calledCard()).now).toEqual({ singer: 'Ana', title: VIDEO.title });
  });

  it('turns the night on, takes the host’s word on a singer and saves both', async () => {
    await open([entry('a', 'Ana'), entry('b', 'Bo')]);

    await user().click(theSwitch());

    expect(theSwitch()).toHaveAttribute('aria-checked', 'true');
    await pass(SAVE_DELAY_MS + 50);
    expect(savedSwitch()).toBe(true);
    // The history is too young to guess: nobody is new until somebody says so
    const mark = screen.getByRole('button', { name: 'First time here: Ana' });
    expect(mark).toHaveAttribute('aria-pressed', 'false');

    await user().click(mark);

    expect(screen.getByRole('button', { name: 'First time here: Ana' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    const [ana, bo] = screen.getAllByTestId('show-queue-row');
    expect(within(ana).getByTestId('queue-first-timer')).toBeInTheDocument();
    expect(within(bo).queryByTestId('queue-first-timer')).toBeNull();
    await pass(SAVE_DELAY_MS + 50);
    expect(savedQueue().map((e) => [e.singer, e.first])).toEqual([
      ['Ana', true],
      ['Bo', undefined],
    ]);
    // The TV welcomes her
    expect((await calledCard()).now).toEqual({
      singer: 'Ana',
      title: VIDEO.title,
      note: FIRST_TIME_NOTE,
      first: true,
    });

    // The host thinks again
    await user().click(screen.getByRole('button', { name: 'First time here: Ana' }));

    expect(screen.queryByTestId('queue-first-timer')).toBeNull();
    await pass(SAVE_DELAY_MS + 50);
    expect(savedQueue()[0].first).toBe(false);
    expect((await calledCard()).now).toEqual({ singer: 'Ana', title: VIDEO.title });
  });

  it('keeps the word and stops the welcome when the night is turned off again', async () => {
    await open([entry('a', 'Ana', { first: true })]);
    await user().click(theSwitch());
    expect((await calledCard()).now.first).toBe(true);

    await user().click(theSwitch());

    await pass(SAVE_DELAY_MS + 50);
    expect(savedSwitch()).toBe(false);
    expect(screen.queryByRole('button', { name: /^First time here/ })).toBeNull();
    expect(screen.queryByTestId('queue-first-timer')).toBeNull();
    // Still said quietly, as the history's note is on any night
    const { now } = await calledCard();
    expect(now.first).toBeUndefined();
    expect(now.note).toBe(FIRST_TIME_NOTE);
    expect(savedQueue()[0].first).toBe(true);
  });

  it('opens on a first-timers night the server has, with what was said of each singer', async () => {
    server.night.signup = { ...server.night.signup, first_timers: true };
    server.night.queue = [entry('a', 'Ana', { first: true }), entry('b', 'Bo', { first: false })];
    server.night.rev = 3;
    await open([]);

    expect(theSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'First time here: Ana' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'First time here: Bo' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
  });

  it('takes a guest’s word from their phone when their sign-up is added', async () => {
    // A venue that adds each singer itself
    server.night.signup.auto = false;
    await open([]);
    await user().click(theSwitch());
    await user().click(screen.getByRole('switch', { name: /Take sign-ups by phone/ }));
    await pass(SAVE_DELAY_MS + 50);
    server.night.inbox.push({ id: 'g1', singer: 'Dana', source: VIDEO, device: 'p1', first: true });
    server.guestSignsUp('Eli', VIDEO, 'g2');
    await pass(HOST_BEAT_MS + 50);

    await user().click(
      await screen.findByRole('button', { name: `Add Dana to the queue: ${VIDEO.title}` })
    );
    await user().click(
      screen.getByRole('button', { name: `Add Eli to the queue: ${VIDEO.title}` })
    );

    expect(screen.getByRole('button', { name: 'First time here: Dana' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'First time here: Eli' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    await pass(SAVE_DELAY_MS + 50);
    expect(savedQueue().map((e) => [e.singer, e.first])).toEqual([
      ['Dana', true],
      ['Eli', undefined],
    ]);
    expect((await calledCard()).now).toMatchObject({ singer: 'Dana', first: true });
  });
});
