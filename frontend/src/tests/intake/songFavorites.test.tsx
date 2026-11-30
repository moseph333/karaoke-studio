/**
 * Favourites: the heart on a library row and in the song's header keeps a song under the
 * current nickname, the Favorites tab lists them, and a heart the server did not save goes
 * back to what it was.
 */
import { loadDeferredScreens } from '../../deferredScreens';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ToastProvider } from '../../hooks/useToast';
import { setAuthUser } from '../../api';
import { isFavorite, withFavorite } from '../../utils/favorites';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Song {
  id: string;
  title: string;
  created_by: string;
  favorited_by?: string[];
}

const fullSong = (song: Song) => ({
  ...song,
  artist: 'The Midnight Static',
  status: 'ready',
  progress: 100,
  master_audio_url: `/static/output/${song.id}.mp3`,
  semitones: 0,
  guide_volume: 0,
  lines: [{ id: 1, text: 'City lights', start_time: 1, end_time: 2, words: [] }],
});

/** A studio that keeps favourites like the server does; `refuse` fails the save instead. */
function serve(songs: Song[], { refuse = false }: { refuse?: boolean } = {}) {
  const store = new Map(songs.map((song) => [song.id, { ...song }]));
  const saves: Array<{ id: string; user: string; favorite: boolean }> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      const favorite = url.match(/\/api\/project\/([^/]+)\/favorite$/);
      if (favorite && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { user: string; favorite: boolean };
        saves.push({ id: favorite[1], ...body });
        if (refuse) return json({ detail: 'The disk is full: it was not saved.' }, 507);
        const song = store.get(favorite[1])!;
        song.favorited_by = withFavorite(song.favorited_by, body.user, body.favorite);
        return json({
          project_id: song.id,
          favorite: body.favorite,
          favorited_by: song.favorited_by,
        });
      }
      if (url.includes('/api/projects')) {
        return json(
          Object.fromEntries(
            [...store.values()].map((song) => [
              song.id,
              { ...song, artist: 'The Midnight Static', status: 'ready', summary: true },
            ])
          )
        );
      }
      const one = url.match(/\/api\/project\/([^/?]+)$/);
      if (one && store.has(one[1])) return json(fullSong(store.get(one[1])!));
      return json({});
    }
  );
  return { saves, store };
}

const renderApp = () =>
  render(
    <ToastProvider>
      <App />
    </ToastProvider>
  );

const heart = (title: string) => screen.getByRole('button', { name: `Favorite: ${title}` });

beforeAll(() => loadDeferredScreens());

beforeEach(() => {
  vi.restoreAllMocks();
  setAuthUser('Alex');
});

describe('whose favourite a song is', () => {
  it('tells a nickname apart whatever its capitals', () => {
    expect(isFavorite({ favorited_by: ['Sam', 'alex'] }, 'Alex')).toBe(true);
    expect(isFavorite({ favorited_by: ['Sam'] }, 'Alex')).toBe(false);
    expect(isFavorite({}, 'Alex')).toBe(false);
    expect(isFavorite(null, 'Alex')).toBe(false);
  });

  it('adds a nickname once and takes only that one off', () => {
    expect(withFavorite(['Sam'], 'Alex', true)).toEqual(['Sam', 'Alex']);
    expect(withFavorite(['Sam', 'alex'], 'Alex', true)).toEqual(['Sam', 'alex']);
    expect(withFavorite(['Sam', 'alex'], 'ALEX', false)).toEqual(['Sam']);
    expect(withFavorite(undefined, 'Alex', false)).toEqual([]);
  });
});

describe('favourites in the library', () => {
  it('keeps a song with its heart and lists it under Favorites', async () => {
    const user = userEvent.setup();
    const { saves } = serve([
      { id: 'a', title: 'Neon Skyline', created_by: 'Alex' },
      { id: 'b', title: 'Harbor Lights', created_by: 'Sam' },
    ]);
    renderApp();
    // The rows, not the tabs: a tab is drawn with a count of 0 before the library has
    // answered, and the heart is on a row
    await screen.findByRole('button', { name: 'Favorite: Neon Skyline' });
    expect(screen.getByRole('tab', { name: 'Favorites 0 songs' })).toBeInTheDocument();
    expect(heart('Neon Skyline')).toHaveAttribute('aria-pressed', 'false');

    await user.click(heart('Neon Skyline'));

    expect(heart('Neon Skyline')).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('tab', { name: 'Favorites 1 song' })).toBeInTheDocument();
    expect(saves).toEqual([{ id: 'a', user: 'Alex', favorite: true }]);
    // The heart is not the row: the song stays closed
    expect(new URLSearchParams(window.location.search).get('project')).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'Favorites 1 song' }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByRole('button', { name: 'Neon Skyline' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Harbor Lights' })).not.toBeInTheDocument();
  });

  it('shows the favourites of the current nickname only, from any device', async () => {
    const user = userEvent.setup();
    serve([
      { id: 'a', title: 'Neon Skyline', created_by: 'Sam', favorited_by: ['alex'] },
      { id: 'b', title: 'Harbor Lights', created_by: 'Sam', favorited_by: ['Sam'] },
    ]);
    renderApp();

    await user.click(await screen.findByRole('tab', { name: 'Favorites 1 song' }));

    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByRole('button', { name: 'Neon Skyline' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Harbor Lights' })).not.toBeInTheDocument();
    // Somebody else's song says whose it is
    expect(within(panel).getByText('by Sam')).toBeInTheDocument();
  });

  it('takes a song out again, and says how to keep one when there are none', async () => {
    const user = userEvent.setup();
    const { saves } = serve([
      { id: 'a', title: 'Neon Skyline', created_by: 'Alex', favorited_by: ['Alex'] },
    ]);
    renderApp();
    await user.click(await screen.findByRole('tab', { name: 'Favorites 1 song' }));

    await user.click(heart('Neon Skyline'));

    expect(await screen.findByText('No favorites yet')).toBeInTheDocument();
    expect(screen.getByText(/Press the heart on a song to keep it here/)).toBeInTheDocument();
    expect(saves).toEqual([{ id: 'a', user: 'Alex', favorite: false }]);
  });

  it('puts the heart back and says so when the server does not save it', async () => {
    const user = userEvent.setup();
    serve([{ id: 'a', title: 'Neon Skyline', created_by: 'Alex' }], { refuse: true });
    renderApp();
    // The rows, not the tabs: a tab is drawn with a count of 0 before the library has
    // answered, and the heart is on a row
    await screen.findByRole('button', { name: 'Favorite: Neon Skyline' });
    expect(screen.getByRole('tab', { name: 'Favorites 0 songs' })).toBeInTheDocument();

    await user.click(heart('Neon Skyline'));

    expect(await screen.findByText('The disk is full: it was not saved.')).toBeInTheDocument();
    await waitFor(() => expect(heart('Neon Skyline')).toHaveAttribute('aria-pressed', 'false'));
    expect(screen.getByRole('tab', { name: 'Favorites 0 songs' })).toBeInTheDocument();
  });
});

describe('the open song', () => {
  it('has the same heart in its header, and the library shows it afterwards', async () => {
    const user = userEvent.setup();
    const { saves } = serve([{ id: 'a', title: 'Neon Skyline', created_by: 'Sam' }]);
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Neon Skyline' }));
    await screen.findByRole('heading', { level: 1, name: 'Neon Skyline' });
    expect(heart('Neon Skyline')).toHaveAttribute('aria-pressed', 'false');

    await user.click(heart('Neon Skyline'));

    await waitFor(() => expect(heart('Neon Skyline')).toHaveAttribute('aria-pressed', 'true'));
    expect(saves).toEqual([{ id: 'a', user: 'Alex', favorite: true }]);

    await user.click(screen.getByRole('button', { name: 'New Song' }));
    expect(await screen.findByRole('tab', { name: 'Favorites 1 song' })).toBeInTheDocument();
  });
});
