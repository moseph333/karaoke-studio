/**
 * "What should I sing?" on the home screen: songs to start with, asked for only when the
 * button is pressed. Songs other people made here open at once, the songs everybody knows
 * and the chart start like a search result, a song known by name alone is searched for, and
 * typing puts the lists away.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as apiModule from '../../api';
import { TrackSearch } from '../../components/TrackSearch';
import { PICKS_FRESH_MS, arrangePicks } from '../../hooks/useSongPicks';
import { SEARCH_DEBOUNCE_MS } from '../../hooks/useSongSearch';
import type { ReadySongPick, SongPick, SongPicksResponse } from '../../types';

const pick = (fields: Partial<SongPick> & { id: string; title: string }) =>
  ({
    artist: 'Dolly Parton',
    url: `https://www.deezer.com/track/${fields.id}`,
    album: '',
    year: null,
    duration: 160,
    preview: `https://audio.example/${fields.id}.mp3`,
    explicit: false,
    versions: [],
    duet: false,
    project_id: null,
    project_status: null,
    ...fields,
  }) as SongPick;

const JOLENE = pick({ id: 'deezer-3', title: 'Jolene' });
const SHALLOW = pick({ id: 'deezer-5', title: 'Shallow', artist: 'Lady Gaga', duet: true });
const PIANO_MAN = pick({ id: 'deezer-6', title: 'Piano Man', artist: 'Billy Joel' });
const HIT = pick({ id: 'deezer-9', title: 'Number One', artist: 'Star', explicit: true });
const BY_NAME: SongPick = {
  id: 'standard-africa-toto',
  title: 'Africa',
  artist: 'Toto',
  url: '',
  duet: false,
  project_id: null,
  project_status: null,
};
const MADE_HERE: ReadySongPick = {
  id: 'yt-halo',
  title: 'Halo',
  artist: 'Beyoncé',
  duration: 261,
  thumbnail_url: '/static/downloads/yt-halo.jpg',
  created_by: 'Bo',
  project_id: 'yt-halo',
  project_status: 'ready',
};

const LISTS: SongPicksResponse = {
  ready: [MADE_HERE],
  standards: [JOLENE, SHALLOW],
  page: 0,
  pages: 3,
  popular: [HIT],
};

type Answer = SongPicksResponse | Response | Promise<SongPicksResponse | Response>;

/** Answers the picks route with `answer(page)`; `picks` are the addresses asked, `songs`
 * the words the song search was sent. */
function mockPicks(answer: (page: number) => Answer = () => LISTS) {
  const requests = { picks: [] as string[], songs: [] as string[] };
  vi.spyOn(apiModule, 'apiFetch').mockImplementation(async (url, init) => {
    const path = String(url);
    if (path.includes('/api/search/songs')) {
      requests.songs.push((JSON.parse(String(init?.body ?? '{}')) as { query: string }).query);
      return new Response(JSON.stringify({ results: [], sources: ['deezer'] }), { status: 200 });
    }
    if (!path.includes('/api/search/picks'))
      return new Response(JSON.stringify({}), { status: 200 });
    requests.picks.push(path);
    const page = Number(new URL(path, 'http://studio').searchParams.get('page'));
    const body = await answer(page);
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200 });
  });
  return requests;
}

function renderHome(props: Partial<React.ComponentProps<typeof TrackSearch>> = {}) {
  const onSelectTrack = vi.fn();
  const onOpenProject = vi.fn();
  render(
    <TrackSearch
      onSelectTrack={onSelectTrack}
      onOpenProject={onOpenProject}
      isLoading={false}
      currentUser="Ada"
      {...props}
    />
  );
  const box = screen.getByRole('textbox', { name: /Search for a song or artist/i });
  return { box, onSelectTrack, onOpenProject };
}

const ask = () => screen.getByRole('button', { name: 'What should I sing?' });
const openPicks = async () => {
  fireEvent.click(ask());
  return screen.findByRole('region', { name: 'Songs to start with' });
};
const type = (box: HTMLElement, text: string) => fireEvent.change(box, { target: { value: text } });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('asking what to sing', () => {
  it('asks the server for nothing until the button is pressed', async () => {
    const requests = mockPicks();
    renderHome();

    expect(ask()).toHaveAttribute('aria-expanded', 'false');
    await act(async () => {});
    expect(requests.picks).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Songs to start with' })).toBeNull();

    await openPicks();
    expect(requests.picks).toEqual(['/api/search/picks?page=0&user=Ada']);
    expect(ask()).toHaveAttribute('aria-expanded', 'true');
  });

  it('lists the songs made here, the songs everybody knows and the chart', async () => {
    mockPicks();
    renderHome();
    const region = await openPicks();

    const ready = await within(region).findByRole('list', { name: 'Ready to sing' });
    const known = within(region).getByRole('list', { name: 'Songs everybody knows' });
    const popular = within(region).getByRole('list', { name: 'Popular now' });
    expect(within(ready).getAllByRole('listitem')).toHaveLength(1);
    expect(within(known).getAllByRole('listitem')).toHaveLength(2);
    expect(within(popular).getAllByRole('listitem')).toHaveLength(1);

    // A song of the library is not told it is in the library; a duet and explicit lyrics are
    expect(within(ready).queryByText('In your library')).toBeNull();
    expect(ready.querySelector('img')).toHaveAttribute('src', '/api/project/yt-halo/cover?size=96');
    expect(within(known).getByText('Duet')).toBeInTheDocument();
    expect(within(popular).getByText('Explicit')).toBeInTheDocument();
    // Each list has a heading, and each song's title is a heading under it
    expect(within(region).getByRole('heading', { level: 3, name: 'Popular now' })).toBeVisible();
    expect(within(popular).getByRole('heading', { level: 4, name: 'Number One' })).toBeVisible();
  });

  it('leaves out a list that has nothing', async () => {
    mockPicks(() => ({ ready: [], standards: [JOLENE], page: 0, pages: 1, popular: [] }));
    renderHome();
    const region = await openPicks();

    await within(region).findByRole('list', { name: 'Songs everybody knows' });
    expect(within(region).queryByText('Ready to sing')).toBeNull();
    expect(within(region).queryByText('Popular now')).toBeNull();
    // One page is all there is
    expect(within(region).queryByRole('button', { name: /Show others/ })).toBeNull();
  });

  it('says so when there is nothing to offer', async () => {
    mockPicks(() => ({ ready: [], standards: [], popular: [] }));
    renderHome();
    const region = await openPicks();

    expect(await within(region).findByRole('status')).toHaveTextContent(
      'No songs to offer just now. Search for one by name.'
    );
  });

  it('puts the lists away on Close and on the button itself', async () => {
    mockPicks();
    const { box } = renderHome();
    const region = await openPicks();

    fireEvent.click(within(region).getByRole('button', { name: 'Close the songs to start with' }));
    expect(screen.queryByRole('region', { name: 'Songs to start with' })).toBeNull();
    expect(box).toHaveFocus();

    await openPicks();
    fireEvent.click(ask());
    expect(screen.queryByRole('region', { name: 'Songs to start with' })).toBeNull();
  });
});

describe('picking a song', () => {
  it('opens a song that was made here', async () => {
    mockPicks();
    const { onOpenProject, onSelectTrack } = renderHome();
    const region = await openPicks();

    fireEvent.click(await within(region).findByRole('button', { name: 'Open: Halo – Beyoncé' }));

    expect(onOpenProject).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'yt-halo', status: 'ready', summary: true })
    );
    expect(onSelectTrack).not.toHaveBeenCalled();
  });

  it('starts a song everybody knows by its link, with the lyrics typed under Advanced', async () => {
    mockPicks();
    const { onSelectTrack } = renderHome();
    fireEvent.click(screen.getByRole('button', { name: /^Advanced options/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Custom lyrics/ }), {
      target: { value: 'Jolene, Jolene' },
    });
    const region = await openPicks();

    fireEvent.click(
      await within(region).findByRole('button', { name: 'Create Karaoke: Jolene – Dolly Parton' })
    );

    expect(onSelectTrack).toHaveBeenCalledWith(JOLENE.url, 'Jolene, Jolene', {
      title: JOLENE.title,
      artist: JOLENE.artist,
    });
  });

  it('opens a song everybody knows that is already in the library', async () => {
    const made = { ...JOLENE, project_id: 'deezer-3', project_status: 'ready' };
    mockPicks(() => ({ ready: [], standards: [made], page: 0, pages: 1, popular: [] }));
    const { onOpenProject } = renderHome();
    const region = await openPicks();

    expect(await within(region).findByText('In your library')).toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', { name: 'Open: Jolene – Dolly Parton' }));

    expect(onOpenProject).toHaveBeenCalledWith(expect.objectContaining({ id: 'deezer-3' }));
  });

  it('searches for a song that is listed by name alone', async () => {
    vi.useFakeTimers();
    const requests = mockPicks(() => ({ standards: [BY_NAME], page: 0, pages: 1 }));
    const { box, onSelectTrack } = renderHome();
    fireEvent.click(ask());
    await act(() => vi.advanceTimersByTimeAsync(10));

    const row = screen.getByRole('button', { name: 'Find it: Africa – Toto' });
    expect(row).toHaveTextContent('Find it');
    // Nothing to hear of a song no catalog was asked about
    expect(screen.queryByRole('button', { name: /preview of Africa/ })).toBeNull();
    fireEvent.click(row);

    expect(box).toHaveValue('Africa Toto');
    expect(box).toHaveFocus();
    expect(onSelectTrack).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Songs to start with' })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 20));
    expect(requests.songs).toEqual(['Africa Toto']);
  });

  it('lets no song be picked while another is starting', async () => {
    mockPicks();
    const { onSelectTrack } = renderHome({ isLoading: true });
    const region = await openPicks();

    const button = await within(region).findByRole('button', {
      name: 'Create Karaoke: Jolene – Dolly Parton',
    });
    expect(button).toBeDisabled();
    fireEvent.click(button.closest('li')!);
    expect(onSelectTrack).not.toHaveBeenCalled();
  });
});

describe('other songs', () => {
  it('asks for the next page, keeps the songs on screen meanwhile, and starts over at the end', async () => {
    let release: (lists: SongPicksResponse) => void = () => {};
    const requests = mockPicks((page) => {
      if (page === 0) return { ...LISTS, pages: 2 };
      return new Promise<SongPicksResponse>((resolve) => {
        release = resolve;
      });
    });
    renderHome();
    const region = await openPicks();
    const others = await within(region).findByRole('button', { name: /^Show others/ });

    fireEvent.click(others);
    await waitFor(() => expect(requests.picks).toHaveLength(2));
    expect(requests.picks[1]).toBe('/api/search/picks?page=1&user=Ada');
    expect(within(region).getByText('Jolene')).toBeInTheDocument();
    expect(within(region).getByRole('status')).toHaveTextContent('Finding other songs…');
    expect(others).toBeDisabled();

    await act(async () => release({ standards: [PIANO_MAN], page: 1, pages: 2, popular: [HIT] }));
    expect(await within(region).findByText('Piano Man')).toBeInTheDocument();
    expect(within(region).queryByText('Jolene')).toBeNull();

    fireEvent.click(others);
    await waitFor(() => expect(requests.picks).toHaveLength(3));
    expect(requests.picks[2]).toBe('/api/search/picks?page=0&user=Ada');
  });

  it('says when the songs did not arrive and asks again on Try again', async () => {
    let fail = true;
    const requests = mockPicks(() => (fail ? new Response('{}', { status: 500 }) : LISTS));
    renderHome();
    const region = await openPicks();

    const retry = await within(region).findByRole('button', { name: /^Try again/ });
    expect(within(region).getByRole('status')).toHaveTextContent('The songs did not arrive.');

    fail = false;
    fireEvent.click(retry);
    expect(await within(region).findByText('Jolene')).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: /^Try again/ })).toBeNull();
    expect(requests.picks).toHaveLength(2);
  });

  it('shows the lists again without asking while they are a few minutes old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const requests = mockPicks();
    renderHome();
    const region = await openPicks();
    await within(region).findByText('Jolene');

    fireEvent.click(ask());
    vi.setSystemTime(Date.now() + PICKS_FRESH_MS - 1000);
    fireEvent.click(ask());
    expect(screen.getByText('Jolene')).toBeInTheDocument();
    expect(requests.picks).toHaveLength(1);

    // Older than that, their preview links may have stopped working
    fireEvent.click(ask());
    vi.setSystemTime(Date.now() + PICKS_FRESH_MS);
    fireEvent.click(ask());
    await waitFor(() => expect(requests.picks).toHaveLength(2));
  });
});

describe('beside the search', () => {
  it('puts the lists away when words are typed, and offers them again for an empty box', async () => {
    mockPicks();
    const { box } = renderHome();
    await openPicks();

    type(box, 'w');
    expect(screen.queryByRole('region', { name: 'Songs to start with' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'What should I sing?' })).toBeNull();

    type(box, '');
    expect(ask()).toHaveAttribute('aria-expanded', 'false');
  });

  it('is not offered for an audio file of your own', () => {
    mockPicks();
    renderHome();

    fireEvent.click(screen.getByRole('button', { name: 'Local Audio File' }));

    expect(screen.queryByRole('button', { name: 'What should I sing?' })).toBeNull();
  });

  it('moves from the box into the songs with the arrow keys, and back out with Escape', async () => {
    mockPicks();
    const { box } = renderHome();
    const region = await openPicks();
    const first = await within(region).findByRole('button', { name: 'Open: Halo – Beyoncé' });
    const second = within(region).getByRole('button', {
      name: 'Create Karaoke: Jolene – Dolly Parton',
    });

    box.focus();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'ArrowUp' });
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(box).toHaveFocus();

    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Songs to start with' })).toBeNull();
  });

  it('plays one preview at a time and stops it when the lists are put away', async () => {
    const players: HTMLAudioElement[] = [];
    const RealAudio = window.Audio;
    vi.spyOn(window, 'Audio').mockImplementation(() => {
      const player = new RealAudio();
      players.push(player);
      return player;
    });
    mockPicks();
    renderHome();
    const region = await openPicks();

    const play = await within(region).findByRole('button', {
      name: 'Play a preview of Jolene – Dolly Parton',
    });
    fireEvent.click(play);
    expect(players).toHaveLength(1);
    expect(players[0].src).toBe(JOLENE.preview);
    expect(
      within(region).getByRole('button', { name: 'Stop the preview of Jolene – Dolly Parton' })
    ).toHaveAttribute('aria-pressed', 'true');

    const pause = vi.spyOn(players[0], 'pause');
    fireEvent.click(within(region).getByRole('button', { name: 'Close the songs to start with' }));
    expect(pause).toHaveBeenCalled();
    expect(players[0].getAttribute('src')).toBeNull();
  });
});

describe('each song once', () => {
  it('leaves a song that is ready here out of the lists under it, and a chart song that is a standard to the standards', () => {
    const alsoMade = { ...SHALLOW, project_id: 'yt-halo', project_status: 'ready' };

    const lists = arrangePicks({
      ready: [MADE_HERE],
      standards: [JOLENE, alsoMade],
      popular: [JOLENE, HIT],
    });

    expect(lists.ready.map((song) => song.id)).toEqual(['yt-halo']);
    expect(lists.standards.map((song) => song.id)).toEqual(['deezer-3']);
    expect(lists.popular.map((song) => song.id)).toEqual(['deezer-9']);
  });

  it('takes an answer that is missing a list as an empty one', () => {
    expect(arrangePicks({})).toEqual({ ready: [], standards: [], popular: [] });
  });
});
