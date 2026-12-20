/**
 * A song is renamed and deleted by the nickname that made it, or by the server's owner. The
 * library shows the pencil and the bin only on those songs, the delete dialog says whose
 * song it is, and both requests say who asks.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';
import { DeleteConfirmModal } from '../../components/DeleteConfirmModal';
import { EditMetadataModal } from '../../components/EditMetadataModal';
import { ToastProvider } from '../../hooks/useToast';
import { ADMIN_TOKEN_HEADER, clearAdminToken, setAdminToken } from '../../utils/adminSession';
import { canChangeSong, isSongMaker, songMaker } from '../../utils/songOwner';
import type { ProjectState } from '../../types';

const song = (id: string, title: string, maker?: string) =>
  ({
    id,
    title,
    artist: 'Artist',
    status: 'ready',
    progress: 100,
    lines: [],
    semitones: 0,
    guide_volume: 0,
    ...(maker && { created_by: maker }),
  }) as ProjectState;

const LIBRARY = {
  a: song('a', 'City Lights', 'Miho'),
  b: song('b', 'Harbour', 'Ken'),
  c: song('demo-song', 'Demo Song', 'Karaoke Studio'),
};

const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
  const method = init?.method ?? 'GET';
  if (method === 'DELETE') return new Response(JSON.stringify({ status: 'deleted' }));
  if (method === 'PATCH') return new Response(String(init?.body));
  return new Response(JSON.stringify(String(url).includes('/api/projects') ? LIBRARY : []), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});

beforeEach(() => {
  clearAdminToken();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

async function openLibrary(user: string) {
  render(
    <ToastProvider>
      <TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser={user} />
    </ToastProvider>
  );
  await screen.findByRole('heading', { level: 4, name: 'City Lights' });
  await userEvent.setup().click(screen.getByRole('tab', { name: /^Community Library/ }));
  await screen.findByRole('heading', { level: 4, name: 'Harbour' });
}

const row = (title: string) =>
  within(screen.getByRole('heading', { level: 4, name: title }).closest('li') as HTMLElement);

const sent = (method: string) =>
  fetchMock.mock.calls.find(([, init]) => init?.method === method) as
    [RequestInfo | URL, RequestInit] | undefined;

describe('the rule', () => {
  it('goes by the nickname, whatever its capitals and spaces', () => {
    expect(isSongMaker({ created_by: 'Miho' }, '  MIHO ')).toBe(true);
    expect(isSongMaker({ created_by: 'Miho' }, 'Ken')).toBe(false);
  });

  it('takes a song with no maker for Friend’s', () => {
    expect(songMaker({})).toBe('Friend');
    expect(canChangeSong({ id: 'x' }, 'Friend')).toBe(true);
    expect(canChangeSong({ id: 'x' }, 'Ken')).toBe(false);
  });

  it('lets anybody remove the demo song, and the owner change every song', () => {
    expect(canChangeSong({ id: 'demo-song', created_by: 'Karaoke Studio' }, 'Ken')).toBe(true);
    expect(canChangeSong({ id: 'x', created_by: 'Miho' }, 'Ken')).toBe(false);
    setAdminToken('owner-token');
    expect(canChangeSong({ id: 'x', created_by: 'Miho' }, 'Ken')).toBe(true);
  });
});

describe('the library', () => {
  it('shows the pencil and the bin on the songs this nickname made, and on no others', async () => {
    await openLibrary('Miho');

    expect(row('City Lights').getByRole('button', { name: /^Delete project/ })).toBeVisible();
    expect(row('City Lights').getByRole('button', { name: /^Edit metadata/ })).toBeVisible();
    expect(row('Harbour').queryByRole('button', { name: /^Delete project/ })).toBeNull();
    expect(row('Harbour').queryByRole('button', { name: /^Edit metadata/ })).toBeNull();
    // The heart stays on everybody's songs
    expect(row('Harbour').getByRole('button', { name: /favorite/i })).toBeInTheDocument();
  });

  it('lets anybody remove the demo song', async () => {
    await openLibrary('Miho');

    expect(row('Demo Song').getByRole('button', { name: /^Delete project/ })).toBeVisible();
  });

  it('shows both on every song to the server’s owner', async () => {
    setAdminToken('owner-token');
    await openLibrary('Miho');

    expect(row('Harbour').getByRole('button', { name: /^Delete project/ })).toBeVisible();
    expect(row('Harbour').getByRole('button', { name: /^Edit metadata/ })).toBeVisible();
  });
});

describe('the delete dialog', () => {
  const open = (madeBy: string | undefined, user: string) =>
    render(
      <DeleteConfirmModal
        isOpen
        projectId="a"
        projectTitle="City Lights"
        projectArtist="Artist"
        madeBy={madeBy}
        user={user}
        onClose={vi.fn()}
        onDeleted={vi.fn()}
      />
    );

  it('asks about a song, and says it is yours', () => {
    open('Miho', 'miho');

    expect(screen.getByRole('heading', { name: 'Delete this song?' })).toBeInTheDocument();
    expect(screen.getByTestId('delete-made-by')).toHaveTextContent('You made this song.');
  });

  it('says whose song it is when it is somebody else’s', () => {
    setAdminToken('owner-token');
    open('Miho', 'Ken');

    expect(screen.getByTestId('delete-made-by')).toHaveTextContent('Miho made this song.');
    expect(screen.getByText(/deleted for everybody who uses this studio/)).toBeInTheDocument();
  });

  it('tells the server who asks, and sends the owner’s unlock', async () => {
    setAdminToken('owner-token');
    open('Miho', 'Ken & Jo');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete song' }));

    const [url, init] = sent('DELETE')!;
    expect(String(url)).toBe('/api/project/a?user=Ken%20%26%20Jo');
    expect(new Headers(init.headers).get(ADMIN_TOKEN_HEADER)).toBe('owner-token');
  });

  it('shows the server’s refusal as it is', async () => {
    // The dialog also asks what a delete means on this server: only the delete is refused
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url, init) =>
      init?.method === 'DELETE'
        ? new Response(
            JSON.stringify({
              detail:
                'Miho made this song. Only Miho or the person who runs this server can delete it.',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          )
        : answer(url, init)
    );
    open('Miho', 'Ken');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete song' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Miho made this song. Only Miho or the person who runs this server can delete it.'
    );
    fetchMock.mockImplementation(answer);
  });
});

describe('the song details dialog', () => {
  const open = (user: string) =>
    render(
      <EditMetadataModal
        isOpen
        project={{
          id: 'a',
          title: 'City Lights',
          artist: 'Artist',
          part_names: {},
          created_by: 'Miho',
        }}
        user={user}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    );

  it('lets the maker change the title, and says who asks', async () => {
    const user = userEvent.setup();
    open('Miho');

    const title = screen.getByLabelText('Track Title');
    expect(title).not.toHaveAttribute('readonly');
    await user.clear(title);
    await user.type(title, 'City Lights (live)');
    await user.click(screen.getByRole('button', { name: /save/i }));

    const body = JSON.parse(String(sent('PATCH')![1].body));
    expect(body).toMatchObject({ title: 'City Lights (live)', user: 'Miho' });
  });

  it('shows somebody else the title and artist without letting them change either', async () => {
    const user = userEvent.setup();
    open('Ken');

    expect(screen.getByLabelText('Track Title')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Artist Name')).toHaveAttribute('readonly');
    expect(
      screen.getByText('Miho made this song, so its title and artist are theirs to change.')
    ).toBeInTheDocument();

    // The part names are anybody's, and still save
    await user.type(screen.getByLabelText('Singer 2 name'), 'Ken');
    await user.click(screen.getByRole('button', { name: /save/i }));

    const body = JSON.parse(String(sent('PATCH')![1].body));
    expect(body).toMatchObject({
      title: 'City Lights',
      artist: 'Artist',
      part_names: { singer2: 'Ken' },
      user: 'Ken',
    });
  });
});
