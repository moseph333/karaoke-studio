/**
 * Taking back what the host did by hand: a singer taken off the queue, a song skipped, a
 * song ended. Each says what happened in a toast with Undo; an undone song is called again
 * and can be resumed where it was. The last of them also stays under Now singing after its
 * toast has left, with a button and Ctrl+Z, until the next song starts. While a song is on,
 * the queue's rows start nobody.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { ToastProvider } from '../../hooks/useToast';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue } from '../../utils/showQueue';
import { YT_STATE } from '../../utils/youtube';
import { FakeYouTubePlayer, installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { startSongsAtOnce } from '../helpers/showCountIn';

const entry = (id: string, singer: string, title: string): ShowQueue[number] => ({
  id,
  singer,
  status: 'waiting',
  source: {
    kind: 'youtube',
    videoId: 'a3vO3thiYV4',
    title,
    artist: 'Zoom Karaoke',
    duration: 200,
  },
});

const queue: ShowQueue = [
  entry('e1', 'Alex', 'Dancing Queen'),
  entry('e2', 'Bo', 'Waterloo'),
  entry('e3', 'Cy', 'Fernando'),
];

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  startSongsAtOnce();
  installFakeYouTube();
  localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(queue));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith('/api/show/videos/')
        ? json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true })
        : json({})
    )
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  removeFakeYouTube();
});

function openShow() {
  render(<StageWindow />, { container: document.body.appendChild(document.createElement('div')) });
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return within(view.container);
}

type Host = ReturnType<typeof openShow>;

const waiting = (host: Host) =>
  host.queryAllByTestId('show-queue-row').map((row) => row.textContent ?? '');
const sung = (host: Host) => host.queryByTestId('show-sung')?.textContent ?? '';
/** Toasts are drawn outside the screen's own element. */
const undo = () => screen.getAllByRole('button', { name: 'Undo' });

async function startFirst(host: Host, at: number) {
  fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
  await act(async () => {});
  const player = FakeYouTubePlayer.current!;
  act(() => player.setState(YT_STATE.playing, at));
  return player;
}

describe('a singer taken off the queue', () => {
  it('is listed with those who have been on, not lost', () => {
    const host = openShow();

    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));

    expect(waiting(host).join()).not.toContain('Bo');
    expect(sung(host)).toContain('Bo');
    expect(
      host.getByRole('button', { name: 'Again: put Bo back in the queue' })
    ).toBeInTheDocument();
  });

  it('says so, with a way to undo it', () => {
    const host = openShow();

    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));

    expect(screen.getByText('Bo is off the queue')).toBeInTheDocument();
    expect(undo()).toHaveLength(1);
  });

  it('goes back where they stood when it is undone', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));

    fireEvent.click(undo()[0]);

    expect(waiting(host).map((row) => row.match(/Alex|Bo|Cy/)?.[0])).toEqual(['Alex', 'Bo', 'Cy']);
    expect(sung(host)).not.toContain('Bo');
  });

  it('is undone on its own when two were taken off', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Alex off the queue' }));
    fireEvent.click(host.getByRole('button', { name: 'Take Cy off the queue' }));
    expect(undo()).toHaveLength(2);

    // The older toast's Undo: Cy stays off
    fireEvent.click(undo()[0]);

    expect(waiting(host).map((row) => row.match(/Alex|Bo|Cy/)?.[0])).toEqual(['Alex', 'Bo']);
    expect(sung(host)).toContain('Cy');
  });
});

describe('a song ended by hand', () => {
  it('says so, with a way to undo it', async () => {
    const host = openShow();
    await startFirst(host, 83);

    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));

    expect(screen.getByText('Alex’s song is over')).toBeInTheDocument();
    expect(sung(host)).toContain('Alex');
    expect(undo()).toHaveLength(1);
  });

  it('calls the singer again when undone, and offers to resume where the song was', async () => {
    const host = openShow();
    await startFirst(host, 83);
    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));

    fireEvent.click(undo()[0]);

    expect(host.getByRole('heading', { name: 'Up next' })).toBeInTheDocument();
    expect(sung(host)).not.toContain('Alex');
    expect(host.getByRole('button', { name: 'Resume at 1:23' })).toBeInTheDocument();
  });

  it('resumes on the stage from there', async () => {
    const host = openShow();
    await startFirst(host, 83);
    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
    fireEvent.click(undo()[0]);

    fireEvent.click(host.getByRole('button', { name: 'Resume at 1:23' }));
    await act(async () => {});

    expect(FakeYouTubePlayer.current!.options.playerVars?.start).toBe(83);
    expect(host.getByRole('heading', { name: 'Now singing' })).toBeInTheDocument();
  });

  it('offers no undo when the song ran to its end by itself', async () => {
    const host = openShow();
    const player = await startFirst(host, 83);

    act(() => player.setState(YT_STATE.ended, 200));

    expect(sung(host)).toContain('Alex');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('a song skipped', () => {
  it('says so, and is called again when undone', async () => {
    const host = openShow();
    await startFirst(host, 40);

    fireEvent.click(host.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText('Alex skipped')).toBeInTheDocument();

    fireEvent.click(undo()[0]);

    expect(host.getByRole('heading', { name: 'Up next' })).toBeInTheDocument();
    expect(host.getByRole('button', { name: 'Resume at 0:40' })).toBeInTheDocument();
  });

  it('is undone as the next to sing even after the next singer has started', async () => {
    const host = openShow();
    await startFirst(host, 40);
    fireEvent.click(host.getByRole('button', { name: 'Skip' }));
    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});

    fireEvent.click(undo()[0]);

    // Bo keeps the stage; Alex waits at the head of the line, from the top
    expect(host.getByRole('heading', { name: 'Now singing' })).toBeInTheDocument();
    expect(waiting(host)[0]).toContain('Alex');
  });
});

describe('the queue while a song is on', () => {
  it('starts nobody from its rows: the song is ended or skipped first', async () => {
    const host = openShow();
    expect(host.getByRole('button', { name: 'Start Bo' })).toBeInTheDocument();

    await startFirst(host, 10);

    expect(host.queryByRole('button', { name: /^Start (Bo|Cy)/ })).toBeNull();
    // The rows still move and come off
    expect(host.getByRole('button', { name: 'Move Cy up' })).toBeEnabled();
    expect(host.getByRole('button', { name: 'Take Bo off the queue' })).toBeInTheDocument();
  });

  it('offers Start on its rows again once nobody is on', async () => {
    const host = openShow();
    await startFirst(host, 10);

    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));

    expect(host.getByRole('button', { name: 'Start Cy' })).toBeInTheDocument();
  });
});

describe('the last thing done to a singer, under Now singing', () => {
  const line = (host: Host) => host.getByTestId('show-undo');
  const order = (host: Host) => waiting(host).map((row) => row.match(/Alex|Bo|Cy/)?.[0]);
  const undoKeys = (target: Element | Window = window, init: KeyboardEventInit = {}) =>
    fireEvent.keyDown(target, { key: 'z', ctrlKey: true, ...init });

  it('stays after its toast has left, and puts the singer back', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();

    expect(line(host)).toHaveTextContent('Bo is off the queue.');
    fireEvent.click(host.getByRole('button', { name: 'Put Bo back' }));

    expect(order(host)).toEqual(['Alex', 'Bo', 'Cy']);
    expect(host.queryByRole('button', { name: 'Put Bo back' })).toBeNull();
  });

  it('says what it took back, where the focus of its button goes', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));

    const button = host.getByRole('button', { name: 'Put Bo back' });
    button.focus();
    fireEvent.click(button);

    const said = within(line(host)).getByRole('status');
    expect(said).toHaveTextContent('Bo is back in the queue.');
    expect(said).toHaveFocus();
  });

  it('takes the toast that offered the same down with it', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));

    fireEvent.click(host.getByRole('button', { name: 'Put Bo back' }));

    expect(screen.queryByText('Bo is off the queue')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('goes when the toast’s own Undo is used', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));

    fireEvent.click(undo()[0]);

    expect(host.queryByRole('button', { name: 'Put Bo back' })).toBeNull();
    expect(order(host)).toEqual(['Alex', 'Bo', 'Cy']);
  });

  it('calls a singer whose song was ended next again, to resume where it was', async () => {
    const host = openShow();
    await startFirst(host, 83);
    fireEvent.click(host.getByRole('button', { name: 'Song is over' }));
    expect(line(host)).toHaveTextContent('Alex’s song is over.');

    fireEvent.click(host.getByRole('button', { name: 'Put Alex back' }));

    expect(host.getByRole('button', { name: 'Resume at 1:23' })).toBeInTheDocument();
    expect(line(host)).toHaveTextContent('Alex is back, and is called next.');
  });

  it('is taken back with Ctrl+Z, and with ⌘Z', async () => {
    const host = openShow();
    await startFirst(host, 40);
    fireEvent.click(host.getByRole('button', { name: 'Skip' }));

    undoKeys();

    expect(host.getByRole('button', { name: 'Resume at 0:40' })).toBeInTheDocument();

    fireEvent.click(host.getByRole('button', { name: 'Take Cy off the queue' }));
    fireEvent.keyDown(window, { key: 'z', metaKey: true });

    expect(order(host)).toEqual(['Alex', 'Bo', 'Cy']);
  });

  it('leaves the keys to a field that is being typed in, and to a dialog', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));

    undoKeys(host.getByLabelText('Singer'));
    expect(order(host)).toEqual(['Alex', 'Cy']);

    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    undoKeys();
    dialog.remove();
    expect(order(host)).toEqual(['Alex', 'Cy']);

    // Redo's keys are not undo's
    undoKeys(window, { shiftKey: true });
    expect(order(host)).toEqual(['Alex', 'Cy']);
  });

  it('is the last one only: an earlier one keeps its toast and the Sung tonight list', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Alex off the queue' }));
    fireEvent.click(host.getByRole('button', { name: 'Take Cy off the queue' }));

    expect(host.queryByRole('button', { name: 'Put Alex back' })).toBeNull();
    undoKeys();

    expect(order(host)).toEqual(['Bo', 'Cy']);
    // Nothing more to take back with the keys
    undoKeys();
    expect(order(host)).toEqual(['Bo', 'Cy']);
    expect(
      host.getByRole('button', { name: 'Again: put Alex back in the queue' })
    ).toBeInTheDocument();
  });

  it('goes when the next song starts', async () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Cy off the queue' }));

    await startFirst(host, 10);

    expect(host.queryByRole('button', { name: 'Put Cy back' })).toBeNull();
    undoKeys();
    expect(sung(host)).toContain('Cy');
  });

  it('goes when the singer went again from the Sung tonight list', () => {
    const host = openShow();
    fireEvent.click(host.getByRole('button', { name: 'Take Bo off the queue' }));

    fireEvent.click(host.getByRole('button', { name: 'Again: put Bo back in the queue' }));

    expect(host.queryByRole('button', { name: 'Put Bo back' })).toBeNull();
  });

  it('is there for a singer taken off while a song is on', async () => {
    const host = openShow();
    await startFirst(host, 10);

    fireEvent.click(host.getByRole('button', { name: 'Take Cy off the queue' }));

    expect(host.getByRole('button', { name: 'Put Cy back' })).toBeInTheDocument();
  });

  it('takes no room and says nothing while there is nothing to take back', () => {
    const host = openShow();

    expect(line(host)).toHaveClass('sr-only');
    expect(within(line(host)).getByRole('status')).toBeEmptyDOMElement();
  });
});
