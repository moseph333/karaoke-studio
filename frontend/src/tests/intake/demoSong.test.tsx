/**
 * The demo song: somebody new can open a song at once, from "How it works", from a library
 * with nothing in it, or from the command palette. The server makes it when it is not there.
 */
import { loadDeferredScreens } from '../../deferredScreens';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ToastProvider } from '../../hooks/useToast';
import { DEMO_SONG_ID } from '../../utils/demoSong';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const demoSong = {
  id: DEMO_SONG_ID,
  title: 'Neon Skyline',
  artist: 'Demo song',
  status: 'ready',
  progress: 100,
  created_by: 'Karaoke Studio',
  master_audio_url: '/static/output/demo-song_master.wav',
  semitones: 0,
  guide_volume: 0,
  lines: [{ id: 1, text: 'City lights', start_time: 6, end_time: 9.6, words: [] }],
};

const otherSong = { id: 'song1', title: 'Harbor Lights', status: 'ready', created_by: 'Sam' };

/** A server whose library starts with `library`; the demo song joins it when asked for. */
function serve({
  library = {},
  demo = () => json({ project_id: DEMO_SONG_ID, status: 'ready', created: true }),
}: { library?: Record<string, unknown>; demo?: () => Response | Promise<Response> } = {}) {
  const requests: Array<{ url: string; method: string }> = [];
  let made = false;
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      requests.push({ url, method: init?.method ?? 'GET' });
      if (url.endsWith('/api/demo-song')) {
        const res = await demo();
        made = res.ok;
        return res;
      }
      if (url.includes('/api/projects')) {
        return json(
          made ? { ...library, [DEMO_SONG_ID]: { ...demoSong, summary: true } } : library
        );
      }
      if (url.endsWith(`/api/project/${DEMO_SONG_ID}`)) {
        return made ? json(demoSong) : json({ detail: 'Project not found' }, 404);
      }
      return json({});
    }
  );
  return requests;
}

const renderApp = () =>
  render(
    <ToastProvider>
      <App />
    </ToastProvider>
  );

const demoRequests = (requests: Array<{ url: string; method: string }>) =>
  requests.filter((request) => request.url.endsWith('/api/demo-song'));

beforeAll(() => loadDeferredScreens());

beforeEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('the demo song on a first visit', () => {
  it('opens from "How it works": the server makes it, then the studio shows it', async () => {
    const user = userEvent.setup();
    const requests = serve();
    renderApp();
    expect(await screen.findByTestId('how-it-works-demo')).toHaveTextContent(
      /a minute of music the studio\s+plays itself \(tones, not a singer\), ready at once/
    );

    await user.click(screen.getByRole('button', { name: 'Try the demo song' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Neon Skyline' })
    ).toBeInTheDocument();
    expect(demoRequests(requests)).toEqual([{ url: '/api/demo-song', method: 'POST' }]);
    expect(new URLSearchParams(window.location.search).get('project')).toBe(DEMO_SONG_ID);
  });

  it('is offered where the library has no songs at all', async () => {
    const user = userEvent.setup();
    serve();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'Open the demo song' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Neon Skyline' })
    ).toBeInTheDocument();
  });

  it('is not pushed in a library that has songs, where there is one to open already', async () => {
    serve({ library: { song1: { ...otherSong, summary: true } } });
    renderApp();

    await screen.findByRole('button', { name: 'Harbor Lights' });

    expect(screen.queryByRole('button', { name: 'Open the demo song' })).not.toBeInTheDocument();
    // Still offered under "How it works" to somebody with no songs of their own
    expect(screen.getByRole('button', { name: 'Try the demo song' })).toBeInTheDocument();
  });

  it('says why and stays on the home screen when the server cannot make it', async () => {
    const user = userEvent.setup();
    serve({ demo: () => json({ detail: 'The disk is almost full. Delete songs first.' }, 507) });
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'Try the demo song' }));

    expect(
      await screen.findByText('The disk is almost full. Delete songs first.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Neon Skyline' })).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Try the demo song' })).toBeEnabled()
    );
  });

  it('asks the server once however fast the button is pressed', async () => {
    const user = userEvent.setup();
    let answer: (res: Response) => void = () => {};
    const requests = serve({ demo: () => new Promise<Response>((resolve) => (answer = resolve)) });
    renderApp();
    const button = await screen.findByRole('button', { name: 'Try the demo song' });

    await user.click(button);
    await user.click(button);
    answer(json({ project_id: DEMO_SONG_ID, status: 'ready', created: true }));

    await screen.findByRole('heading', { level: 1, name: 'Neon Skyline' });
    expect(demoRequests(requests)).toHaveLength(1);
  });
});

describe('the demo song for somebody who has songs', () => {
  it('opens from the command palette', async () => {
    const user = userEvent.setup();
    localStorage.setItem('karaoke_has_songs', '1');
    const requests = serve({
      library: { song1: { ...otherSong, created_by: 'Friend', summary: true } },
    });
    renderApp();
    await screen.findByRole('button', { name: 'Harbor Lights' });
    expect(screen.queryByRole('button', { name: 'Try the demo song' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await user.type(screen.getByRole('combobox', { name: /search commands/i }), 'demo song');
    await user.click(await screen.findByRole('option', { name: /Try the demo song/ }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Neon Skyline' })
    ).toBeInTheDocument();
    expect(demoRequests(requests)).toHaveLength(1);
  });
});
