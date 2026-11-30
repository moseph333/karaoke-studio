/**
 * The ready notice: a song this browser is waiting for is announced when it ends, wherever
 * the studio is by then. A toast with a button that opens it, the tab's title behind another
 * tab, and the browser's own notice when the person asked for one.
 */
import { loadDeferredScreens } from '../../deferredScreens';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ProcessingView } from '../../components/ProcessingView';
import { ReadyNoticeControl } from '../../components/ReadyNoticeControl';
import { ToastProvider } from '../../hooks/useToast';
import { READY_POLL_MS } from '../../hooks/useReadyNotice';
import {
  READY_NOTICE_KEY,
  WATCHED_SONGS_KEY,
  outcomeKind,
  outcomeText,
  stillBeingMade,
  systemNoticesOn,
  unwatchSong,
  watchSong,
  watchedSongs,
} from '../../utils/readyNotice';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const readySong = (id: string, title: string) => ({
  id,
  title,
  artist: 'The Midnight Static',
  status: 'ready',
  progress: 100,
  created_by: 'Friend',
  master_audio_url: `/static/output/${id}.mp3`,
  semitones: 0,
  guide_volume: 0,
  lines: [{ id: 1, text: 'City lights', start_time: 1, end_time: 2, words: [] }],
});

/** A server with one finished song and one being made; `finish()` ends the second. */
function serve() {
  const state = { status: 'separating', progress: 48, statusAsks: 0, gone: false };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    const url = input.toString();
    const making = { ...readySong('new1', 'Paper Lanterns'), ...state, lines: [] };
    if (url.includes('/api/projects')) {
      return json({
        old1: { ...readySong('old1', 'Harbor Lights'), summary: true },
        ...(state.gone ? {} : { new1: { ...making, summary: true } }),
      });
    }
    if (url.endsWith('/api/project/new1/status')) {
      state.statusAsks += 1;
      if (state.gone) return json({ detail: 'Project not found' }, 404);
      return json({ id: 'new1', title: 'Paper Lanterns', ...state });
    }
    if (url.endsWith('/api/project/new1')) {
      return state.status === 'ready' ? json(readySong('new1', 'Paper Lanterns')) : json(making);
    }
    if (url.endsWith('/api/project/old1')) return json(readySong('old1', 'Harbor Lights'));
    return json({});
  });
  return {
    state,
    finish: (status = 'ready') => Object.assign(state, { status, progress: 100 }),
  };
}

const renderApp = () =>
  render(
    <ToastProvider>
      <App />
    </ToastProvider>
  );

/** One round of the watcher's questions, and the answers settling. */
const nextRound = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(READY_POLL_MS);
  });
};

let hidden = false;
const setHidden = (value: boolean) => {
  hidden = value;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};

class FakeNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn(async () => FakeNotification.permission);
  static shown: FakeNotification[] = [];
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(
    public title: string,
    public options: NotificationOptions = {}
  ) {
    FakeNotification.shown.push(this);
  }
}

beforeAll(() => loadDeferredScreens());

beforeEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  FakeNotification.permission = 'default';
  FakeNotification.shown = [];
  FakeNotification.requestPermission = vi.fn(async () => FakeNotification.permission);
  vi.stubGlobal('Notification', FakeNotification);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (document as { hidden?: boolean }).hidden;
});

describe('the list of awaited songs', () => {
  it('holds each song once and forgets the oldest past twenty', () => {
    watchSong('a');
    watchSong('a');
    watchSong('b');
    expect(watchedSongs()).toEqual(['a', 'b']);

    unwatchSong('a');
    expect(watchedSongs()).toEqual(['b']);

    for (let n = 0; n < 25; n += 1) watchSong(`song${n}`);
    expect(watchedSongs()).toHaveLength(20);
    expect(watchedSongs()).not.toContain('b');
    expect(watchedSongs()[19]).toBe('song24');
  });

  it('survives a reload and ignores a damaged list', () => {
    watchSong('a');
    expect(JSON.parse(localStorage.getItem(WATCHED_SONGS_KEY)!)).toEqual(['a']);

    localStorage.setItem(WATCHED_SONGS_KEY, '{"not":"a list"}');
    expect(watchedSongs()).toEqual([]);
  });

  it('knows which statuses are still going and how each ending is said', () => {
    expect(stillBeingMade('separating')).toBe(true);
    expect(stillBeingMade('ready')).toBe(false);
    expect(outcomeKind('ready')).toBe('ready');
    expect(outcomeKind('error')).toBe('failed');
    expect(outcomeKind('album')).toBe('album');
    expect(outcomeKind('cancelled')).toBeNull();
    expect(outcomeText({ title: 'Paper Lanterns', kind: 'ready' }).toast).toBe(
      'Paper Lanterns is ready to sing'
    );
    expect(outcomeText({ title: '', kind: 'failed' }).toast).toBe('Your song could not be made');
  });
});

describe('a song that ends while the studio is somewhere else', () => {
  it('is announced in the library with a button that opens it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const server = serve();
    watchSong('new1');
    renderApp();
    await screen.findByRole('button', { name: 'Harbor Lights' });

    await nextRound();
    expect(screen.queryByText('Paper Lanterns is ready to sing')).not.toBeInTheDocument();

    server.finish();
    await nextRound();

    expect(await screen.findByText('Paper Lanterns is ready to sing')).toBeInTheDocument();
    expect(watchedSongs()).toEqual([]);
    // Said once: the next round asks about nothing
    const asked = server.state.statusAsks;
    await nextRound();
    expect(server.state.statusAsks).toBe(asked);

    await user.click(screen.getByRole('button', { name: 'Open the song' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Paper Lanterns' })
    ).toBeInTheDocument();
  });

  it('is announced over another song, such as the demo, that was opened meanwhile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const server = serve();
    renderApp();
    // The song being made is opened (it is waited for from then on), then another one
    await user.click(await screen.findByRole('button', { name: 'Paper Lanterns' }));
    await screen.findByRole('heading', { level: 1, name: 'Removing the vocals' });
    expect(watchedSongs()).toEqual(['new1']);
    await user.click(screen.getByRole('button', { name: 'New Song' }));
    await user.click(await screen.findByRole('button', { name: 'Harbor Lights' }));
    await screen.findByRole('heading', { level: 1, name: 'Harbor Lights' });

    server.finish();
    await nextRound();

    expect(await screen.findByText('Paper Lanterns is ready to sing')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Harbor Lights' })).toBeInTheDocument();
  });

  it('says a song failed, and lets one that was cancelled or deleted go quietly', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = serve();
    watchSong('new1');
    renderApp();
    await screen.findByRole('button', { name: 'Harbor Lights' });

    server.finish('error');
    await nextRound();
    expect(await screen.findByText('Paper Lanterns could not be made')).toBeInTheDocument();

    // Waited for again: the watcher starts asking once the list has a song in it
    act(() => watchSong('new1'));
    server.finish('cancelled');
    await nextRound();
    expect(watchedSongs()).toEqual([]);
    expect(screen.queryByText(/Paper Lanterns is ready/)).not.toBeInTheDocument();

    act(() => watchSong('new1'));
    server.state.gone = true;
    await nextRound();
    expect(watchedSongs()).toEqual([]);
  });

  it('says nothing more about the song on screen: the screen itself becomes the studio', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const server = serve();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Paper Lanterns' }));
    await screen.findByRole('heading', { level: 1, name: 'Removing the vocals' });

    server.finish();
    await nextRound();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Paper Lanterns' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Paper Lanterns is ready to sing')).not.toBeInTheDocument();
    expect(watchedSongs()).toEqual([]);
  });
});

describe('a song that ends behind another tab', () => {
  it('opens the studio there and renames the tab until it is looked at', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const server = serve();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Paper Lanterns' }));
    await screen.findByRole('heading', { level: 1, name: 'Removing the vocals' });
    setHidden(true);

    server.finish();
    await nextRound();

    await waitFor(() => expect(document.title).toBe('Ready: Paper Lanterns · Karaoke Studio'));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Paper Lanterns' })
    ).toBeInTheDocument();
    // No browser notice: nobody asked for one
    expect(FakeNotification.shown).toHaveLength(0);

    setHidden(false);
    await waitFor(() => expect(document.title).toBe('Paper Lanterns — Karaoke Studio'));
  });

  it('shows the browser notice when it was asked for, and opens the song from it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    FakeNotification.permission = 'granted';
    localStorage.setItem(READY_NOTICE_KEY, '1');
    const server = serve();
    watchSong('new1');
    renderApp();
    await screen.findByRole('button', { name: 'Harbor Lights' });
    setHidden(true);

    server.finish();
    await nextRound();

    await waitFor(() => expect(FakeNotification.shown).toHaveLength(1));
    const notice = FakeNotification.shown[0];
    expect(notice.title).toBe('Ready to sing');
    expect(notice.options.body).toBe('Paper Lanterns');
    expect(notice.options.tag).toBe('karaoke-song:new1');
    // The toast waits in the tab for when it is looked at again
    setHidden(false);
    expect(screen.getByText('Paper Lanterns is ready to sing')).toBeInTheDocument();

    vi.spyOn(window, 'focus').mockImplementation(() => {});
    act(() => notice.onclick?.());
    expect(window.focus).toHaveBeenCalled();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Paper Lanterns' })
    ).toBeInTheDocument();
  });
});

describe('the library while a song is being made', () => {
  it('moves the song along in its row and shows it finished, without a reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = serve();
    renderApp();
    expect(await screen.findByText('separating 48%')).toBeInTheDocument();

    server.state.progress = 71;
    await nextRound();
    expect(await screen.findByText('separating 71%')).toBeInTheDocument();

    server.finish();
    await nextRound();
    await waitFor(() => expect(screen.queryByText(/separating/)).not.toBeInTheDocument());
    // Still the same list: no placeholder rows were drawn over it
    expect(screen.getByRole('button', { name: 'Harbor Lights' })).toBeInTheDocument();
  });
});

describe('the notice switch on the processing screen', () => {
  const processing = {
    id: 'new1',
    title: 'Paper Lanterns',
    status: 'separating' as const,
    progress: 48,
    lines: [],
    semitones: 0,
    guide_volume: 0,
  };

  it('says what happens when the song is ready, and asks the browser only when the button is pressed', async () => {
    const user = userEvent.setup();
    FakeNotification.requestPermission = vi.fn(async () => {
      FakeNotification.permission = 'granted';
      return 'granted' as NotificationPermission;
    });
    render(
      <ProcessingView project={processing} onCancelProcess={vi.fn()} onResetProject={vi.fn()} />
    );

    expect(screen.getByTestId('ready-notice')).toHaveTextContent(
      'When the song is ready the studio says so, whichever of its screens you are on by then.'
    );
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Notify me when it is ready' }));

    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Your browser will show a notice too/)).toBeInTheDocument();
    expect(systemNoticesOn()).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Turn the notice off' }));
    expect(systemNoticesOn()).toBe(false);
    // Allowed already, so turning it back on does not ask the browser again
    await user.click(screen.getByRole('button', { name: 'Notify me when it is ready' }));
    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(systemNoticesOn()).toBe(true);
  });

  it('says where to allow notices when the browser refuses, once, to whoever pressed', async () => {
    const user = userEvent.setup();
    FakeNotification.requestPermission = vi.fn(async () => {
      FakeNotification.permission = 'denied';
      return 'denied' as NotificationPermission;
    });
    const { unmount } = render(<ReadyNoticeControl />);

    await user.click(screen.getByRole('button', { name: 'Notify me when it is ready' }));

    expect(await screen.findByText(/Notices are blocked for this site/)).toBeInTheDocument();
    expect(systemNoticesOn()).toBe(false);

    // Somebody who refused earlier is not told again, and is not asked again
    unmount();
    render(<ReadyNoticeControl />);
    expect(screen.queryByText(/Notices are blocked/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Notify me when it is ready' })).toBeNull();
    expect(screen.getByTestId('ready-notice')).toHaveTextContent(
      'When the song is ready the studio says so'
    );
  });

  it('has no switch in a browser that cannot show notices', () => {
    vi.stubGlobal('Notification', undefined);
    delete (window as { Notification?: unknown }).Notification;

    render(<ReadyNoticeControl />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('ready-notice')).toHaveTextContent(
      'When the song is ready the studio says so'
    );
  });

  it('offers the demo song for the wait', async () => {
    const user = userEvent.setup();
    const onTryDemo = vi.fn();
    render(
      <ProcessingView
        project={processing}
        onCancelProcess={vi.fn()}
        onResetProject={vi.fn()}
        onTryDemo={onTryDemo}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Try the demo song while you wait' }));

    expect(onTryDemo).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
  });
});
