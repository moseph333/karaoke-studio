/**
 * What a remote's command does to the night (`utils/showRemote`): the one rule the phone
 * shows a press by and the host screen judges a batch of presses by.
 */

import { describe, expect, it } from 'vitest';
import type { ShowQueue, ShowSource } from '../../utils/showQueue';
import {
  IDLE_STATUS,
  applyCommand,
  asCommands,
  asHostStatus,
  besideByPlace,
  besideByStep,
  canStart,
  newCommandId,
  placeBeside,
  type RemoteCommand,
  type RemoteView,
} from '../../utils/showRemote';

const SONG: ShowSource = {
  kind: 'library',
  projectId: 'p1',
  title: 'Harbor Lights',
  artist: 'Coastline Echo',
  duration: 62,
};

const entry = (id: string, singer: string, status: ShowQueue[number]['status'] = 'waiting') => ({
  id,
  singer,
  status,
  source: SONG,
});

const view = (queue: ShowQueue, change: Partial<RemoteView> = {}): RemoteView => ({
  queue,
  inbox: [],
  turns: false,
  wheel: 'both',
  signup: {
    open: false,
    auto: false,
    on_stage: true,
    code: '',
    limit: 3,
    first_timers: false,
    lastCall: null,
  },
  status: { ...IDLE_STATUS },
  ...change,
});

const order = (v: RemoteView) => v.queue.map((e) => `${e.singer}:${e.status}`);

describe('what a command does to the night', () => {
  it('puts another song in a singer’s place, twice the same as once', () => {
    const other: ShowSource = {
      kind: 'youtube',
      videoId: 'dQw4w9WgXcQ',
      title: 'Dancing Queen',
      artist: 'KaraFun',
    };
    const start = view([entry('a', 'Ana', 'playing')]);
    const once = applyCommand(start, { name: 'swap', entry: 'a', source: other });
    expect(once.queue[0].source).toEqual(other);
    expect(applyCommand(once, { name: 'swap', entry: 'a', source: other }).queue[0].source).toEqual(
      other
    );
  });

  it('starts a waiting singer only while nobody is on', () => {
    const waiting = view([entry('a', 'Ana'), entry('b', 'Bo')]);
    const started = applyCommand(waiting, { name: 'start', entry: 'b' });

    expect(order(started)).toContain('Bo:playing');
    expect(started.status).toMatchObject({ entry: 'b', loading: true, duration: 62 });
    // Somebody is on: a second start changes nothing
    expect(applyCommand(started, { name: 'start', entry: 'a' })).toBe(started);
    expect(canStart(started.queue, 'a')).toBe(false);
    expect(canStart(waiting.queue, 'nobody')).toBe(false);
  });

  it('picks a cut-off song up where the host screen says it stopped', () => {
    const cut = view([entry('a', 'Ana')], {
      status: { ...IDLE_STATUS, resume: { entry: 'a', at: 41 } },
    });

    expect(applyCommand(cut, { name: 'start', entry: 'a', resume: true }).status?.time).toBe(41);
    expect(applyCommand(cut, { name: 'start', entry: 'a' }).status?.time).toBe(0);
  });

  it('ends or skips only the singer the press was for', () => {
    const on = view([entry('a', 'Ana', 'playing'), entry('b', 'Bo')], {
      status: { ...IDLE_STATUS, entry: 'a', playing: true, time: 30, duration: 62 },
    });

    expect(applyCommand(on, { name: 'end', entry: 'b' })).toBe(on);
    const ended = applyCommand(on, { name: 'end', entry: 'a' });
    expect(order(ended)).toEqual(['Ana:done', 'Bo:waiting']);
    expect(ended.status).toMatchObject({ entry: null, playing: false, time: 0 });
    expect(order(applyCommand(on, { name: 'skip', entry: 'a' }))[0]).toBe('Ana:skipped');
  });

  it('carries a song’s end and the next singer’s start out in one go', () => {
    let night = view([entry('a', 'Ana', 'playing'), entry('b', 'Bo')]);
    for (const command of [
      { name: 'end', entry: 'a' },
      { name: 'start', entry: 'b' },
    ] satisfies RemoteCommand[]) {
      night = applyCommand(night, command);
    }

    expect(order(night)).toEqual(['Ana:done', 'Bo:playing']);
  });

  it('plays, pauses and sets the volume on the player it was told of', () => {
    const on = view([entry('a', 'Ana', 'playing')], {
      status: { ...IDLE_STATUS, entry: 'a', playing: true, time: 12 },
    });

    expect(applyCommand(on, { name: 'pause' }).status?.playing).toBe(false);
    expect(applyCommand(on, { name: 'restart' }).status?.time).toBe(0);
    expect(applyCommand(on, { name: 'volume', volume: 3 }).status?.volume).toBe(1);
    // Nobody on: there is nothing to play
    expect(applyCommand(view([entry('a', 'Ana')]), { name: 'play' }).status?.playing).toBe(false);
    // No host screen has spoken: nothing is made up
    expect(applyCommand(view([], { status: null }), { name: 'pause' }).status).toBeNull();
  });

  it('adds a sign-up to the queue or turns it away', () => {
    const night = view([entry('a', 'Ana')], {
      inbox: [{ id: 'g1', singer: 'Gus', source: SONG }],
    });

    const added = applyCommand(night, { name: 'signup-add', entry: 'g1' });
    expect(order(added)).toEqual(['Ana:waiting', 'Gus:waiting']);
    expect(added.inbox).toEqual([]);
    const away = applyCommand(night, { name: 'signup-turn-away', entry: 'g1' });
    expect(away.inbox).toEqual([]);
    expect(away.queue).toBe(night.queue);
    expect(applyCommand(night, { name: 'signup-add', entry: 'gone' })).toBe(night);
  });

  it('switches turns, sign-up and the shout-out', () => {
    const night = view([]);

    expect(applyCommand(night, { name: 'turns', on: true }).turns).toBe(true);
    expect(applyCommand(night, { name: 'turns', on: false })).toBe(night);
    expect(applyCommand(night, { name: 'wheel', wheel: 'library' }).wheel).toBe('library');
    expect(applyCommand(night, { name: 'wheel', wheel: 'both' })).toBe(night);
    expect(applyCommand(night, { name: 'signup', on: true }).signup.open).toBe(true);
    const up = applyCommand(night, { name: 'shout', text: 'Happy birthday Sam!' });
    expect(up.status?.shout).toEqual({ text: 'Happy birthday Sam!', confetti: false });
    expect(applyCommand(up, { name: 'shout-down' }).status?.shout).toBeNull();
  });

  it('gives the same night when a command is applied twice', () => {
    const night = view(
      [
        entry('d', 'Dana', 'done'),
        entry('a', 'Ana', 'playing'),
        entry('b', 'Bo'),
        entry('c', 'Cy'),
        entry('e', 'Eli'),
      ],
      {
        inbox: [{ id: 'g1', singer: 'Gus', source: SONG }],
        status: { ...IDLE_STATUS, entry: 'a', playing: true, time: 20, duration: 62 },
      }
    );
    const commands: RemoteCommand[] = [
      { name: 'play' },
      { name: 'pause' },
      { name: 'restart' },
      { name: 'retry' },
      { name: 'clear-finished' },
      { name: 'shout-down' },
      { name: 'end', entry: 'a' },
      { name: 'skip', entry: 'a' },
      { name: 'spin', entry: 'b' },
      { name: 'take-off', entry: 'c' },
      { name: 'again', entry: 'd' },
      { name: 'signup-add', entry: 'g1' },
      { name: 'signup-turn-away', entry: 'g1' },
      { name: 'start', entry: 'b' },
      { name: 'recall', entry: 'd' },
      { name: 'recall', entry: 'd', head: true },
      { name: 'add', entry: 'n1', singer: 'New', source: SONG },
      { name: 'move', entry: 'e', anchor: 'b', after: false },
      { name: 'move', entry: 'b', anchor: 'e', after: true },
      { name: 'volume', volume: 0.4 },
      { name: 'signup', on: true },
      { name: 'turns', on: true },
      { name: 'wheel', wheel: 'videos' },
      { name: 'shout', text: 'Last call', confetti: true },
    ];

    for (const command of commands) {
      const once = applyCommand(night, command);
      expect(applyCommand(once, command), command.name).toEqual(once);
    }
  });
});

describe('moving a singer beside another', () => {
  const line = ['a', 'b', 'c', 'd'];

  it('says where the singer stands afterwards', () => {
    expect(placeBeside(line, 'd', 'b', false)).toBe(1);
    expect(placeBeside(line, 'd', 'b', true)).toBe(2);
    expect(placeBeside(line, 'a', 'c', false)).toBe(1);
    expect(placeBeside(line, 'a', 'c', true)).toBe(2);
  });

  it('is nothing for a singer who stands there already, or is not waiting', () => {
    expect(placeBeside(line, 'a', 'b', false)).toBeNull();
    expect(placeBeside(line, 'b', 'a', true)).toBeNull();
    expect(placeBeside(line, 'a', 'a', true)).toBeNull();
    expect(placeBeside(line, 'x', 'a', true)).toBeNull();
    expect(placeBeside(line, 'a', 'x', true)).toBeNull();
  });

  it('names the neighbour for a step and for a dragged row', () => {
    expect(besideByStep(line, 'b', -1)).toEqual({ anchor: 'a', after: false });
    expect(besideByStep(line, 'b', 1)).toEqual({ anchor: 'c', after: true });
    expect(besideByStep(line, 'a', -1)).toBeNull();
    expect(besideByStep(line, 'd', 1)).toBeNull();
    expect(besideByPlace(line, 'a', 2)).toEqual({ anchor: 'c', after: true });
    expect(besideByPlace(line, 'd', 0)).toEqual({ anchor: 'a', after: false });
    expect(besideByPlace(line, 'b', 1)).toBeNull();
    expect(besideByPlace(line, 'a', 99)).toEqual({ anchor: 'd', after: true });
  });

  it('moves the same way however often the move is applied', () => {
    const night = view([entry('a', 'Ana'), entry('b', 'Bo'), entry('c', 'Cy')]);
    const step = besideByStep(['a', 'b', 'c'], 'c', -1)!;
    const moved = applyCommand(night, { name: 'move', entry: 'c', ...step });

    expect(order(moved)).toEqual(['Ana:waiting', 'Cy:waiting', 'Bo:waiting']);
    expect(applyCommand(moved, { name: 'move', entry: 'c', ...step })).toBe(moved);
  });
});

describe('the house music, last call and a walk-up song, asked for from the phone', () => {
  const house = { on: true, volume: 0.5, playing: 'Africa by Toto' };
  const walkUp = { entry: 'a', song: 'Eye of the Tiger by Survivor', ready: true, playing: false };
  const withStatus = (queue: ShowQueue, status: Partial<RemoteView['status'] & object>) =>
    view(queue, { status: { ...IDLE_STATUS, ...status } });

  it('switches the music and sets its volume, the same however often it is applied', () => {
    const night = withStatus([], { house });
    const off = applyCommand(night, { name: 'house', on: false });
    const quiet = applyCommand(off, { name: 'house-volume', volume: 0.2 });

    expect(off.status?.house).toEqual({ on: false, volume: 0.5, playing: '' });
    expect(applyCommand(off, { name: 'house', on: false })).toBe(off);
    expect(quiet.status?.house).toMatchObject({ on: false, volume: 0.2 });
    // A host screen that says nothing of its music has none to switch
    expect(applyCommand(view([]), { name: 'house', on: true })).toEqual(view([]));
  });

  it('calls last call for the moment the phone asked at, and takes it off again', () => {
    const night = view([]);
    const called = applyCommand(night, { name: 'last-call', seconds: 300, at: 1_000_300 });

    expect(called.signup.lastCall).toBe(1_000_300);
    expect(applyCommand(called, { name: 'last-call', seconds: 300, at: 1_000_300 })).toBe(called);
    expect(applyCommand(called, { name: 'last-call', seconds: 0, off: true }).signup.lastCall).toBe(
      null
    );
  });

  it('calls up only the singer who is up, while nobody is on and the song is there', () => {
    const queue = [entry('a', 'Ana'), entry('b', 'Bo')];
    const night = withStatus(queue, { walkUp });
    const called = applyCommand(night, { name: 'call-up', entry: 'a' });

    expect(called.status?.walkUp?.playing).toBe(true);
    expect(applyCommand(called, { name: 'call-up', entry: 'a' })).toBe(called);
    expect(applyCommand(called, { name: 'call-up-stop' }).status?.walkUp?.playing).toBe(false);
    // Somebody else, a song that is not here yet, or a song on stage: nobody is called
    expect(applyCommand(night, { name: 'call-up', entry: 'b' })).toBe(night);
    const fetching = withStatus(queue, { walkUp: { ...walkUp, ready: false } });
    expect(applyCommand(fetching, { name: 'call-up', entry: 'a' })).toBe(fetching);
    const singing = withStatus([entry('a', 'Ana', 'playing'), entry('b', 'Bo')], { walkUp });
    expect(applyCommand(singing, { name: 'call-up', entry: 'a' })).toBe(singing);
  });
});

describe('what the server hands over', () => {
  it('reads the commands this screen knows and leaves the rest out', () => {
    const read = asCommands([
      { id: 'c1', name: 'pause' },
      { id: 'c2', name: 'start', entry: 'a', resume: true },
      { id: 'c3', name: 'move', entry: 'a', anchor: 'b', after: true },
      { id: 'c4', name: 'add', entry: 'n1', singer: 'New', source: SONG },
      { id: 'c5', name: 'volume', volume: 7 },
      { id: 'c6', name: 'shout', text: 'Last call' },
      // A newer remote's command, one with no id, and ones that lack what they need
      { id: 'c7', name: 'dim-the-lights' },
      { name: 'pause' },
      { id: 'c8', name: 'end' },
      { id: 'c9', name: 'add', entry: 'n2', singer: 'New', source: { kind: 'nothing' } },
      { id: 'c10', name: 'turns' },
      { id: 'c11', name: 'wheel', wheel: 'vinyl' },
      'pause',
      { id: 'c12', name: 'wheel', wheel: 'library' },
      { id: 'c13', name: 'house', on: false },
      { id: 'c14', name: 'house' },
      { id: 'c15', name: 'house-volume', volume: 0.3 },
      { id: 'c16', name: 'last-call', seconds: 300, at: 99 },
      { id: 'c17', name: 'last-call', off: true },
      { id: 'c18', name: 'last-call' },
      { id: 'c19', name: 'call-up', entry: 'a' },
      { id: 'c20', name: 'call-up' },
      { id: 'c21', name: 'call-up-stop' },
    ]);

    expect(read.map((command) => command.id)).toEqual([
      'c1',
      'c2',
      'c3',
      'c4',
      'c5',
      'c6',
      'c12',
      'c13',
      'c15',
      'c16',
      'c17',
      'c19',
      'c21',
    ]);
    // A length of time, and nothing of the phone's own clock
    expect(read[9]).toEqual({ id: 'c16', name: 'last-call', seconds: 300 });
    expect(read[10]).toEqual({ id: 'c17', name: 'last-call', seconds: 0, off: true });
    expect(read[6]).toEqual({ id: 'c12', name: 'wheel', wheel: 'library' });
    expect(read[1]).toEqual({ id: 'c2', name: 'start', entry: 'a', resume: true });
    expect(read[3]).toMatchObject({ singer: 'New', source: SONG });
    expect(read[4]).toMatchObject({ volume: 1 });
    expect(asCommands(null)).toEqual([]);
  });

  it('reads a player’s state, and nothing from an answer that has none', () => {
    expect(asHostStatus(null)).toBeNull();
    expect(asHostStatus({})).toEqual(IDLE_STATUS);
    expect(
      asHostStatus({
        entry: 'a',
        playing: true,
        time: 12.5,
        duration: 200,
        volume: 0.5,
        stage: true,
        trouble: { kind: 'fetching', message: '', progress: 40 },
        resume: { entry: 'b', at: 9 },
        shout: { text: 'Last call', confetti: true },
      })
    ).toEqual({
      ...IDLE_STATUS,
      entry: 'a',
      playing: true,
      time: 12.5,
      duration: 200,
      volume: 0.5,
      stage: true,
      trouble: { kind: 'fetching', message: '', progress: 40 },
      resume: { entry: 'b', at: 9 },
      shout: { text: 'Last call', confetti: true },
    });
    expect(asHostStatus({ trouble: { kind: 'on-fire' }, time: -4 })).toEqual(IDLE_STATUS);
  });

  it('reads the house music and the walk-up song, and none from a screen that says none', () => {
    const told = asHostStatus({
      house: { on: true, volume: 0.4, playing: 'Africa by Toto' },
      walkup: { entry: 'b', song: 'Eye of the Tiger by Survivor', ready: true },
    });

    expect(told?.house).toEqual({ on: true, volume: 0.4, playing: 'Africa by Toto' });
    expect(told?.walkUp).toEqual({
      entry: 'b',
      song: 'Eye of the Tiger by Survivor',
      ready: true,
      playing: false,
    });
    // A host screen from before the remote had them says neither
    expect(asHostStatus({ entry: 'a' })).toMatchObject({ house: null, walkUp: null });
    expect(asHostStatus({ walkup: { entry: 'b' } })?.walkUp).toBeNull();
  });

  it('names every command differently', () => {
    const ids = new Set(Array.from({ length: 50 }, newCommandId));

    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{6,40}$/);
  });
});
