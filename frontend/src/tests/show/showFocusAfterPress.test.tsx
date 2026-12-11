/**
 * Where the keyboard is after a press that takes its own button away. Starting a song,
 * ending it, taking a singer off the queue: each used to leave the focus on nothing, so the
 * next Tab began at the top of the page and a screen reader said nothing of what happened.
 * The focus now goes to what took the button's place.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { ToastProvider } from '../../hooks/useToast';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue } from '../../utils/showQueue';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
import { startSongsAtOnce } from '../helpers/showCountIn';

const entry = (id: string, singer: string, title: string): ShowQueue[number] => ({
  id,
  singer,
  status: 'waiting',
  source: { kind: 'youtube', videoId: 'a3vO3thiYV4', title, artist: 'Zoom Karaoke', duration: 200 },
});

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  startSongsAtOnce();
  installFakeYouTube();
  localStorage.setItem(
    SHOW_QUEUE_STORAGE_KEY,
    JSON.stringify([
      entry('e1', 'Alex', 'Dancing Queen'),
      entry('e2', 'Bo', 'Waterloo'),
      entry('e3', 'Cy', 'Fernando'),
    ])
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith('/api/show/videos/')
        ? json({ embeddable: true, status: 'none', progress: 0, url: null, downloads: true })
        : json({})
    )
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  removeFakeYouTube();
});

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>
  );
  return within(view.container);
}

/** A press as a keyboard makes it: the button has the focus when it is pressed. */
async function press(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
  await act(async () => {});
}

describe('the keyboard’s place on the host screen', () => {
  it('goes to Now singing when a song is started, and to who is up when it is over', async () => {
    const host = openHost();

    await press(host.getByRole('button', { name: 'Start the song' }));

    expect(document.activeElement).toBe(host.getByRole('heading', { name: 'Now singing' }));

    await press(host.getByRole('button', { name: 'Song is over' }));

    expect(document.activeElement).toBe(host.getByRole('heading', { name: 'Up next' }));
  });

  it('goes to who is up when a song is skipped', async () => {
    const host = openHost();
    await press(host.getByRole('button', { name: 'Start the song' }));

    await press(host.getByRole('button', { name: 'Skip' }));

    expect(document.activeElement).toBe(host.getByRole('heading', { name: 'Up next' }));
  });

  it('stays in the queue, on the singer who moved up, when one is taken off', async () => {
    const host = openHost();
    const rows = () => host.getAllByTestId('show-queue-row');

    await press(within(rows()[1]).getByRole('button', { name: /^Take .* off the queue/ }));

    expect(rows().map((row) => row.textContent)).toEqual([
      expect.stringContaining('Alex'),
      expect.stringContaining('Cy'),
    ]);
    expect(document.activeElement).toBe(rows()[1]);
  });

  it('goes to the last singer left when the one at the end is taken off', async () => {
    const host = openHost();
    const rows = () => host.getAllByTestId('show-queue-row');

    await press(within(rows()[2]).getByRole('button', { name: /^Take .* off the queue/ }));

    expect(rows()).toHaveLength(2);
    expect(document.activeElement).toBe(rows()[1]);
  });

  it('goes to the queue’s heading when nobody is left in it', async () => {
    const host = openHost();
    const first = () => host.queryAllByTestId('show-queue-row')[0];

    await press(within(first()).getByRole('button', { name: /^Take .* off the queue/ }));
    await press(within(first()).getByRole('button', { name: /^Take .* off the queue/ }));
    await press(within(first()).getByRole('button', { name: /^Take .* off the queue/ }));

    expect(host.queryAllByTestId('show-queue-row')).toHaveLength(0);
    expect(document.activeElement).toBe(document.getElementById('show-queue-heading'));
  });

  it('leaves the focus alone when the pressed control is still there', async () => {
    const host = openHost();
    const turns = host.getByRole('switch', { name: /Take turns/ });

    await press(turns);

    expect(document.activeElement).toBe(turns);
  });
});
