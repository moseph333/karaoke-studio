/**
 * Renaming a waiting singer while a song is on: the keys typed in the rename field are the
 * field's. Space types a space and does not pause the room's song; Enter saves and starts
 * nobody; the name changes on the queue's row.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowScreen } from '../../components/show/ShowScreen';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { ToastProvider } from '../../hooks/useToast';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue } from '../../utils/showQueue';
import { YT_STATE } from '../../utils/youtube';
import { FakeYouTubePlayer, installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';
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
    JSON.stringify([entry('e1', 'Alex', 'Dancing Queen'), entry('e2', 'Chris', 'Waterloo')])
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

describe('renaming while a song is on', () => {
  it('types a space without pausing the song, and Enter saves without starting anybody', async () => {
    const user = userEvent.setup();
    render(<StageWindow />, {
      container: document.body.appendChild(document.createElement('div')),
    });
    const view = render(
      <ToastProvider>
        <ShowScreen />
      </ToastProvider>,
      { container: document.body.appendChild(document.createElement('div')) }
    );
    const host = within(view.container);

    fireEvent.click(host.getByRole('button', { name: 'Start the song' }));
    await act(async () => {});
    const player = FakeYouTubePlayer.current!;
    act(() => player.setState(YT_STATE.playing, 30));
    const pause = vi.spyOn(player, 'pauseVideo');

    // Alex is on; Chris waits
    await user.click(host.getByRole('button', { name: 'Rename Chris' }));
    const field = host.getByRole('textbox', { name: 'New name for Chris' });
    expect(field).toHaveFocus();
    await user.type(field, ' B');
    expect(field).toHaveValue('Chris B');
    expect(pause).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');

    expect(host.queryByTestId('show-rename')).toBeNull();
    const rows = host.queryAllByTestId('show-queue-row').map((row) => row.textContent ?? '');
    expect(rows.join()).toContain('Chris B');
    expect(screen.queryByText('Alex')).not.toBeNull();
    expect(pause).not.toHaveBeenCalled();
    // Alex is still the one on stage: nobody else was started
    expect(host.getAllByTestId('show-queue-row')).toHaveLength(1);
  });
});
