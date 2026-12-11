/**
 * The confirm of a picked song on a guest's page ("You picked … Sign up as …"). It takes
 * the place of the list the song was picked from, which may have been scrolled a long way
 * down: the page brings it into view and puts the focus on what it says.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JoinApp } from '../../components/join/JoinApp';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const LINE = {
  title: 'Friday at Sluggos',
  theme: '',
  open: true,
  held: true,
  host_on: true,
  now: null,
  waiting: [],
  pending: [],
  limit: 3,
  first_timers: false,
};

const SONGS = Array.from({ length: 30 }, (_, index) => ({
  id: `song${index + 1}`,
  title: `Song number ${index + 1}`,
  artist: 'The Midnight Static',
  duration: 62,
}));

let scrolled: Element[] = [];
const scrollIntoView = HTMLElement.prototype.scrollIntoView;

beforeEach(() => {
  scrolled = [];
  // jsdom lays nothing out and scrolls nothing: this one notes what was asked for
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(this);
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/show/line')) return json(LINE);
      if (url === '/api/show/songs') return json({ songs: SONGS });
      return json({});
    })
  );
});

afterEach(() => {
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  vi.unstubAllGlobals();
});

async function openOnTheVenuesSongs(name: string) {
  const typing = userEvent.setup();
  render(<JoinApp code="K7Q2M9XD" />);
  await screen.findByRole('heading', { level: 1, name: 'Friday at Sluggos' });
  if (name) await typing.type(screen.getByRole('textbox', { name: 'Your name' }), name);
  await typing.click(screen.getByRole('tab', { name: 'The venue’s songs' }));
  await screen.findByRole('button', { name: 'Pick the song Song number 30' });
  return typing;
}

describe('the confirm of a picked song', () => {
  it('is brought into view, with the focus on what was picked', async () => {
    const typing = await openOnTheVenuesSongs('Dana');

    await typing.click(screen.getByRole('button', { name: 'Pick the song Song number 30' }));

    const confirm = screen.getByTestId('join-picked');
    expect(scrolled).toContain(confirm);
    const says = within(confirm).getByText('Song number 30').closest('p');
    expect(says).toHaveFocus();
    expect(says).toHaveTextContent('You picked Song number 30');
    // One Tab from there is the button that signs up
    await typing.tab();
    expect(screen.getByRole('button', { name: 'Sign up as Dana' })).toHaveFocus();
  });

  it('is brought into view with the focus on the name it asks for', async () => {
    const typing = await openOnTheVenuesSongs('');

    await typing.click(screen.getByRole('button', { name: 'Pick the song Song number 30' }));

    const confirm = screen.getByTestId('join-picked');
    expect(scrolled).toContain(confirm);
    expect(within(confirm).getByRole('textbox', { name: 'Your name' })).toHaveFocus();
  });
});
