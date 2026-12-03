/**
 * The host puts a shout-out on the stage window's cards and rolls the night's credits there.
 * A shout-out stays up between songs, through a reload, until it is taken down or a new
 * night starts. The credits are tonight's songs as the server wrote them down, or the
 * queue's where the server has fewer; a song takes them down.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { ToastProvider } from '../../hooks/useToast';
import {
  SHOW_QUEUE_STORAGE_KEY,
  SHOW_SAVED_AT_STORAGE_KEY,
  type ShowEntry,
  type ShowEntryStatus,
  type ShowSource,
} from '../../utils/showQueue';
import { SHOW_SHOUT_STORAGE_KEY } from '../../utils/showShout';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { startSongsAtOnce } from '../helpers/showCountIn';

const video = (title: string): ShowSource => ({
  kind: 'youtube',
  videoId: 'a3vO3thiYV4',
  title,
  artist: 'Zoom Karaoke',
  duration: 223,
});

interface Server {
  nights: Array<Record<string, unknown>>;
  /** The songs of each night, by its id; a night left out cannot be read. */
  songs: Record<string, Array<Record<string, unknown>>>;
  calls: string[];
}
let server: Server;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const nowSec = () => Math.floor(Date.now() / 1000);

beforeEach(() => {
  installFakeYouTube();
  startSongsAtOnce();
  server = { nights: [], songs: {}, calls: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      server.calls.push(url);
      if (url.startsWith('/api/show/history?')) return json({ nights: server.nights, singers: [] });
      const night = url.match(/^\/api\/show\/history\/nights\/([^/?]+)/);
      if (night) {
        const songs = server.songs[night[1]];
        return songs ? json({ night: { songs } }) : json({ detail: 'Not found' }, 404);
      }
      if (url.startsWith('/api/show/videos/')) {
        return json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true });
      }
      return json({ detail: 'Not found' }, 404);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  removeFakeYouTube();
});

function queue(...entries: Array<[singer: string, title: string, status: ShowEntryStatus]>) {
  const saved: ShowEntry[] = entries.map(([singer, title, status], index) => ({
    id: `entry-${index}`,
    singer,
    source: video(title),
    status,
  }));
  localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(saved));
  localStorage.setItem(SHOW_SAVED_AT_STORAGE_KEY, String(Date.now()));
}

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return { host: within(view.container), close: view.unmount };
}

async function openBoth() {
  const stageView = render(<StageWindow />, {
    container: document.body.appendChild(document.createElement('div')),
  });
  const opened = openHost();
  await waitFor(() =>
    expect(opened.host.getByText('The stage window is open')).toBeInTheDocument()
  );
  return { ...opened, stage: within(stageView.container) };
}

type Host = ReturnType<typeof openHost>['host'];

function putUp(host: Host, text: string, confetti = false) {
  fireEvent.change(host.getByLabelText('What it says'), { target: { value: text } });
  if (confetti) fireEvent.click(host.getByRole('checkbox', { name: 'With confetti' }));
  fireEvent.click(host.getByRole('button', { name: 'Put it up' }));
}

describe('a shout-out', () => {
  it('goes on the stage window’s card and is taken down again', async () => {
    queue(['Alex', 'Dancing Queen', 'waiting']);
    const { host, stage } = await openBoth();
    expect(host.getByRole('button', { name: 'Put it up' })).toBeDisabled();

    putUp(host, '  Happy   birthday Sam! ');

    expect(stage.getByTestId('stage-shout')).toHaveTextContent('Happy birthday Sam!');
    expect(stage.queryByTestId('stage-confetti')).toBeNull();
    // The singer is still called under it
    expect(within(stage.getByTestId('stage-up-next')).getByRole('heading')).toHaveTextContent(
      'Alex'
    );
    expect(host.getByTestId('show-shout-up')).toHaveTextContent('Happy birthday Sam! Up now');

    fireEvent.click(host.getByRole('button', { name: 'Take the shout-out down' }));

    expect(stage.queryByTestId('stage-shout')).toBeNull();
    expect(host.getByLabelText('What it says')).toHaveValue('');
    expect(localStorage.getItem(SHOW_SHOUT_STORAGE_KEY)).toBeNull();
  });

  it('falls under confetti when the host ticks it', async () => {
    const { host, stage } = await openBoth();

    putUp(host, 'Happy birthday Sam!', true);

    expect(stage.getByTestId('stage-confetti')).toBeInTheDocument();
    expect(host.getByTestId('show-shout-up')).toHaveTextContent('Up now, with confetti');
  });

  it('makes way for a song and is back on the card after it', async () => {
    queue(['Alex', 'Dancing Queen', 'waiting']);
    const { host, stage } = await openBoth();
    putUp(host, 'Last call at midnight');

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await waitFor(() => expect(stage.queryByTestId('stage-shout')).toBeNull());

    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
    expect(stage.getByTestId('stage-shout')).toHaveTextContent('Last call at midnight');
    expect(stage.getByTestId('stage-show-idle')).toBeInTheDocument();
  });

  it('is still up after the host screen is reloaded', async () => {
    const first = await openBoth();
    putUp(first.host, 'Happy birthday Sam!', true);
    first.close();

    const { host } = openHost();

    expect(host.getByTestId('show-shout-up')).toHaveTextContent('Happy birthday Sam!');
    await waitFor(() =>
      expect(first.stage.getByTestId('stage-shout')).toHaveTextContent('Happy birthday Sam!')
    );
    expect(first.stage.getByTestId('stage-confetti')).toBeInTheDocument();
  });

  it('goes with the night when a new one starts', async () => {
    queue(['Alex', 'Dancing Queen', 'done']);
    const { host, stage } = await openBoth();
    putUp(host, 'Happy birthday Sam!');

    fireEvent.click(host.getByRole('button', { name: 'Start a new night' }));
    fireEvent.click(
      within(host.getByRole('alertdialog')).getByRole('button', { name: 'Clear the queue' })
    );

    expect(stage.queryByTestId('stage-shout')).toBeNull();
    expect(host.queryByTestId('show-shout-up')).toBeNull();
  });
});

describe('the credits', () => {
  const rollButton = (host: Host) => host.getByRole('button', { name: 'Roll the credits' });

  it('wait until somebody has sung', async () => {
    queue(['Alex', 'Dancing Queen', 'waiting']);
    const { host } = await openBoth();

    expect(rollButton(host)).toBeDisabled();
    expect(host.getByText('Nobody has sung yet tonight.')).toBeInTheDocument();
  });

  it('roll tonight’s songs as the server wrote them down, under the night’s name', async () => {
    // The queue's finished songs were cleared; the history has all three
    server.nights = [
      { id: 'aaa', title: 'Old name', started_at: nowSec() - 7200, ended_at: nowSec() - 60 },
    ];
    server.songs.aaa = [
      { singer: 'Alex', title: 'Dancing Queen', artist: 'Zoom Karaoke', kind: 'youtube', at: 1 },
      { singer: 'Bo', title: 'Neon Skyline', artist: 'Static', kind: 'library', at: 2 },
      { singer: 'Alex', title: 'Jolene', artist: 'Zoom Karaoke', kind: 'youtube', at: 3 },
    ];
    const { host, stage } = await openBoth();
    fireEvent.change(host.getByLabelText('Name of the night'), {
      target: { value: 'Thursday at the bar' },
    });
    await waitFor(() => expect(rollButton(host)).toBeEnabled());

    fireEvent.click(rollButton(host));

    const roll = await stage.findByTestId('stage-credits-roll');
    expect(within(roll).getByRole('heading', { name: 'Thursday at the bar' })).toBeInTheDocument();
    const cast = within(stage.getByTestId('stage-credits-cast')).getAllByRole('listitem');
    expect(cast.map((part) => part.textContent)).toEqual([
      'AlexDancing QueenJolene',
      'BoNeon Skyline · Static',
    ]);
    expect(roll).toHaveTextContent('3 songs · 2 singers');
    expect(host.getByTestId('show-credits-up')).toHaveTextContent(
      'The credits are on the stage window.'
    );
    expect(server.calls.some((url) => url.startsWith('/api/show/history/nights/aaa'))).toBe(true);
  });

  it('roll the queue’s songs where the server has no night to read', async () => {
    queue(
      ['Alex', 'Dancing Queen', 'done'],
      ['Bo', 'Halo', 'skipped'],
      ['Cy', 'Valerie', 'done'],
      ['Di', 'Jolene', 'waiting']
    );
    const { host, stage } = await openBoth();

    fireEvent.click(rollButton(host));

    await stage.findByTestId('stage-credits-roll');
    const cast = within(stage.getByTestId('stage-credits-cast')).getAllByRole('listitem');
    expect(cast.map((part) => part.textContent)).toEqual(['AlexDancing Queen', 'CyValerie']);
  });

  it('roll the queue’s songs when it holds more of tonight than the server does', async () => {
    server.nights = [{ id: 'aaa', title: 'T', started_at: nowSec() - 600, ended_at: nowSec() }];
    server.songs.aaa = [
      { singer: 'Alex', title: 'Dancing Queen', artist: '', kind: 'youtube', at: 1 },
    ];
    queue(['Alex', 'Dancing Queen', 'done'], ['Cy', 'Valerie', 'done']);
    const { host, stage } = await openBoth();

    fireEvent.click(rollButton(host));

    await stage.findByTestId('stage-credits-roll');
    expect(stage.getByTestId('stage-credits-roll')).toHaveTextContent('2 songs · 2 singers');
  });

  it('are taken down by the host, and rolled again from the top', async () => {
    queue(['Alex', 'Dancing Queen', 'done'], ['Di', 'Jolene', 'waiting']);
    const { host, stage } = await openBoth();
    fireEvent.click(rollButton(host));
    fireEvent.animationEnd(await stage.findByTestId('stage-credits-roll'));
    expect(stage.getByTestId('stage-credits-end')).toBeInTheDocument();

    fireEvent.click(host.getByRole('button', { name: 'Roll the credits again' }));
    expect(await stage.findByTestId('stage-credits-roll')).toBeInTheDocument();

    fireEvent.click(host.getByRole('button', { name: 'Take the credits down' }));
    expect(stage.queryByTestId('stage-credits')).toBeNull();
    // The cards are back: Di is called
    expect(within(stage.getByTestId('stage-up-next')).getByRole('heading')).toHaveTextContent('Di');
    expect(host.queryByTestId('show-credits-up')).toBeNull();
  });

  it('come down when a song starts, and wait while one is on', async () => {
    queue(['Alex', 'Dancing Queen', 'done'], ['Di', 'Jolene', 'waiting']);
    const { host, stage } = await openBoth();
    fireEvent.click(rollButton(host));
    await stage.findByTestId('stage-credits-roll');

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));

    await waitFor(() => expect(stage.queryByTestId('stage-credits')).toBeNull());
    expect(host.queryByTestId('show-credits-up')).toBeNull();
    expect(rollButton(host)).toBeDisabled();
    expect(host.getByText('They roll once the song on stage is over.')).toBeInTheDocument();

    // Over: the cards are back, not the credits
    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
    expect(stage.queryByTestId('stage-credits')).toBeNull();
    expect(rollButton(host)).toBeEnabled();
  });
});

describe('a host screen that cannot open a stage window', () => {
  it('offers neither, since both are drawn there', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const { host } = openHost();

    expect(host.queryByRole('heading', { name: 'Shout-out' })).toBeNull();
    expect(host.queryByRole('heading', { name: 'Credits' })).toBeNull();
    expect(host.queryByRole('switch', { name: 'Count singers in' })).toBeNull();
  });
});
