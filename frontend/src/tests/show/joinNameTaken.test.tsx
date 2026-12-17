/**
 * A guest signs up under a name somebody else is singing under tonight: the venue answers
 * with the name, and the phone asks whether that is them. "That’s me" sends the same
 * sign-up again with `same: true`; "Change my name" goes back to the name field.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp } from '../../components/join/JoinApp';

const CODE = 'K7Q2M9XD';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const LINE = {
  title: 'Friday at Sluggos',
  theme: '',
  open: true,
  held: true,
  host_on: true,
  now: null,
  waiting: [],
  pending: [] as Array<{ id: string; singer: string; title: string }>,
  limit: 3,
  first_timers: false,
};

const question = (name: string) =>
  `${name} is already singing tonight, signed up from another phone or by the host. Is that you?`;

/** A venue where Chris is taken, unless the phone says it is the same or the name is free. */
function venue() {
  const state = {
    line: { ...LINE, pending: [] as Array<{ id: string; singer: string; title: string }> },
    asked: [] as Array<Record<string, unknown>>,
    /** Names that sign up without a question. */
    free: new Set<string>(),
    /** Names taken, answered with the question. */
    taken: new Set<string>(['Chris', 'Chris B']),
    /** What a `same: true` try is answered with, in place of success. */
    sameRefused: null as string | null,
    /** Holds the answer to a `same: true` try until released. */
    hold: null as Promise<void> | null,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInit | RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/show/line')) return json(state.line);
      if (url === '/api/show/songs') {
        return json({
          songs: [
            { id: 'song1', title: 'Neon Skyline', artist: 'The Midnight Static', duration: 62 },
          ],
        });
      }
      if (url === '/api/show/signups') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        state.asked.push(body);
        const singer = String(body.singer);
        if (body.same === true) {
          if (state.hold) await state.hold;
          if (state.sameRefused) return json({ detail: state.sameRefused }, 409);
        } else if (state.taken.has(singer) && !state.free.has(singer)) {
          return json(
            {
              detail: `Somebody else is already singing as ${singer} tonight. Add something to your name, like an initial, so the host can tell you apart.`,
              name_taken: singer,
            },
            409
          );
        }
        const source = body.source as { title: string };
        state.line.pending.push({ id: 'g1', singer, title: source.title });
        return json({ signup: { id: 'g1' }, line: state.line });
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

/** Types a name, picks the song and presses the sign-up button. */
async function signUpAs(typing: ReturnType<typeof user>, name: string) {
  render(<JoinApp code={CODE} />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
  await typing.type(screen.getByRole('textbox', { name: 'Your name' }), name);
  await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
  await typing.click(await screen.findByRole('button', { name: 'Pick the song Neon Skyline' }));
  await typing.click(screen.getByRole('button', { name: `Sign up as ${name}` }));
}

describe('a name somebody else is singing under', () => {
  it('asks whether the Chris already singing is them, and says it aloud', async () => {
    venue();
    const typing = user();
    await signUpAs(typing, 'Chris');

    const asked = await screen.findByTestId('join-name-taken');
    expect(asked).toHaveTextContent(question('Chris'));
    // Said once in the question and once through the page's live region
    expect(screen.getAllByText(question('Chris'))).toHaveLength(2);
    expect(screen.queryByText(/Somebody else is already singing as/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('“That’s me” sends the same sign-up again with same: true', async () => {
    const state = venue();
    const typing = user();
    await signUpAs(typing, 'Chris');
    await typing.click(await screen.findByRole('button', { name: 'That’s me' }));

    expect(await screen.findByRole('heading', { name: 'You are signed up' })).toBeInTheDocument();
    expect(state.asked).toHaveLength(2);
    expect(state.asked[1]).toEqual({ ...state.asked[0], same: true });
    expect(state.asked[0]).not.toHaveProperty('same');
    expect(screen.queryByTestId('join-name-taken')).not.toBeInTheDocument();
  });

  it('“Change my name” puts the focus in the name field with the hint, keeping the song', async () => {
    const state = venue();
    const typing = user();
    await signUpAs(typing, 'Chris');
    await typing.click(await screen.findByRole('button', { name: 'Change my name' }));

    const field = screen.getByRole('textbox', { name: 'Your name' });
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByText('Add something to your name, like an initial: Chris B.')).toBeVisible();
    expect(screen.queryByTestId('join-name-taken')).not.toBeInTheDocument();
    expect(screen.getByTestId('join-picked')).toHaveTextContent('Neon Skyline');

    state.free.add('Chris B');
    await typing.type(field, ' B');
    await typing.click(screen.getByRole('button', { name: 'Sign up as Chris B' }));

    expect(await screen.findByRole('heading', { name: 'You are signed up' })).toBeInTheDocument();
    expect(state.asked[1]).toMatchObject({ singer: 'Chris B' });
    expect(state.asked[1]).not.toHaveProperty('same');
    expect(screen.queryByText('Add something to your name, like an initial: Chris B.')).toBeNull();
  });

  it('asks again when the new name is taken too', async () => {
    venue();
    const typing = user();
    await signUpAs(typing, 'Chris');
    await typing.click(await screen.findByRole('button', { name: 'Change my name' }));
    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), ' B');
    await typing.click(screen.getByRole('button', { name: 'Sign up as Chris B' }));

    const asked = await screen.findByTestId('join-name-taken');
    expect(asked).toHaveTextContent(question('Chris B'));
  });

  it('shows the ordinary refusal when “That’s me” is refused for another reason', async () => {
    const state = venue();
    state.sameRefused = 'This phone has as many songs waiting as one phone can have.';
    const typing = user();
    await signUpAs(typing, 'Chris');
    await typing.click(await screen.findByRole('button', { name: 'That’s me' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(state.sameRefused);
    expect(screen.queryByTestId('join-name-taken')).not.toBeInTheDocument();
  });

  it('ignores a second press while the answer is on its way', async () => {
    const state = venue();
    let release = () => {};
    state.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const typing = user();
    await signUpAs(typing, 'Chris');
    const me = await screen.findByRole('button', { name: 'That’s me' });
    await typing.click(me);
    await typing.click(me);
    expect(me).toHaveAttribute('aria-disabled', 'true');
    release();

    await screen.findByRole('heading', { name: 'You are signed up' });
    expect(state.asked).toHaveLength(2);
  });
  it('words the hint from the name the guest typed, not the night’s spelling', async () => {
    const state = venue();
    state.taken.add('chris');
    state.taken.delete('Chris');
    // The host's "chris" is taken: the question names it, the hint the guest's own "Chris"
    const typing = user();
    render(<JoinApp code={CODE} />);
    await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), 'chris');
    await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
    await typing.click(await screen.findByRole('button', { name: 'Pick the song Neon Skyline' }));
    await typing.click(screen.getByRole('button', { name: 'Sign up as chris' }));
    await typing.click(await screen.findByRole('button', { name: 'Change my name' }));
    expect(screen.getByText('Add something to your name, like an initial: chris B.')).toBeVisible();
  });

  it('says the changed name is taken too, without adding another initial', async () => {
    venue();
    const typing = user();
    await signUpAs(typing, 'Chris');
    await typing.click(await screen.findByRole('button', { name: 'Change my name' }));
    await typing.type(screen.getByRole('textbox', { name: 'Your name' }), ' B');
    await typing.click(screen.getByRole('button', { name: 'Sign up as Chris B' }));
    await typing.click(await screen.findByRole('button', { name: 'Change my name' }));

    expect(
      screen.getByText('Chris B is taken too. Add something else to your name.')
    ).toBeVisible();
    expect(screen.queryByText(/Chris B B/)).toBeNull();
  });

  it('makes “That’s me” the one yellow action while the question is up', async () => {
    venue();
    const typing = user();
    await signUpAs(typing, 'Chris');
    const me = await screen.findByRole('button', { name: 'That’s me' });

    expect(me.className).toContain('bg-theme-accent');
    expect(screen.getByRole('button', { name: 'Sign up as Chris' }).className).not.toContain(
      'bg-theme-accent'
    );
    expect(screen.getByTestId('join-name-taken').className).not.toMatch(/(^| )border-(t|y)( |$)/);
  });

  it('takes the question away when the guest picks another song', async () => {
    venue();
    const typing = user();
    await signUpAs(typing, 'Chris');
    await screen.findByTestId('join-name-taken');
    await typing.click(screen.getByRole('button', { name: 'Pick another' }));

    expect(screen.queryByTestId('join-name-taken')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'That’s me' })).not.toBeInTheDocument();
  });

  it('brings the question into view and puts the focus on it', async () => {
    venue();
    const scrolled = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrolled;
    const typing = user();
    await signUpAs(typing, 'Chris');
    const asked = await screen.findByTestId('join-name-taken');

    await waitFor(() => expect(asked).toHaveFocus());
    expect(asked).toHaveAttribute('tabindex', '-1');
    expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' });
  });
});
