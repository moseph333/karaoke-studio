/**
 * Duets and groups: one song sung by more than one person. The entry names who signed up
 * and who sings with them (`partners`); it is called by all their names on every screen,
 * and it is a turn for each of them. The rule (`utils/showQueue`), the field in Add a
 * singer, the host screen, the remote's command, a guest's sign-up and a night's setlists.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowApp } from '../../components/show/ShowApp';
import { ShowAddSinger } from '../../components/show/ShowAddSinger';
import { ToastProvider } from '../../hooks/useToast';
import { HOST_BEAT_MS, SAVE_DELAY_MS } from '../../hooks/useShowSync';
import { setAuthToken, setShowToken } from '../../api';
import { walkUpOf, type WalkUp } from '../../utils/houseMusic';
import { singersOfNight } from '../../utils/setlist';
import { creditOfPast, creditsOf, sungInQueue } from '../../utils/showCredits';
import { signUp } from '../../utils/showJoin';
import { asSignups } from '../../utils/showNight';
import {
  PARTNERS_MAX,
  SHOW_QUEUE_STORAGE_KEY,
  billedName,
  billingOf,
  cleanPartners,
  joinNames,
  joinedNote,
  showQueueReducer,
  singersOf,
  turnPlace,
  typedPartners,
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
  partners: string[] = [],
  status: ShowQueue[number]['status'] = 'waiting'
): ShowQueue[number] => ({
  id,
  singer,
  status,
  source: VIDEO,
  ...(partners.length > 0 ? { partners } : {}),
});

const names = (queue: ShowQueue) => queue.map(billedName);

describe('who sings a song', () => {
  it('reads the names typed into one field, told apart by commas, "&", "+" or "and"', () => {
    expect(typedPartners('Sam', 'Dana')).toEqual(['Sam']);
    expect(typedPartners('Sam, Lee', 'Dana')).toEqual(['Sam', 'Lee']);
    expect(typedPartners('Sam & Lee', 'Dana')).toEqual(['Sam', 'Lee']);
    expect(typedPartners('Sam + Lee and  Mo ', 'Dana')).toEqual(['Sam', 'Lee', 'Mo']);
    expect(typedPartners('', 'Dana')).toEqual([]);
    expect(typedPartners(' , ', 'Dana')).toEqual([]);
  });

  it('leaves names that hold "and" whole', () => {
    expect(typedPartners('Sandy, Andy', 'Dana')).toEqual(['Sandy', 'Andy']);
    expect(typedPartners('Amanda', 'Brandon')).toEqual(['Amanda']);
  });

  it('keeps each name once, never the singer’s own, and no more than the venue’s most', () => {
    expect(typedPartners('sam, SAM, dana, Lee', 'Dana')).toEqual(['sam', 'Lee']);
    expect(cleanPartners(['A', 'B', 'C', 'D', 'E'], 'Dana')).toHaveLength(PARTNERS_MAX);
    expect(cleanPartners('Sam', 'Dana')).toEqual([]);
    expect(cleanPartners([1, null, '  Sam   Smith '], 'Dana')).toEqual(['Sam Smith']);
  });

  it('calls an entry by all its names', () => {
    expect(joinNames(['Dana'])).toBe('Dana');
    expect(billedName(entry('a', 'Dana', ['Sam']))).toBe('Dana & Sam');
    expect(billedName(entry('a', 'Dana', ['Sam', 'Lee']))).toBe('Dana, Sam & Lee');
    expect(billedName(entry('a', 'Dana'))).toBe('Dana');
    expect(singersOf(entry('a', 'Dana', ['Sam']))).toEqual(['Dana', 'Sam']);
  });

  it('bills the TV’s cards with all the names', () => {
    expect(billingOf(entry('a', 'Dana', ['Sam']))).toEqual({
      singer: 'Dana & Sam',
      title: VIDEO.title,
    });
  });

  it('reads a stored queue’s partners and drops what is not a name', () => {
    const stored = [
      { ...entry('a', 'Dana'), partners: ['Sam', 'dana', 7] },
      { ...entry('b', 'Bo'), partners: [] },
      { ...entry('c', 'Cy'), partners: 'Lee' },
    ];
    const queue = validShowQueue(stored);

    expect(queue[0].partners).toEqual(['Sam']);
    expect(queue[1]).not.toHaveProperty('partners');
    expect(queue[2]).not.toHaveProperty('partners');
  });
});

describe('a duet’s turn', () => {
  const add = (queue: ShowQueue, id: string, singer: string, partners: string[] = []) =>
    showQueueReducer(queue, { type: 'add', id, singer, partners, source: VIDEO, turns: true });

  it('joins the line as a duet and keeps who sings it', () => {
    const queue = add([], 'a', 'Dana', ['Sam', 'Dana', '']);

    expect(queue[0]).toMatchObject({ singer: 'Dana', partners: ['Sam'] });
    expect(add([], 'b', 'Bo')[0]).not.toHaveProperty('partners');
  });

  it('counts as a turn for each of its singers', () => {
    // Dana and Sam sing together, then Bo; Sam's own song goes behind Bo's first
    let queue = add([], 'a', 'Dana', ['Sam']);
    queue = add(queue, 'b', 'Bo');
    queue = add(queue, 'c', 'Sam');

    expect(names(queue)).toEqual(['Dana & Sam', 'Bo', 'Sam']);

    // And Cy, who has not sung, goes ahead of Sam's second
    queue = add(queue, 'd', 'Cy');
    expect(names(queue)).toEqual(['Dana & Sam', 'Bo', 'Cy', 'Sam']);
  });

  it('waits for the partner who has sung the most', () => {
    // Ana has a song waiting; a duet of Ana and Zed is Ana's second, so it goes behind Bo
    let queue = add([], 'a', 'Ana');
    queue = add(queue, 'b', 'Bo');
    queue = add(queue, 'c', 'Zed', ['Ana']);
    queue = add(queue, 'd', 'Cy');

    expect(names(queue)).toEqual(['Ana', 'Bo', 'Cy', 'Zed & Ana']);
  });

  it('counts the duet on stage for both of its singers', () => {
    const queue: ShowQueue = [entry('p', 'Dana', ['Sam'], 'playing'), entry('b', 'Bo')];

    // Sam is on stage now: Sam's next song goes behind Bo
    expect(turnPlace(queue, 'Sam')).toBe(1);
    expect(turnPlace(queue, 'Cy')).toBe(1);
    expect(turnPlace(queue, ['Cy', 'Sam'])).toBe(1);
  });

  it('says where a duet joined, with all the names', () => {
    const queue: ShowQueue = [entry('a', 'Ana', ['Bo'])];

    expect(joinedNote([], 'Dana', true, ['Sam'])).toBe('Dana & Sam are in the queue');
    expect(joinedNote(queue, 'Cy', true)).toBe('Cy is in the queue');
    const waiting: ShowQueue = [entry('a', 'Ana', ['Bo']), entry('c', 'Ana')];
    expect(joinedNote(waiting, 'Dana', true, ['Sam'])).toBe(
      'Dana & Sam are in the queue, after Ana & Bo'
    );
  });

  it('comes up to the walk-up song of the first of them who has one', () => {
    const song = (id: string, singer: string) => ({ id, singer, title: `${singer}’s song` });
    const walkUps = [song('w1', 'Sam'), song('w2', 'Lee')] as unknown as WalkUp[];

    expect(walkUpOf(walkUps, entry('a', 'Dana', ['Lee', 'Sam']))?.id).toBe('w2');
    expect(walkUpOf(walkUps, entry('a', 'Sam', ['Lee']))?.id).toBe('w1');
    expect(walkUpOf(walkUps, entry('a', 'Dana'))).toBeNull();
  });
});

describe('the remote’s command', () => {
  const view: RemoteView = {
    queue: [],
    inbox: [],
    turns: true,
    wheel: 'videos',
    signup: DEFAULT_SIGNUP,
    status: null,
  };

  it('is read with its partners, and adds the duet', () => {
    const [command] = asCommands([
      { id: 'c1', name: 'add', entry: 'e1', singer: 'Dana', partners: ['Sam', 7], source: VIDEO },
    ]);

    expect(command).toMatchObject({ name: 'add', singer: 'Dana', partners: ['Sam'] });
    const after = applyCommand(view, command);
    expect(names(after.queue)).toEqual(['Dana & Sam']);
    // Twice is once
    expect(names(applyCommand(after, command).queue)).toEqual(['Dana & Sam']);
  });

  it('has no partners for a song sung alone', () => {
    const [command] = asCommands([
      { id: 'c1', name: 'add', entry: 'e1', singer: 'Dana', source: VIDEO },
    ]);

    expect(command).not.toHaveProperty('partners');
  });

  it('adds a phone’s duet from the sign-ups as a duet', () => {
    const inbox = asSignups([{ id: 'g1', singer: 'Dana', partners: ['Sam'], source: VIDEO }]);
    const after = applyCommand({ ...view, inbox }, { name: 'signup-add', entry: 'g1' });

    expect(after.queue[0]).toMatchObject({ singer: 'Dana', partners: ['Sam'] });
  });
});

describe('a guest’s phone and a night’s setlists', () => {
  afterEach(() => vi.unstubAllGlobals());

  const line = { title: 'Karaoke night', now: null, waiting: [], pending: [], limit: 3 };
  const sent = async (partners?: string[]) => {
    const fetched = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ line }), { headers: { 'Content-Type': 'application/json' } })
    );
    vi.stubGlobal('fetch', fetched);
    await signUp('CODE', 'phone-12345678', 'Dana', VIDEO, partners);
    return JSON.parse(String(fetched.mock.calls[0][1]?.body)) as Record<string, unknown>;
  };

  it('signs up with who sings along', async () => {
    expect(await sent(['Sam'])).toMatchObject({ singer: 'Dana', partners: ['Sam'] });
  });

  it('signs up alone as it always did', async () => {
    expect(await sent()).not.toHaveProperty('partners');
  });

  it('credits a duet as one part of the cast and counts both singers', () => {
    const queue: ShowQueue = [
      entry('a', 'Dana', ['Sam'], 'done'),
      entry('b', 'Sam', [], 'done'),
      entry('c', 'Bo', [], 'done'),
    ];

    const credits = creditsOf('Friday', sungInQueue(queue));

    expect(credits?.cast.map((part) => part.singer)).toEqual(['Dana & Sam', 'Sam', 'Bo']);
    expect(credits?.songs).toBe(3);
    expect(credits?.singers).toBe(3);
    // A past night's songs are credited the same way
    const past = creditOfPast({
      singer: 'Dana',
      partners: ['Sam'],
      title: 'Shallow',
      artist: '',
      kind: 'youtube',
      at: 0,
    });
    expect(past).toMatchObject({ singer: 'Dana & Sam', names: ['Dana', 'Sam'] });
  });

  it('gives each singer of a duet the song in their setlist', () => {
    const song = (singer: string, title: string, partners?: string[]) => ({
      singer,
      title,
      artist: '',
      kind: 'youtube' as const,
      at: 0,
      ...(partners ? { partners } : {}),
    });
    const singers = singersOfNight([
      song('Dana', 'Shallow', ['Sam']),
      song('Sam', 'Halo'),
      song('Bo', 'Jolene'),
    ]);

    expect(singers.map((one) => [one.name, one.songs.map((s) => s.title)])).toEqual([
      ['Dana', ['Shallow']],
      ['Sam', ['Shallow', 'Halo']],
      ['Bo', ['Jolene']],
    ]);
  });
});

describe('Add a singer', () => {
  const VIDEO_ROW = {
    id: 'WHayJZ3eMcE',
    title: 'Shallow (Karaoke Duet)',
    artist: 'Sing King',
    duration: 216,
    thumbnail: '',
    views: 1000,
    karaoke: true,
    notes: [],
  };

  beforeEach(() => {
    installFakeYouTube();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const answer = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          });
        if (String(input) === '/api/show/videos/search') return answer({ results: [VIDEO_ROW] });
        return answer({}, 404);
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    removeFakeYouTube();
  });

  async function pick() {
    fireEvent.change(screen.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'shallow' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(
      await screen.findByRole('button', { name: `Add the video ${VIDEO_ROW.title}` })
    );
  }

  it('hands over who sings with the singer', async () => {
    const onAdd = vi.fn();
    render(<ShowAddSinger onAdd={onAdd} />);
    fireEvent.change(screen.getByLabelText('Singer'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText('Singing with'), { target: { value: 'Sam and Lee' } });

    await pick();

    expect(onAdd).toHaveBeenCalledWith(
      'Dana',
      expect.objectContaining({ kind: 'youtube', videoId: VIDEO_ROW.id }),
      undefined,
      ['Sam', 'Lee']
    );
    // A clean slate for the next singer
    expect(screen.getByLabelText('Singing with')).toHaveValue('');
  });

  it('hands over a song sung alone as ever', async () => {
    const onAdd = vi.fn();
    render(<ShowAddSinger onAdd={onAdd} />);
    fireEvent.change(screen.getByLabelText('Singer'), { target: { value: 'Dana' } });
    // Their own name is nobody else
    fireEvent.change(screen.getByLabelText('Singing with'), { target: { value: 'dana' } });

    await pick();

    expect(onAdd).toHaveBeenCalledWith('Dana', expect.objectContaining({ kind: 'youtube' }));
  });

  it('names its fields so that only one is the singer’s', () => {
    render(<ShowAddSinger onAdd={vi.fn()} />);

    // The browser tests find the first by a name that contains "Singer"
    expect(screen.getAllByRole('textbox', { name: /singer/i })).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'Singing with' })).toBeInTheDocument();
  });

  it('says under the duet field that it is left empty for a song sung alone', () => {
    render(<ShowAddSinger onAdd={vi.fn()} />);

    const field = screen.getByRole('textbox', { name: 'Singing with' });
    expect(field).toHaveAccessibleDescription(
      /^Only for a duet or a group: up to \d+ more names, with commas between them\. Leave it empty for a song sung alone\.$/
    );
    // Names as the example, as on a guest's phone: "Nobody" read as something to type
    expect(field).toHaveAttribute('placeholder', 'Sam, Lee');
    expect(screen.queryByPlaceholderText(/Nobody/)).toBeNull();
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

  it('calls a duet by both names in the queue, up next and on the TV, and saves who sings', async () => {
    await open([entry('a', 'Dana', ['Sam']), entry('b', 'Bo')]);

    const rows = within(queueRegion()).getAllByTestId('show-queue-row');
    expect(rows[0]).toHaveTextContent('Dana & Sam');
    expect(within(upNext()).getByText('Dana & Sam')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Dana & Sam' })).toBeInTheDocument();

    expect(savedQueue()[0]).toMatchObject({ singer: 'Dana', partners: ['Sam'] });
    expect(savedQueue()[1]).not.toHaveProperty('partners');

    // A stage window is told who is next by both names
    stage.postMessage({ type: 'hello' } satisfies Partial<StageMessage> as StageMessage);
    await pass(100);
    const scene = last(scenes);
    expect(scene.kind).toBe('upnext');
    expect(JSON.stringify(scene)).toContain('Dana & Sam');
  });

  it('adds a phone’s duet as one entry for both singers', async () => {
    // A venue that adds each singer itself
    server.night.signup = { ...server.night.signup, open: true, auto: false };
    await open([entry('b', 'Bo')]);
    const signup = server.guestSignsUp('Dana', VIDEO);
    signup.partners = ['Sam'];
    await pass(HOST_BEAT_MS + 50);
    await pass(50);

    await user().click(
      await screen.findByRole('button', {
        name: `Add Dana & Sam to the queue: ${VIDEO.title}`,
      })
    );
    await pass(SAVE_DELAY_MS + 50);

    expect(names(waitingEntries(savedQueue()))).toEqual(['Bo', 'Dana & Sam']);
    expect(savedQueue()[1]).toMatchObject({ singer: 'Dana', partners: ['Sam'] });
    expect(screen.getByText('Dana & Sam are in the queue')).toBeInTheDocument();
  });

  it('does what the phone remote asks: a duet added from the phone', async () => {
    await open([entry('b', 'Bo')]);

    server.remoteAsks({
      name: 'add',
      entry: 'e-duet',
      singer: 'Dana',
      partners: ['Sam'],
      source: VIDEO,
    });
    await pass(HOST_BEAT_MS + 50);
    await pass(SAVE_DELAY_MS + 50);

    expect(savedQueue().find((e) => e.id === 'e-duet')).toMatchObject({
      singer: 'Dana',
      partners: ['Sam'],
    });
    expect(within(queueRegion()).getByText('Dana & Sam')).toBeInTheDocument();
  });
});
