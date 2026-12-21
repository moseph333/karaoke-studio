/**
 * Achievements in the studio itself: earned by what somebody does there, said once in a
 * toast, and listed from that toast, the profile dialog and the command palette.
 */
import { loadDeferredScreens } from '../../deferredScreens';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ToastProvider } from '../../hooks/useToast';
import { DEMO_SONG_ID } from '../../utils/demoSong';
import { noteSongStarted, readAchievements } from '../../utils/achievementLog';
import { setAuthUser } from '../../api';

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

const mySong = {
  id: 'mine1',
  title: 'Harbor Lights',
  artist: 'The Quays',
  status: 'ready',
  progress: 100,
  created_by: 'Friend',
  master_audio_url: '/static/output/mine1_master.wav',
  semitones: 0,
  guide_volume: 0,
  lines: [{ id: 1, text: 'Harbor lights', start_time: 2, end_time: 5, words: [] }],
};

function serve(library: Record<string, unknown> = {}) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    const url = input.toString();
    if (url.endsWith('/api/demo-song')) {
      return json({ project_id: DEMO_SONG_ID, status: 'ready', created: true });
    }
    if (url.includes('/api/projects')) return json(library);
    if (url.endsWith(`/api/project/${DEMO_SONG_ID}`)) return json(demoSong);
    if (url.endsWith(`/api/project/${mySong.id}`)) return json(mySong);
    return json({});
  });
}

const renderApp = () =>
  render(
    <ToastProvider>
      <App />
    </ToastProvider>
  );

const toastSaying = (text: RegExp) =>
  waitFor(() => {
    const toast = Array.from(document.querySelectorAll<HTMLElement>('[data-toast-type]')).find(
      (el) => text.test(el.textContent ?? '')
    );
    if (!toast) throw new Error(`No toast saying ${text}`);
    return toast;
  });

const achievementRow = (id: string) =>
  document.querySelector<HTMLElement>(`[data-achievement="${id}"]`);

beforeAll(() => loadDeferredScreens());

beforeEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('somebody new', () => {
  it('earns "Sound check" by opening the demo song, and is told once', async () => {
    const user = userEvent.setup();
    serve();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'Try the demo song' }));
    await screen.findByRole('heading', { level: 1, name: 'Neon Skyline' });

    const toast = await toastSaying(/Achievement: Sound check\. You opened the demo song\./);
    expect(within(toast).getByRole('button', { name: 'See achievements' })).toBeInTheDocument();
    // The demo song is the studio's own: opening it is not making a song
    expect(Object.keys(readAchievements().earned)).toEqual(['sound-check']);
  });

  it('opens the list from the toast, with the achievement lit in it', async () => {
    const user = userEvent.setup();
    serve();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Try the demo song' }));
    const toast = await toastSaying(/Achievement: Sound check/);

    await user.click(within(toast).getByRole('button', { name: 'See achievements' }));

    const dialog = await screen.findByTestId('achievements-dialog');
    expect(within(dialog).getByRole('heading', { name: 'Achievements' })).toBeInTheDocument();
    expect(achievementRow('sound-check')).toHaveAttribute('data-earned', 'true');
    expect(achievementRow('opening-night')).toHaveAttribute('data-earned', 'false');
  });

  it('earns "Opening night" when a song of their own is open and finished', async () => {
    // Made in this browser, under the nickname a studio without a passphrase gives
    noteSongStarted(mySong.id);
    serve({ [mySong.id]: { ...mySong, summary: true } });
    window.history.replaceState(null, '', `/?project=${mySong.id}`);
    renderApp();

    await screen.findByRole('heading', { level: 1, name: 'Harbor Lights' });

    await toastSaying(/Achievement: Opening night\. You made your first song\./);
  });

  it('earns it under a nickname of their own on any device', async () => {
    setAuthUser('Sam');
    const sams = { ...mySong, created_by: 'Sam' };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url.includes('/api/projects')) return json({ [sams.id]: { ...sams, summary: true } });
      if (url.endsWith(`/api/project/${sams.id}`)) return json(sams);
      return json({});
    });
    window.history.replaceState(null, '', `/?project=${sams.id}`);
    renderApp();

    await screen.findByRole('heading', { level: 1, name: 'Harbor Lights' });

    await toastSaying(/Achievement: Opening night\. You made your first song\./);
  });

  it('is not credited with the songs other visitors made under the default nickname', async () => {
    // A studio without a passphrase asks for no nickname, so every song there is "Friend"'s.
    // A first visitor made none of them, in the library or opened
    const user = userEvent.setup();
    serve({ [mySong.id]: { ...mySong, summary: true } });
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'Harbor Lights' }));
    await screen.findByRole('heading', { level: 1, name: 'Harbor Lights' });

    expect(readAchievements().earned).toEqual({});
    expect(readAchievements().marks.songs).toBeUndefined();
    expect(
      Array.from(document.querySelectorAll('[data-toast-type]')).filter((toast) =>
        /Achievement/.test(toast.textContent ?? '')
      )
    ).toHaveLength(0);
  });

  it('is told nothing on a first visit to an empty studio', async () => {
    serve();
    renderApp();
    await screen.findByRole('button', { name: 'Try the demo song' });
    expect(document.querySelectorAll('[data-toast-type]')).toHaveLength(0);
    expect(readAchievements().earned).toEqual({});
  });
});

describe('a regular', () => {
  const library = Object.fromEntries(
    Array.from({ length: 12 }, (_, n) => [
      `mine${n}`,
      {
        ...mySong,
        id: `mine${n}`,
        title: `Song ${n}`,
        created_by: 'Sam',
        favorited_by: ['Sam'],
        summary: true,
      },
    ])
  );

  // A regular has a nickname: the songs made under it are theirs on any device
  beforeEach(() => setAuthUser('Sam'));

  it('is told once of what their library had earned before achievements arrived', async () => {
    serve(library);
    renderApp();

    const toast = await toastSaying(/^4 achievements: /);
    expect(toast).toHaveTextContent('4 achievements: Opening night, Keeper and 2 more.');
    expect(document.querySelectorAll('[data-toast-type]')).toHaveLength(1);
    expect(Object.keys(readAchievements().earned).sort()).toEqual([
      'greatest-hits',
      'keeper',
      'opening-night',
      'setlist',
    ]);
  });

  it('finds the list in the command palette', async () => {
    const user = userEvent.setup();
    serve(library);
    renderApp();
    await screen.findByRole('button', { name: 'Song 3' });

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await user.type(screen.getByRole('combobox', { name: /search commands/i }), 'achievements');
    await user.click(await screen.findByRole('option', { name: /^Achievements/ }));

    await screen.findByTestId('achievements-dialog');
    expect(achievementRow('setlist')).toHaveAttribute('data-earned', 'true');
    expect(achievementRow('songbook')).toHaveTextContent('12 of 25');
  });

  it('finds the count and the list in the profile dialog', async () => {
    const user = userEvent.setup();
    serve(library);
    renderApp();
    await toastSaying(/^4 achievements: /);

    await user.click(screen.getByRole('button', { name: /Logged in as Sam/ }));
    const profile = await screen.findByRole('dialog', { name: 'Switch Profile' });
    expect(profile).toHaveTextContent(/4 of \d+ achievements earned under Sam\./);

    await user.click(within(profile).getByRole('button', { name: 'Achievements' }));

    await screen.findByTestId('achievements-dialog');
    expect(screen.queryByRole('dialog', { name: 'Switch Profile' })).not.toBeInTheDocument();
  });
});
