/**
 * What a guest's page says aloud, and where it leaves the keyboard. One live region is on
 * the page from the start (`join-said`): what a search found, that a sign-up went through,
 * a song taken back or changed, and "You are next" are written into it, since a status
 * that arrives together with its words is often not read out. A press that takes its own
 * button away puts the focus on what it led to.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp, LINE_POLL_MS } from '../../components/join/JoinApp';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

interface Entry {
  singer: string;
  title: string;
  yours: boolean;
  id?: string;
}

function venue() {
  const state = {
    line: {
      title: 'Friday at Sluggos',
      theme: '',
      open: true,
      held: true,
      host_on: true,
      now: { singer: 'Ana', title: 'Halo' } as { singer: string; title: string } | null,
      waiting: [{ singer: 'Bo', title: 'Jolene', yours: false }] as Entry[],
      pending: [] as Array<{ id: string; singer: string; title: string }>,
      limit: 3,
      first_timers: false,
    },
    videos: 1,
    blocked: [] as Array<{ kind: string; words: string }>,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.startsWith('/api/show/line')) return json(state.line);
      if (url === '/api/show/search') {
        return json({
          results: Array.from({ length: state.videos }, (_, index) => ({
            id: `dQw4w9WgXc${index}`,
            title: `Dancing Queen (Karaoke ${index + 1})`,
            artist: 'Zoom Karaoke',
            duration: 231,
            thumbnail: null,
            views: 100,
            karaoke: true,
            notes: [],
          })),
          blocked: state.blocked,
        });
      }
      if (url === '/api/show/songs') {
        return json({
          songs: [
            { id: 'song1', title: 'Neon Skyline', artist: 'The Midnight Static', duration: 62 },
            { id: 'song2', title: 'Harbor Lights', artist: 'Coastline Echo', duration: 62 },
          ],
        });
      }
      if (url === '/api/show/signups') {
        const source = body.source as { title: string };
        state.line.pending.push({ id: 'g1', singer: String(body.singer), title: source.title });
        return json({ signup: { id: 'g1' }, line: state.line });
      }
      if (url.startsWith('/api/show/signups/') && init?.method === 'DELETE') {
        state.line.pending = [];
        return json({ line: state.line });
      }
      if (url.startsWith('/api/show/signups/') && init?.method === 'PUT') {
        const source = body.source as { title: string };
        state.line.pending = state.line.pending.map((entry) => ({ ...entry, title: source.title }));
        return json({ line: state.line });
      }
      return json({});
    })
  );
  return state;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const said = () => screen.getByTestId('join-said');
const nextLook = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(LINE_POLL_MS + 50);
  });

async function open(name = 'Dana') {
  const typing = user();
  render(<JoinApp code="K7Q2M9XD" />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
  if (name) await typing.type(screen.getByRole('textbox', { name: 'Your name' }), name);
  return typing;
}

async function signUpFor(typing: ReturnType<typeof user>, song: string) {
  await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
  await typing.click(await screen.findByRole('button', { name: `Pick the song ${song}` }));
  await typing.click(screen.getByRole('button', { name: 'Sign up as Dana' }));
  await screen.findByRole('heading', { name: 'You are signed up' });
}

describe('what a guest’s page says aloud', () => {
  it('has one polite live region from the start, with nothing in it', async () => {
    venue();
    await open();

    expect(said()).toHaveAttribute('role', 'status');
    expect(said()).toHaveAttribute('aria-live', 'polite');
    expect(said()).toBeEmptyDOMElement();
    expect(screen.getAllByRole('status')).toEqual([said()]);
  });

  it('says how many videos a search found', async () => {
    const state = venue();
    state.videos = 3;
    const typing = await open();

    await typing.type(screen.getByRole('textbox', { name: 'Song or artist' }), 'dancing queen');
    await typing.click(screen.getByRole('button', { name: 'Search' }));

    await vi.waitFor(() =>
      expect(said()).toHaveTextContent('3 karaoke videos found for “dancing queen”.')
    );
    // The button that was pressed is still there, and still has the focus
    expect(screen.getByRole('button', { name: 'Search' })).toHaveFocus();
  });

  it('says one video of one, that none was found, and what the venue does not take', async () => {
    const state = venue();
    const typing = await open();
    const words = screen.getByRole('textbox', { name: 'Song or artist' });

    await typing.type(words, 'one');
    await typing.click(screen.getByRole('button', { name: 'Search' }));
    await vi.waitFor(() => expect(said()).toHaveTextContent('1 karaoke video found for “one”.'));

    state.videos = 0;
    await typing.clear(words);
    await typing.type(words, 'nothing');
    await typing.click(screen.getByRole('button', { name: 'Search' }));
    await vi.waitFor(() =>
      expect(said()).toHaveTextContent('No karaoke video was found for “nothing”.')
    );

    state.blocked = [{ kind: 'artist', words: 'nickelback' }];
    await typing.clear(words);
    await typing.type(words, 'rockstar');
    await typing.click(screen.getByRole('button', { name: 'Search' }));
    await vi.waitFor(() => expect(said()).toHaveTextContent(/nickelback.* Pick another song\./));
    // The line on the page is not a second live region saying the same
    expect(screen.getByTestId('join-not-taken')).not.toHaveAttribute('role');
  });

  it('says a sign-up went through, and puts the focus on “You are signed up”', async () => {
    venue();
    const typing = await open();

    await signUpFor(typing, 'Neon Skyline');

    expect(said()).toHaveTextContent(
      'You are signed up for “Neon Skyline”. Now tell the host, who adds you to the line.'
    );
    expect(screen.getByRole('heading', { name: 'You are signed up' })).toHaveFocus();
  });

  it('says so where sign-ups join the line by themselves', async () => {
    const state = venue();
    state.line.held = false;
    const typing = await open();

    await signUpFor(typing, 'Neon Skyline');

    expect(said()).toHaveTextContent(
      'You are signed up for “Neon Skyline”. You will be in the line in a moment.'
    );
  });

  it('says a song was taken back, with the focus on those words', async () => {
    venue();
    const typing = await open();
    await signUpFor(typing, 'Neon Skyline');

    await typing.click(screen.getByRole('button', { name: 'Take back: Neon Skyline' }));
    await typing.click(screen.getByRole('button', { name: 'Yes, take it back' }));

    const note = await screen.findByTestId('join-took-back');
    expect(note).toHaveTextContent('You took “Neon Skyline” back.');
    expect(note).toHaveFocus();
    expect(said()).toHaveTextContent('You took “Neon Skyline” back.');
  });

  it('says a song was changed, with the focus on those words', async () => {
    venue();
    const typing = await open();
    await signUpFor(typing, 'Neon Skyline');

    await typing.click(screen.getByRole('button', { name: 'Change song: Neon Skyline' }));
    await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
    await typing.click(await screen.findByRole('button', { name: 'Pick the song Harbor Lights' }));
    await typing.click(screen.getByRole('button', { name: 'Change to this song' }));

    const note = await screen.findByTestId('join-changed');
    expect(note).toHaveFocus();
    expect(said()).toHaveTextContent(
      'You changed your song to “Harbor Lights”. You keep your place.'
    );
  });

  it('goes back to the song’s heading from “Pick another” and “Keep my song”', async () => {
    venue();
    const typing = await open();
    await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
    await typing.click(await screen.findByRole('button', { name: 'Pick the song Neon Skyline' }));

    await typing.click(screen.getByRole('button', { name: 'Pick another' }));
    expect(screen.getByRole('heading', { name: 'Your song' })).toHaveFocus();

    await signUpFor(typing, 'Neon Skyline');
    await typing.click(screen.getByRole('button', { name: 'Change song: Neon Skyline' }));
    await typing.click(screen.getByRole('button', { name: 'Keep my song' }));
    expect(screen.getByRole('heading', { name: 'Another song' })).toHaveFocus();
  });
});

describe('a guest’s turn, said aloud', () => {
  const mine = { singer: 'Dana', title: 'Dancing Queen', yours: true, id: 'g1' };

  it('says “You are next”, and then “You are up”, each once', async () => {
    const state = venue();
    state.line.waiting = [{ singer: 'Bo', title: 'Jolene', yours: false }, mine];
    await open('');
    expect(said()).toBeEmptyDOMElement();

    state.line.waiting = [mine];
    await nextLook();
    expect(said()).toHaveTextContent('You are next. Get ready: you sing after Ana.');
    // What the page shows of it is not a second live region
    const shown = screen.getByTestId('join-your-turn');
    expect(shown).not.toHaveAttribute('role', 'status');
    expect(within(shown).getByText('You are next')).toBeInTheDocument();

    // The song before theirs is over: the night is in full swing
    state.line.now = null;
    (state.line as { moving?: boolean }).moving = true;
    await nextLook();
    expect(said()).toHaveTextContent(
      'You are up. Nobody is on and your song is the next one. Head for the stage.'
    );
  });

  it('leaves what a search found in place while the turn has not changed', async () => {
    const state = venue();
    state.line.waiting = [mine];
    const typing = await open('');
    // The turn is said once the line's answer has reached JoinYourTurn, which can be a moment
    // after the heading shows on a slow machine
    await vi.waitFor(() => expect(said()).toHaveTextContent('You are next.'));

    await typing.type(screen.getByRole('textbox', { name: 'Song or artist' }), 'dancing queen');
    await typing.click(screen.getByRole('button', { name: 'Search' }));
    await vi.waitFor(() => expect(said()).toHaveTextContent('1 karaoke video found'));

    await nextLook();
    expect(said()).toHaveTextContent('1 karaoke video found');
  });
});
