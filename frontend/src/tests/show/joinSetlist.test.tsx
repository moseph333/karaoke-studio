/**
 * On a guest's phone (`/?join=CODE`): their setlist, the songs they sang tonight as a
 * picture to share or download. The phone's own songs are found by themselves, a paper
 * slip's by the name the host called, and the picture stays on the phone after the host has
 * closed sign-up.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp } from '../../components/join/JoinApp';
import { JoinSetlist } from '../../components/join/JoinSetlist';
import {
  SETLIST_NAME_STORAGE_KEY,
  keepSetlist,
  setlistDay,
  setlistFileName,
} from '../../utils/setlist';
import { drawPoster } from '../../utils/setlistPoster';
import { JOIN_DEVICE_STORAGE_KEY } from '../../utils/showJoin';

// The picture itself is a real browser's to draw (browser-tests/tests/show-night.spec.ts);
// here the canvas gives no pixels, so the drawing is stood in for
vi.mock('../../utils/setlistPoster', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../utils/setlistPoster')>();
  return {
    ...real,
    drawPoster: vi.fn(async () => ({ width: 1080, height: 1350, marks: [], shown: 1, scale: 1 })),
    posterPng: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
  };
});

const CODE = 'K7Q2M9XD';
const DEVICE = 'phone-0001';
const TONIGHT = Math.floor(Date.now() / 1000) - 600;

const NIGHT = { title: 'Friday at Sluggos', started_at: TONIGHT - 3600, ended_at: TONIGHT };
const QUEEN = {
  title: 'ABBA - Dancing Queen (Karaoke Version)',
  artist: 'Sing King',
  kind: 'youtube',
  at: TONIGHT - 3600,
};
const NEON = { title: 'Neon Skyline', artist: 'The Midnight Static', kind: 'library', at: TONIGHT };
const WAGON = {
  title: 'Darius Rucker - Wagon Wheel (Karaoke Version)',
  artist: 'Sing King',
  kind: 'youtube',
  at: TONIGHT - 1800,
};

const NOTHING_SUNG = { night: null, singer: '', by_name: 0, songs: [] };
const NOT_SUNG_YET = { night: NIGHT, singer: '', by_name: 0, songs: [] };
const DANAS = { night: NIGHT, singer: 'Dana', by_name: 0, songs: [QUEEN, NEON] };
const ROBINS = { night: NIGHT, singer: 'Robin', by_name: 1, songs: [WAGON] };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Sent {
  url: string;
  code: string | null;
  credentials?: RequestCredentials;
}

/** The venue's server as a guest reaches it. `setlist` answers by the name asked with. */
function venue(setlist: (name: string) => unknown) {
  const state = { open: true, sung: 0, sent: [] as Sent[] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      state.sent.push({
        url,
        code: new Headers(init?.headers).get('X-Join-Code'),
        credentials: init?.credentials,
      });
      if (!state.open) return json({ detail: 'This sign-up code is not in use.' }, 403);
      if (url.startsWith('/api/show/line')) {
        return json({
          title: 'Friday at Sluggos',
          open: true,
          held: true,
          host_on: true,
          now: null,
          waiting: [],
          pending: [],
          limit: 3,
          sung: state.sung,
        });
      }
      if (url.startsWith('/api/show/setlist')) {
        const name = new URLSearchParams(url.split('?')[1]).get('name') ?? '';
        return json(setlist(name));
      }
      if (url.startsWith('/api/show/sung-here')) return json({ yours: [], most: [] });
      return json({});
    })
  );
  return state;
}

const asked = (state: ReturnType<typeof venue>) =>
  state.sent.filter((request) => request.url.startsWith('/api/show/setlist'));

async function open() {
  render(<JoinApp code={CODE} />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
}

const picture = () => within(screen.getByTestId('join-setlist')).getByRole('img');

beforeEach(() => {
  localStorage.setItem(JOIN_DEVICE_STORAGE_KEY, DEVICE);
  URL.createObjectURL = vi.fn(() => 'blob:setlist');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(drawPoster).mockClear();
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'canShare');
});

describe('a guest’s setlist', () => {
  it('is not offered before the night has had a song', async () => {
    const state = venue(() => NOTHING_SUNG);

    await open();

    await waitFor(() => expect(asked(state)).toHaveLength(1));
    expect(screen.queryByTestId('join-setlist')).not.toBeInTheDocument();
  });

  it('says what it will be to a phone that has not sung yet', async () => {
    venue(() => NOT_SUNG_YET);

    await open();

    const section = await screen.findByTestId('join-setlist');
    expect(within(section).getByRole('heading', { name: 'Your setlist' })).toBeInTheDocument();
    expect(screen.getByTestId('join-setlist-note')).toHaveTextContent(
      'After you sing, your songs of tonight are here as a picture to keep or share.'
    );
    expect(screen.queryByTestId('setlist-picture')).not.toBeInTheDocument();
  });

  it('draws the songs this phone sang tonight, found by the phone alone', async () => {
    const state = venue(() => DANAS);

    await open();

    await screen.findByTestId('setlist-picture');
    expect(screen.getByTestId('join-setlist-note')).toHaveTextContent(
      'The 2 songs you sang tonight, as a picture to keep or share.'
    );
    // The picture says in words what it shows: the songs as a setlist names them
    expect(picture()).toHaveAccessibleName(
      `Setlist of Dana, Friday at Sluggos, ${setlistDay(TONIGHT)}: ABBA - Dancing Queen; Neon Skyline by The Midnight Static`
    );
    await waitFor(() => expect(drawPoster).toHaveBeenCalled());
    expect(vi.mocked(drawPoster).mock.calls[0][1]).toEqual({
      singer: 'Dana',
      night: 'Friday at Sluggos',
      day: setlistDay(TONIGHT),
      songs: [
        { title: 'ABBA - Dancing Queen', artist: '' },
        { title: 'Neon Skyline', artist: 'The Midnight Static' },
      ],
      credit: 'Karaoke Studio',
    });
    // Asked like everything else a guest asks: the venue's code, this phone, no cookie
    expect(asked(state)[0]).toEqual({
      url: `/api/show/setlist?device=${DEVICE}`,
      code: CODE,
      credentials: 'omit',
    });
  });

  it('says “the song” of one song', async () => {
    venue(() => ({ ...DANAS, songs: [QUEEN] }));

    await open();

    expect(await screen.findByTestId('join-setlist-note')).toHaveTextContent(
      'The song you sang tonight, as a picture to keep or share.'
    );
  });

  it('downloads the picture as a file named for the singer and the day', async () => {
    venue(() => DANAS);
    const saved: Array<{ name: string; href: string }> = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      saved.push({ name: this.download, href: this.href });
    });
    const typing = userEvent.setup();
    await open();

    const download = await screen.findByRole('button', { name: 'Download my setlist' });
    await waitFor(() => expect(download).toBeEnabled());
    await typing.click(download);

    expect(saved).toEqual([{ name: setlistFileName('Dana', TONIGHT), href: 'blob:setlist' }]);
    const file = vi.mocked(URL.createObjectURL).mock.calls[0][0] as File;
    expect(file.type).toBe('image/png');
    click.mockRestore();
  });

  it('offers the download alone where the browser cannot share a file', async () => {
    venue(() => DANAS);
    await open();
    const download = await screen.findByRole('button', { name: 'Download my setlist' });
    await waitFor(() => expect(download).toBeEnabled());
    // A browser that cannot share a file offers the download alone
    expect(screen.queryByRole('button', { name: 'Share my setlist' })).not.toBeInTheDocument();
  });

  it('hands the picture to the phone’s share sheet', async () => {
    const share = vi.fn(async (_data: ShareData) => undefined);
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: (data: ShareData) => Boolean(data.files?.length),
    });
    venue(() => DANAS);
    const typing = userEvent.setup();
    await open();

    await typing.click(await screen.findByRole('button', { name: 'Share my setlist' }));

    expect(share).toHaveBeenCalledTimes(1);
    const shared = share.mock.calls[0][0];
    expect(shared.title).toBe('Setlist: Dana');
    expect(shared.files?.map((file) => [file.name, file.type])).toEqual([
      [setlistFileName('Dana', TONIGHT), 'image/png'],
    ]);
  });

  it('says nothing when the share sheet is closed, and says so when sharing fails', async () => {
    const share = vi
      .fn<(data: ShareData) => Promise<void>>()
      .mockRejectedValueOnce(new DOMException('closed', 'AbortError'))
      .mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    venue(() => DANAS);
    const typing = userEvent.setup();
    await open();
    const button = await screen.findByRole('button', { name: 'Share my setlist' });

    await typing.click(button);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await typing.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sharing did not work here. Download the picture instead.'
    );
  });
});

describe('a singer who signed up on a paper slip', () => {
  it('finds their songs by the name the host called, which the phone then remembers', async () => {
    const state = venue((name) => (name === 'Robin' ? ROBINS : NOT_SUNG_YET));
    const typing = userEvent.setup();
    await open();

    await typing.click(await screen.findByRole('button', { name: 'Signed up on paper?' }));
    const field = screen.getByRole('textbox', { name: 'The name the host called you' });
    await typing.type(field, '  Robin ');
    await typing.click(screen.getByRole('button', { name: 'Find my songs' }));

    await screen.findByTestId('setlist-picture');
    expect(picture()).toHaveAccessibleName(
      `Setlist of Robin, Friday at Sluggos, ${setlistDay(TONIGHT)}: Darius Rucker - Wagon Wheel`
    );
    expect(screen.getByTestId('join-setlist-name')).toHaveTextContent(
      'With the songs sung as “Robin”.'
    );
    expect(asked(state).slice(-1)[0]?.url).toBe(`/api/show/setlist?device=${DEVICE}&name=Robin`);
    expect(localStorage.getItem(SETLIST_NAME_STORAGE_KEY)).toBe('Robin');
    expect(screen.queryByTestId('join-setlist-find')).not.toBeInTheDocument();
  });

  it('is told when nobody was called that tonight, and nothing is remembered', async () => {
    venue((name) => (name === 'Robin' ? ROBINS : NOT_SUNG_YET));
    const typing = userEvent.setup();
    await open();
    await typing.click(await screen.findByRole('button', { name: 'Signed up on paper?' }));

    await typing.type(screen.getByRole('textbox', { name: 'The name the host called you' }), 'Rob');
    await typing.click(screen.getByRole('button', { name: 'Find my songs' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nobody has sung as “Rob” tonight yet. Type the name the way the host called it.'
    );
    expect(localStorage.getItem(SETLIST_NAME_STORAGE_KEY)).toBeNull();
    expect(screen.queryByTestId('setlist-picture')).not.toBeInTheDocument();
    // The form stays for another try
    expect(screen.getByRole('button', { name: 'Find my songs' })).toBeInTheDocument();
  });

  it('is asked for by the remembered name from then on, until it is not them', async () => {
    localStorage.setItem(SETLIST_NAME_STORAGE_KEY, 'Robin');
    const state = venue((name) => (name === 'Robin' ? ROBINS : NOT_SUNG_YET));
    const typing = userEvent.setup();
    await open();

    await screen.findByTestId('setlist-picture');
    expect(asked(state)[0].url).toBe(`/api/show/setlist?device=${DEVICE}&name=Robin`);

    await typing.click(screen.getByRole('button', { name: 'Not you?' }));

    await waitFor(() => expect(screen.queryByTestId('setlist-picture')).not.toBeInTheDocument());
    expect(localStorage.getItem(SETLIST_NAME_STORAGE_KEY)).toBeNull();
    expect(asked(state).slice(-1)[0]?.url).toBe(`/api/show/setlist?device=${DEVICE}`);
    expect(screen.getByRole('button', { name: 'Signed up on paper?' })).toBeInTheDocument();
  });

  it('can change its mind about typing a name', async () => {
    venue(() => NOT_SUNG_YET);
    const typing = userEvent.setup();
    await open();
    await typing.click(await screen.findByRole('button', { name: 'Signed up on paper?' }));

    await typing.click(screen.getByRole('button', { name: 'Never mind' }));

    expect(screen.queryByTestId('join-setlist-find')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Signed up on paper?' })).toBeInTheDocument();
  });
});

describe('keeping the setlist up to date', () => {
  it('reads it again a moment after the line says another song was sung', async () => {
    const state = venue(() => DANAS);
    const { rerender } = render(
      <JoinSetlist code={CODE} device={DEVICE} ended={false} stage="0||" />
    );
    await screen.findByTestId('setlist-picture');
    expect(asked(state)).toHaveLength(1);

    rerender(<JoinSetlist code={CODE} device={DEVICE} ended={false} stage="1||" />);

    await waitFor(() => expect(asked(state)).toHaveLength(2), { timeout: 4000 });
  });

  it('draws the picture once for the same songs read twice', async () => {
    venue(() => DANAS);
    const { rerender } = render(
      <JoinSetlist code={CODE} device={DEVICE} ended={false} stage="0||" />
    );
    await screen.findByTestId('setlist-picture');
    await waitFor(() => expect(drawPoster).toHaveBeenCalledTimes(1));

    rerender(<JoinSetlist code={CODE} device={DEVICE} ended={false} stage="1||" />);
    await waitFor(
      () => expect(screen.getByRole('button', { name: 'Download my setlist' })).toBeEnabled(),
      { timeout: 4000 }
    );
    await new Promise((resolve) => setTimeout(resolve, 1700));

    expect(drawPoster).toHaveBeenCalledTimes(1);
  });

  it('keeps what it shows when the venue cannot be reached', async () => {
    const state = venue(() => DANAS);
    const { rerender } = render(
      <JoinSetlist code={CODE} device={DEVICE} ended={false} stage="0||" />
    );
    await screen.findByTestId('setlist-picture');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    rerender(<JoinSetlist code={CODE} device={DEVICE} ended={false} stage="1||" />);
    await new Promise((resolve) => setTimeout(resolve, 1700));

    expect(screen.getByTestId('setlist-picture')).toBeInTheDocument();
    expect(asked(state)).toHaveLength(1);
  });

  it('takes the setlist away when the host starts a new night', async () => {
    let night: unknown = DANAS;
    venue(() => night);
    const { rerender } = render(
      <JoinSetlist code={CODE} device={DEVICE} ended={false} stage="1||" />
    );
    await screen.findByTestId('setlist-picture');

    night = NOTHING_SUNG;
    rerender(<JoinSetlist code={CODE} device={DEVICE} ended={false} stage="0||" />);

    await waitFor(() => expect(screen.queryByTestId('join-setlist')).not.toBeInTheDocument(), {
      timeout: 4000,
    });
  });
});

describe('after the host has closed sign-up', () => {
  const kept = {
    night: { title: 'Friday at Sluggos', startedAt: TONIGHT - 3600, endedAt: TONIGHT },
    singer: 'Dana',
    byName: 0,
    songs: [
      { title: QUEEN.title, artist: QUEEN.artist, kind: 'youtube' as const, at: QUEEN.at },
      { title: NEON.title, artist: NEON.artist, kind: 'library' as const, at: NEON.at },
    ],
  };

  it('the phone still shows the setlist it was given, though the code opens nothing', async () => {
    const state = venue(() => DANAS);
    state.open = false;
    keepSetlist(CODE, kept);

    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-ended')).toBeInTheDocument();
    await screen.findByTestId('setlist-picture');
    expect(screen.getByTestId('join-setlist-note')).toHaveTextContent(
      'The 2 songs you sang at Friday at Sluggos, as a picture to keep or share.'
    );
    const download = screen.getByRole('button', { name: 'Download my setlist' });
    await waitFor(() => expect(download).toBeEnabled());
    // There is nobody to ask for a paper slip's songs
    expect(screen.queryByRole('button', { name: 'Signed up on paper?' })).not.toBeInTheDocument();
  });

  it('a phone that was given a setlist keeps it for that', async () => {
    const state = venue(() => DANAS);
    await open();
    await screen.findByTestId('setlist-picture');

    // The page is opened again once sign-up is closed
    document.body.innerHTML = '';
    state.open = false;
    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-ended')).toBeInTheDocument();
    expect(await screen.findByTestId('setlist-picture')).toBeInTheDocument();
  });

  it('shows none to a phone that sang nothing', async () => {
    const state = venue(() => NOT_SUNG_YET);
    state.open = false;

    render(<JoinApp code={CODE} />);

    expect(await screen.findByTestId('join-ended')).toBeInTheDocument();
    expect(screen.queryByTestId('join-setlist')).not.toBeInTheDocument();
  });
});
