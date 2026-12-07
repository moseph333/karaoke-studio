/**
 * Karaoke roulette: a singer lets the wheel pick their song. The server draws it when the
 * host adds them, and nobody is told which (not the TV, not this screen) until the host
 * spins the wheel for the room when that singer is up.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { ToastProvider } from '../../hooks/useToast';
import type { ProjectState } from '../../types';
import {
  SHOW_QUEUE_STORAGE_KEY,
  billingOf,
  showQueueReducer,
  validShowQueue,
  waitingEntries,
  type ShowAction,
  type ShowQueue,
  type ShowSource,
} from '../../utils/showQueue';
import {
  DEFAULT_WHEEL,
  REEL_ROWS,
  ROULETTE_NAME,
  SHOW_WHEEL_STORAGE_KEY,
  SPIN_MS,
  SPIN_REDUCED_MS,
  WHEEL_OPTIONS,
  asRoulette,
  cleanWheel,
  isRouletteHidden,
  loadShowWheel,
  reelRows,
  rouletteTaken,
  type ShowRoulette,
} from '../../utils/showRoulette';
import wheelSpec from '@shared/show_roulette.json';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';

const ZOOM = 'a3vO3thiYV4';

const LIBRARY_SONG: ShowSource = {
  kind: 'library',
  projectId: 'demo',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
  thumbnail: null,
};
const KARAOKE_VIDEO: ShowSource = {
  kind: 'youtube',
  videoId: ZOOM,
  title: 'ABBA - Dancing Queen (Karaoke Version)',
  artist: 'Zoom Karaoke',
  duration: 223,
  thumbnail: null,
};
const OTHERS = [
  { title: 'Jolene', artist: 'Dolly Parton' },
  { title: 'Africa', artist: 'Toto' },
  { title: 'Respect', artist: 'Aretha Franklin' },
];

/** What the server answers a draw with. */
const NEON_DRAW = {
  key: 'library:demo',
  song: { title: 'Neon Skyline', artist: 'The Midnight Static' },
  source: LIBRARY_SONG,
  reel: OTHERS,
};
const QUEEN_DRAW = {
  key: 'standard:dancing queen|abba',
  song: { title: 'Dancing Queen', artist: 'ABBA' },
  source: KARAOKE_VIDEO,
  reel: OTHERS,
};

const untold = (draw: typeof NEON_DRAW | typeof QUEEN_DRAW): ShowRoulette => ({
  shown: false,
  key: draw.key,
  song: draw.song,
  reel: draw.reel,
});

const run = (actions: ShowAction[], start: ShowQueue = []): ShowQueue =>
  actions.reduce(showQueueReducer, start);

describe('a roulette song in the queue', () => {
  const queued = run([
    {
      type: 'add',
      id: 'a',
      singer: 'Alex',
      source: KARAOKE_VIDEO,
      roulette: untold(QUEEN_DRAW),
    },
    { type: 'add', id: 'b', singer: 'Bo', source: LIBRARY_SONG },
  ]);

  it('joins the line untold', () => {
    expect(queued[0].roulette?.shown).toBe(false);
    expect(isRouletteHidden(queued[0])).toBe(true);
    expect(isRouletteHidden(queued[1])).toBe(false);
    expect(queued[1]).not.toHaveProperty('roulette');
  });

  it('is named Karaoke roulette on the stage until the wheel is spun', () => {
    expect(billingOf(queued[0])).toEqual({ singer: 'Alex', title: ROULETTE_NAME });
  });

  it('is told by its own name once spun, not by the title of its video', () => {
    const spun = run([{ type: 'reveal', id: 'a' }], queued);

    expect(spun[0].roulette?.shown).toBe(true);
    expect(billingOf(spun[0])).toEqual({ singer: 'Alex', title: 'Dancing Queen', artist: 'ABBA' });
    // Nobody else's entry changed
    expect(spun[1]).toBe(queued[1]);
  });

  it('is told by being started, spun or not', () => {
    const started = run([{ type: 'start', id: 'a' }], queued);

    expect(started[0].status).toBe('playing');
    expect(started[0].roulette?.shown).toBe(true);
  });

  it('takes another song from the wheel while it waits', () => {
    const again = run(
      [
        { type: 'reveal', id: 'a' },
        { type: 'redraw', id: 'a', source: LIBRARY_SONG, roulette: untold(NEON_DRAW) },
      ],
      queued
    );

    expect(again[0].source).toEqual(LIBRARY_SONG);
    expect(again[0].roulette).toEqual(untold(NEON_DRAW));
    expect(waitingEntries(again).map((entry) => entry.singer)).toEqual(['Alex', 'Bo']);
  });

  it('gives a singer who picked their own song no song from the wheel', () => {
    const again = run(
      [{ type: 'redraw', id: 'b', source: KARAOKE_VIDEO, roulette: untold(QUEEN_DRAW) }],
      queued
    );

    expect(again).toEqual(queued);
  });

  it('is left alone by a redraw once it is on stage', () => {
    const on = run(
      [
        { type: 'start', id: 'a' },
        { type: 'redraw', id: 'a', source: LIBRARY_SONG, roulette: untold(NEON_DRAW) },
      ],
      queued
    );

    expect(on[0].source).toEqual(KARAOKE_VIDEO);
  });
});

describe('a roulette as it is stored and sent', () => {
  const entry = (roulette: unknown) => ({
    id: 'a',
    singer: 'Alex',
    status: 'waiting',
    source: KARAOKE_VIDEO,
    roulette,
  });

  it('is kept with the entry', () => {
    const [kept] = validShowQueue([entry(untold(QUEEN_DRAW))]);

    expect(kept.roulette).toEqual(untold(QUEEN_DRAW));
  });

  it.each([['yes'], [null], [{ shown: false }], [{ song: { title: '   ' } }], [42]])(
    'is left off when it is not one (%j), and the entry stays',
    (broken) => {
      const [kept] = validShowQueue([entry(broken)]);

      expect(kept.singer).toBe('Alex');
      expect(kept).not.toHaveProperty('roulette');
    }
  );

  it('is untold unless it says it was shown', () => {
    expect(asRoulette({ song: QUEEN_DRAW.song, shown: 'yes' })?.shown).toBe(false);
    expect(asRoulette({ song: QUEEN_DRAW.song, shown: true })?.shown).toBe(true);
  });

  it('keeps no more than the server stores', () => {
    const many = Array.from({ length: 40 }, (_, n) => ({ title: `Song ${n}`, artist: 'Act' }));
    const kept = asRoulette({ song: QUEEN_DRAW.song, key: 'k'.repeat(900), reel: [...many, 7] });

    expect(kept?.reel).toHaveLength(12);
    expect(kept?.key).toHaveLength(700);
  });
});

describe('the wheel’s rows', () => {
  it('pass the other songs over and over and stop on the song', () => {
    const rows = reelRows(untold(QUEEN_DRAW));

    expect(rows).toHaveLength(REEL_ROWS + 1);
    expect(rows[rows.length - 1]).toEqual(QUEEN_DRAW.song);
    expect(rows.slice(0, 4)).toEqual([...OTHERS, OTHERS[0]]);
    expect(rows.slice(0, -1)).not.toContainEqual(QUEEN_DRAW.song);
  });

  it('are the song alone for a wheel with no other songs', () => {
    expect(reelRows({ ...untold(QUEEN_DRAW), reel: [QUEEN_DRAW.song] })).toEqual([QUEEN_DRAW.song]);
  });
});

describe('what a draw leaves out', () => {
  it('is every song the queue holds, sung or not', () => {
    const queue = run([
      { type: 'add', id: 'a', singer: 'Alex', source: KARAOKE_VIDEO, roulette: untold(QUEEN_DRAW) },
      { type: 'add', id: 'b', singer: 'Bo', source: LIBRARY_SONG },
      { type: 'start', id: 'a' },
      { type: 'finish', id: 'a' },
    ]);

    expect(rouletteTaken(queue).sort()).toEqual(
      ['library:demo', 'standard:dancing queen|abba', `video:${ZOOM}`].sort()
    );
  });
});

// --- On the host screen and the stage window -----------------------------------------------

const song = {
  id: 'demo',
  status: 'ready',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
  master_audio_url: '/static/output/demo_mix.wav',
  lines: [{ id: 1, text: 'city lights are humming', start_time: 2, end_time: 6, words: [] }],
} as unknown as ProjectState;

interface Server {
  /** What each draw answers, in order; the last one again after that. */
  draws: { status: number; body: unknown }[];
  calls: { method: string; url: string; body: string }[];
}
let server: Server;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  installFakeYouTube();
  server = { draws: [{ status: 200, body: NEON_DRAW }], calls: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      server.calls.push({ method, url, body: typeof init?.body === 'string' ? init.body : '' });
      if (url === '/api/show/roulette') {
        const asked = server.calls.filter((call) => call.url === url).length;
        const draw = server.draws[Math.min(asked, server.draws.length) - 1];
        return json(draw.body, draw.status);
      }
      if (/^\/api\/show\/videos\/[^/]+$/.test(url)) {
        return json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true });
      }
      if (url === '/api/project/demo') return json(song);
      return json({ detail: 'Not found' }, 404);
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  removeFakeYouTube();
});

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return within(view.container);
}

function openBoth() {
  const stageView = render(<StageWindow />, {
    container: document.body.appendChild(document.createElement('div')),
  });
  return { host: openHost(), stage: within(stageView.container), stageRoot: stageView.container };
}

type Screen = ReturnType<typeof openHost>;

const draws = () =>
  server.calls
    .filter((call) => call.url === '/api/show/roulette')
    .map((call) => JSON.parse(call.body) as { room: string; exclude: string[]; wheel: string });
const savedQueue = (): ShowQueue =>
  JSON.parse(localStorage.getItem(SHOW_QUEUE_STORAGE_KEY) ?? '[]') as ShowQueue;
const rows = (host: Screen) =>
  host.queryAllByTestId('show-queue-row').map((row) => row.textContent ?? '');

async function letWheelPick(host: Screen, singer: string) {
  const before = rows(host).length;
  fireEvent.change(host.getByLabelText('Singer'), { target: { value: singer } });
  fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));
  fireEvent.click(host.getByRole('button', { name: 'Let the wheel pick' }));
  await waitFor(() => expect(rows(host)).toHaveLength(before + 1));
}

/** Spins the wheel and lets it turn until it stops. */
function spin(host: Screen, button = 'Spin the wheel', ms = SPIN_MS) {
  vi.useFakeTimers();
  fireEvent.click(host.getByRole('button', { name: button }));
  return {
    land: () => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
      vi.useRealTimers();
    },
  };
}

describe('letting the wheel pick', () => {
  it('is a third way to pick a song, with nothing to search', () => {
    const host = openHost();

    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));

    expect(host.getByRole('tabpanel', { name: 'Roulette' })).toHaveTextContent(
      'Nobody is told which, not even here'
    );
    expect(host.queryByRole('search')).toBeNull();
    expect(host.getByRole('button', { name: 'Let the wheel pick' })).toBeInTheDocument();
  });

  it('asks for the singer’s name before it draws', () => {
    const host = openHost();

    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));
    fireEvent.click(host.getByRole('button', { name: 'Let the wheel pick' }));

    expect(host.getByText('Type the singer’s name first.')).toBeInTheDocument();
    expect(host.getByLabelText('Singer')).toHaveFocus();
    expect(draws()).toHaveLength(0);
  });

  it('queues the singer with the song the server drew, and tells nobody which', async () => {
    const host = openHost();

    await letWheelPick(host, 'Alex');

    expect(draws()).toEqual([{ room: 'main', exclude: [], wheel: 'videos' }]);
    expect(rows(host)[0]).toContain('Alex');
    expect(rows(host)[0]).toContain(ROULETTE_NAME);
    expect(document.body).not.toHaveTextContent('Neon Skyline');
    expect(await host.findByText('Alex is in the queue')).toBeInTheDocument();
    // The entry holds the song all the same: it was drawn now, not when the wheel is spun
    const [entry] = savedQueue();
    expect(entry.source).toEqual(LIBRARY_SONG);
    expect(entry.roulette).toEqual(untold(NEON_DRAW));
    // Ready for the next singer, still on the roulette
    expect(host.getByLabelText('Singer')).toHaveValue('');
    expect(host.getByRole('tab', { name: 'Roulette' })).toHaveAttribute('aria-selected', 'true');
  });

  it('leaves out what the queue already holds', async () => {
    server.draws = [
      { status: 200, body: NEON_DRAW },
      { status: 200, body: QUEEN_DRAW },
    ];
    const host = openHost();

    await letWheelPick(host, 'Alex');
    await letWheelPick(host, 'Bo');

    expect(draws()[1].exclude).toEqual(['library:demo']);
    expect(rows(host).every((row) => row.includes(ROULETTE_NAME))).toBe(true);
  });

  it('says why when the wheel has nothing to draw, and queues nobody', async () => {
    server.draws = [{ status: 409, body: { detail: 'The wheel has no song left.' } }];
    const host = openHost();

    fireEvent.change(host.getByLabelText('Singer'), { target: { value: 'Alex' } });
    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));
    fireEvent.click(host.getByRole('button', { name: 'Let the wheel pick' }));

    expect(await host.findByRole('alert')).toHaveTextContent('The wheel has no song left.');
    expect(rows(host)).toHaveLength(0);
    // The name stays, to try again
    expect(host.getByLabelText('Singer')).toHaveValue('Alex');
  });

  it('does not take an answer that is not a song', async () => {
    server.draws = [{ status: 200, body: { key: 'x', song: { title: 'Halo' }, source: {} } }];
    const host = openHost();

    fireEvent.change(host.getByLabelText('Singer'), { target: { value: 'Alex' } });
    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));
    fireEvent.click(host.getByRole('button', { name: 'Let the wheel pick' }));

    expect(await host.findByRole('alert')).toHaveTextContent('The wheel did not answer');
    expect(rows(host)).toHaveLength(0);
  });
});

describe('what the wheel holds', () => {
  const holds = (host: Screen) => host.getByRole('radiogroup', { name: 'The wheel holds' });
  const held = (host: Screen) =>
    within(holds(host))
      .getAllByRole('radio')
      .find((radio) => radio.getAttribute('aria-checked') === 'true')?.textContent;

  it('is the three the server knows, and karaoke videos alone to begin with', () => {
    expect(WHEEL_OPTIONS.map((option) => option.value)).toEqual(wheelSpec.wheels);
    expect(DEFAULT_WHEEL).toBe(wheelSpec.default);
    expect(DEFAULT_WHEEL).toBe('videos');
    expect(cleanWheel('vinyl')).toBe('videos');
    expect(cleanWheel('library')).toBe('library');
    expect(loadShowWheel()).toBe('videos');
  });

  it('is karaoke videos alone until the host says otherwise', async () => {
    server.draws = [{ status: 200, body: QUEEN_DRAW }];
    const host = openHost();

    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));

    expect(held(host)).toBe('Karaoke videos');
    expect(
      within(holds(host))
        .getAllByRole('radio')
        .map((radio) => radio.textContent)
    ).toEqual(['Karaoke videos', 'Library', 'Both']);
    expect(host.getByRole('tabpanel', { name: 'Roulette' })).toHaveTextContent(
      'The wheel picks the song: one everybody knows, sung to a karaoke video from YouTube.'
    );
    await letWheelPick(host, 'Alex');
    expect(draws()[0].wheel).toBe('videos');
  });

  it('draws from the library alone when the host says so', async () => {
    const host = openHost();
    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));

    fireEvent.click(within(holds(host)).getByRole('radio', { name: 'Library' }));

    expect(held(host)).toBe('Library');
    expect(host.getByRole('tabpanel', { name: 'Roulette' })).toHaveTextContent(
      'The wheel picks the song: one from the library. Nobody is told which'
    );
    await letWheelPick(host, 'Alex');
    expect(draws()).toEqual([{ room: 'main', exclude: [], wheel: 'library' }]);
    // It holds for the next singer too, and for the next time the screen is opened
    expect(held(host)).toBe('Library');
    expect(localStorage.getItem(SHOW_WHEEL_STORAGE_KEY)).toBe('library');
  });

  it('draws from both lists when the host says so', async () => {
    const host = openHost();
    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));

    fireEvent.click(within(holds(host)).getByRole('radio', { name: 'Both' }));

    expect(host.getByRole('tabpanel', { name: 'Roulette' })).toHaveTextContent(
      'The wheel picks the song: one everybody knows, or one from the library.'
    );
    await letWheelPick(host, 'Alex');
    expect(draws()[0].wheel).toBe('both');
  });

  it('opens with what this browser last had', () => {
    localStorage.setItem(SHOW_WHEEL_STORAGE_KEY, 'both');
    const host = openHost();

    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));

    expect(held(host)).toBe('Both');
  });

  it('takes away what the last draw said once another wheel is picked', async () => {
    server.draws = [{ status: 409, body: { detail: 'The wheel has no song left.' } }];
    const host = openHost();
    fireEvent.change(host.getByLabelText('Singer'), { target: { value: 'Alex' } });
    fireEvent.click(host.getByRole('tab', { name: 'Roulette' }));
    fireEvent.click(within(holds(host)).getByRole('radio', { name: 'Library' }));
    fireEvent.click(host.getByRole('button', { name: 'Let the wheel pick' }));
    expect(await host.findByRole('alert')).toHaveTextContent('The wheel has no song left.');

    fireEvent.click(within(holds(host)).getByRole('radio', { name: 'Both' }));

    expect(host.queryByRole('alert')).toBeNull();
  });

  it('draws again from what the wheel holds now', async () => {
    server.draws = [
      { status: 200, body: NEON_DRAW },
      { status: 200, body: QUEEN_DRAW },
    ];
    const { host } = openBoth();
    await letWheelPick(host, 'Alex');
    fireEvent.click(within(holds(host)).getByRole('radio', { name: 'Library' }));
    spin(host).land();

    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(host.getByRole('button', { name: 'Spin again' }));
    await waitFor(() => expect(draws()).toHaveLength(2));
    await waitFor(() => expect(host.getByRole('button', { name: 'Spinning' })).toBeDisabled());
    act(() => {
      vi.advanceTimersByTime(SPIN_MS);
    });
    vi.useRealTimers();

    expect(draws().map((draw) => draw.wheel)).toEqual(['videos', 'library']);
  });
});

describe('spinning the wheel', () => {
  it('calls the singer without their song, on this screen and on the stage', async () => {
    const { host, stage } = openBoth();

    await letWheelPick(host, 'Alex');

    const call = within(host.getByTestId('show-roulette-call'));
    expect(call.getByRole('heading', { name: 'Up next' })).toBeInTheDocument();
    expect(call.getByText(ROULETTE_NAME)).toBeInTheDocument();
    expect(call.getByRole('status')).toHaveTextContent('Nobody has been told the song');
    expect(call.queryByRole('button', { name: 'Start the song' })).toBeNull();
    const card = await stage.findByTestId('stage-up-next');
    expect(card).toHaveTextContent('Alex');
    expect(card).toHaveTextContent(ROULETTE_NAME);
    expect(card).not.toHaveTextContent('Neon Skyline');
  });

  it('runs the wheel on the stage and tells the song when it stops', async () => {
    const { host, stage, stageRoot } = openBoth();
    await letWheelPick(host, 'Alex');

    const wheel = spin(host);

    // Turning: the stage shows the wheel, and the song is still nobody's to know
    const card = stage.getByTestId('stage-roulette');
    expect(card).toHaveTextContent('Karaoke night · Karaoke roulette');
    expect(within(card).getByRole('heading', { name: 'Alex' })).toBeInTheDocument();
    expect(within(card).getByRole('status')).toHaveTextContent('The wheel is spinning');
    expect(stageRoot.querySelector('[data-stopped-on]')).toBeNull();
    expect(within(card).getByTestId('roulette-reel')).toHaveAttribute('aria-hidden', 'true');
    expect(host.getByRole('button', { name: 'Spinning' })).toBeDisabled();
    expect(rows(host)[0]).toContain(ROULETTE_NAME);
    expect(savedQueue()[0].roulette?.shown).toBe(false);

    wheel.land();

    expect(stageRoot.querySelector('[data-stopped-on]')).toHaveTextContent(
      'Neon Skyline · The Midnight Static'
    );
    expect(within(stage.getByTestId('stage-roulette')).getByRole('status')).toHaveTextContent(
      'Alex sings Neon Skyline · The Midnight Static'
    );
    const call = within(host.getByTestId('show-roulette-call'));
    expect(call.getByRole('status')).toHaveTextContent(
      'The wheel stopped on Neon Skyline · The Midnight Static'
    );
    expect(call.getByRole('button', { name: 'Start the song' })).toBeEnabled();
    expect(call.getByRole('button', { name: 'Spin again' })).toBeEnabled();
    expect(rows(host)[0]).toContain('Neon Skyline');
    expect(savedQueue()[0].roulette?.shown).toBe(true);
  });

  it('turns the same wheel small on the host screen', async () => {
    const host = openHost();
    await letWheelPick(host, 'Alex');

    const wheel = spin(host);
    const reel = host.getByTestId('roulette-reel');
    expect(reel).not.toHaveAttribute('data-landed');
    // The other songs, over and over, the song last and one more under it
    expect(reel.querySelectorAll('li')).toHaveLength(REEL_ROWS + 2);
    wheel.land();

    expect(host.getByTestId('roulette-reel')).toHaveAttribute('data-landed', 'true');
  });

  it('starts the song the wheel stopped on', async () => {
    const { host, stage } = openBoth();
    await letWheelPick(host, 'Alex');
    spin(host).land();

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));

    expect(await host.findByRole('heading', { name: 'Now singing' })).toBeInTheDocument();
    expect(host.queryByTestId('show-roulette-call')).toBeNull();
    expect(stage.queryByTestId('stage-roulette')).toBeNull();
    expect(server.calls.some((call) => call.url === '/api/project/demo')).toBe(true);
  });

  it('spins again for another song when the room will not have this one', async () => {
    server.draws = [
      { status: 200, body: NEON_DRAW },
      { status: 200, body: QUEEN_DRAW },
    ];
    const { host, stageRoot } = openBoth();
    await letWheelPick(host, 'Alex');
    spin(host).land();

    // The draw is awaited on a clock that runs, and the wheel then turned by hand
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(host.getByRole('button', { name: 'Spin again' }));
    await waitFor(() => expect(host.getByRole('button', { name: 'Spinning' })).toBeDisabled());
    expect(draws()[1].exclude).toEqual(['library:demo']);
    // The new song is the wheel's secret again while it turns
    expect(stageRoot.querySelector('[data-stopped-on]')).toBeNull();
    expect(savedQueue()[0].roulette?.shown).toBe(false);

    act(() => {
      vi.advanceTimersByTime(SPIN_MS);
    });
    vi.useRealTimers();

    expect(stageRoot.querySelector('[data-stopped-on]')).toHaveTextContent('Dancing Queen · ABBA');
    expect(savedQueue()[0].source).toEqual(KARAOKE_VIDEO);
    expect(rows(host)[0]).toContain('ABBA - Dancing Queen (Karaoke Version)');
  });

  it('keeps the song it stopped on when another cannot be drawn', async () => {
    server.draws = [
      { status: 200, body: NEON_DRAW },
      { status: 502, body: { detail: 'The wheel found no song this time.' } },
    ];
    const host = openHost();
    await letWheelPick(host, 'Alex');
    spin(host).land();

    fireEvent.click(host.getByRole('button', { name: 'Spin again' }));

    const call = within(host.getByTestId('show-roulette-call'));
    expect(await call.findByRole('alert')).toHaveTextContent('The wheel found no song this time.');
    expect(savedQueue()[0].source).toEqual(LIBRARY_SONG);
    expect(call.getByRole('button', { name: 'Start the song' })).toBeEnabled();
  });

  it('tells the song at once where motion is reduced', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
        }) as unknown as MediaQueryList
    );
    const host = openHost();
    await letWheelPick(host, 'Alex');

    spin(host, 'Spin the wheel', SPIN_REDUCED_MS).land();

    expect(host.getByRole('button', { name: 'Start the song' })).toBeInTheDocument();
  });

  it('tells nothing when the singer is taken off while the wheel turns', async () => {
    const { host, stage } = openBoth();
    await letWheelPick(host, 'Alex');

    const wheel = spin(host);
    fireEvent.click(host.getByRole('button', { name: 'Take Alex off the queue' }));
    wheel.land();

    expect(stage.queryByTestId('stage-roulette')).toBeNull();
    expect(host.queryByTestId('show-roulette-call')).toBeNull();
    expect(savedQueue()[0].roulette?.shown).toBe(false);
    expect(document.body).not.toHaveTextContent('Neon Skyline');
  });

  it('is only for the singer who is up: the one behind keeps their secret', async () => {
    server.draws = [
      { status: 200, body: NEON_DRAW },
      { status: 200, body: QUEEN_DRAW },
    ];
    const { host, stage } = openBoth();
    await letWheelPick(host, 'Alex');
    await letWheelPick(host, 'Bo');

    spin(host).land();
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await host.findByRole('heading', { name: 'Now singing' });
    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));

    const card = await stage.findByTestId('stage-up-next');
    expect(card).toHaveTextContent('Bo');
    expect(card).toHaveTextContent(ROULETTE_NAME);
    expect(card).not.toHaveTextContent('Dancing Queen');
    expect(host.getByRole('button', { name: 'Spin the wheel' })).toBeInTheDocument();
  });

  it('tells the song of a singer started from their row without a spin', async () => {
    const host = openHost();
    await letWheelPick(host, 'Alex');

    fireEvent.click(host.getByRole('button', { name: 'Start Alex' }));

    expect(await host.findByRole('heading', { name: 'Now singing' })).toBeInTheDocument();
    expect(host.getByText('Neon Skyline · The Midnight Static')).toBeInTheDocument();
    expect(savedQueue()[0].roulette?.shown).toBe(true);
  });
});
