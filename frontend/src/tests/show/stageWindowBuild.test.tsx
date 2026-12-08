/**
 * The host screen and the stage window are loaded apart, so after an update one of them can
 * be running older code than the other. The stage window says its build on the stage link;
 * the host screen says so when the stage window is the old one, and loads it again between
 * songs.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { SHOW_UPDATE_MESSAGE } from '../../hooks/useShowUpdatePrompt';
import { ToastProvider } from '../../hooks/useToast';
import { STAGE_CHANNEL_NAME, type StageMessage } from '../../utils/stageLink';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue } from '../../utils/showQueue';
import {
  NEW_BUILD,
  OLD_BUILD,
  asksForPage,
  holdVisibility,
  leaveBuiltPage,
  releaseVisibility,
  runBuild,
  servedPage,
} from '../helpers/builtPage';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { startSongsAtOnce } from '../helpers/showCountIn';

const queue: ShowQueue = [
  {
    id: 'e1',
    singer: 'Alex',
    status: 'waiting',
    source: { kind: 'youtube', videoId: 'a3vO3thiYV4', title: 'Dancing Queen', artist: 'Zoom' },
  },
];

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

let served = NEW_BUILD;
let pageReads = 0;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  installFakeYouTube();
  startSongsAtOnce();
  served = NEW_BUILD;
  pageReads = 0;
  holdVisibility();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      if (asksForPage(input)) {
        pageReads += 1;
        return servedPage(served);
      }
      return String(input).startsWith('/api/show/videos/')
        ? json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true })
        : json({});
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  removeFakeYouTube();
  leaveBuiltPage();
  releaseVisibility();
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

/** A stage window in another window of the browser, running `build` (none: a window from
 *  before builds were told). Answers the host as a real one does. */
function stageWindowOn(build?: string) {
  const channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
  const told = build === undefined ? {} : { build };
  channel.onmessage = (event: MessageEvent<StageMessage>) => {
    const message = event.data;
    if (message.type === 'who') channel.postMessage({ type: 'hello', ...told });
    if (message.type === 'ping') {
      channel.postMessage({ type: 'pong', to: message.from, ...told } satisfies StageMessage);
    }
  };
  act(() => channel.postMessage({ type: 'hello', ...told } satisfies StageMessage));
  return channel;
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(50));
const status = (host: ReturnType<typeof openHost>) =>
  ['The stage window is on an older version', 'The stage window is open', 'No stage window yet']
    .filter((words) => host.queryByText(words) !== null)
    .join(' / ');

describe('the stage window says which build it runs', () => {
  it('in its hello and in every answer to the host', async () => {
    runBuild(NEW_BUILD);
    const heard: StageMessage[] = [];
    const channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<StageMessage>) => heard.push(event.data);

    render(<StageWindow />, {
      container: document.body.appendChild(document.createElement('div')),
    });
    act(() => channel.postMessage({ type: 'who' } satisfies StageMessage));
    act(() => channel.postMessage({ type: 'ping', from: 'host-1' } satisfies StageMessage));
    await settle();

    expect(heard.filter((message) => message.type === 'hello')).toEqual([
      { type: 'hello', build: NEW_BUILD },
      { type: 'hello', build: NEW_BUILD },
    ]);
    expect(heard).toContainEqual({ type: 'pong', to: 'host-1', build: NEW_BUILD });
    channel.close();
  });

  it('says none on a page that has no build', async () => {
    const heard: StageMessage[] = [];
    const channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<StageMessage>) => heard.push(event.data);

    render(<StageWindow />, {
      container: document.body.appendChild(document.createElement('div')),
    });
    await settle();

    expect(heard).toContainEqual({ type: 'hello' });
    channel.close();
  });
});

describe('the host screen and a stage window on another build', () => {
  it('says nothing of a stage window on its own build', async () => {
    runBuild(NEW_BUILD);
    const host = openHost();
    stageWindowOn(NEW_BUILD);
    await settle();

    expect(status(host)).toBe('The stage window is open');
    expect(host.getByRole('button', { name: 'Show stage window' })).toBeInTheDocument();
    // Nothing to find out: the server was not asked
    expect(pageReads).toBe(0);
  });

  it('says the stage window is on an older version, and loads it again', async () => {
    runBuild(NEW_BUILD);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const host = openHost();
    stageWindowOn(OLD_BUILD);
    await settle();

    // Which of the two is the old one is read from the server at once
    expect(pageReads).toBe(1);
    expect(status(host)).toBe('The stage window is on an older version');
    fireEvent.click(host.getByRole('button', { name: 'Reload stage window' }));

    // Its address, opened in the window that has it: the page loads again
    expect(open).toHaveBeenCalledTimes(1);
    expect(String(open.mock.calls[0][0])).toContain('stage=1');
    expect(open.mock.calls[0][1]).toBe('karaoke-stage');
  });

  it('takes a stage window that tells no build for one from before the update', async () => {
    runBuild(NEW_BUILD);
    const host = openHost();
    stageWindowOn();
    await settle();

    expect(status(host)).toBe('The stage window is on an older version');
  });

  it('is back to normal once the stage window runs this build', async () => {
    runBuild(NEW_BUILD);
    const host = openHost();
    const old = stageWindowOn(OLD_BUILD);
    await settle();
    expect(status(host)).toBe('The stage window is on an older version');

    // Loaded again: the old page says it is closing, the new one says hello
    old.onmessage = null;
    act(() => old.postMessage({ type: 'closed' } satisfies StageMessage));
    stageWindowOn(NEW_BUILD);
    await settle();

    expect(status(host)).toBe('The stage window is open');
    expect(host.getByRole('button', { name: 'Show stage window' })).toBeInTheDocument();
  });

  it('does not blame the stage window when this screen is the old one', async () => {
    runBuild(OLD_BUILD);
    const host = openHost();
    stageWindowOn(NEW_BUILD);
    await settle();

    expect(status(host)).toBe('The stage window is open');
    expect(host.queryByRole('button', { name: 'Reload stage window' })).toBeNull();
    // This screen is the one to load again, and offers it: nobody is on stage
    expect(within(document.body).getByText(SHOW_UPDATE_MESSAGE)).toBeInTheDocument();
  });

  it('does not offer to load the stage window again over a song', async () => {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(queue));
    runBuild(NEW_BUILD);
    const host = openHost();
    stageWindowOn(OLD_BUILD);
    await settle();
    expect(host.getByRole('button', { name: 'Reload stage window' })).toBeInTheDocument();

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await settle();

    expect(host.getByText('Now singing')).toBeInTheDocument();
    expect(status(host)).toBe('The stage window is on an older version');
    expect(host.queryByRole('button', { name: 'Reload stage window' })).toBeNull();
    expect(host.getByRole('button', { name: 'Show stage window' })).toBeInTheDocument();
  });

  it('says nothing on a page that has no build', async () => {
    const host = openHost();
    stageWindowOn(OLD_BUILD);
    await settle();

    expect(status(host)).toBe('The stage window is open');
    expect(pageReads).toBe(0);
  });
});
