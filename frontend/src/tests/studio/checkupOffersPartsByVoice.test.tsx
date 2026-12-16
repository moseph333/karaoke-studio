/**
 * A new song is never given duet parts by itself. When its vocals sounded like two voices,
 * the song check-up says so, and its button opens Duet parts on By Voice with the split the
 * server heard, to look over before it is applied.
 */
import { loadDeferredScreens } from '../../deferredScreens';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ToastProvider } from '../../hooks/useToast';

const summary = {
  id: 'song1',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  status: 'ready',
  created_by: 'Friend',
  summary: true,
};
const lines = [1, 2, 3, 4].map((id) => ({
  id,
  text: `Line ${id}`,
  start_time: id * 4,
  end_time: id * 4 + 3,
  words: [],
  singer: 'singer1',
}));
const fullSong = {
  ...summary,
  summary: undefined,
  progress: 100,
  master_audio_url: '/static/output/song1.mp3',
  semitones: 0,
  guide_volume: 0,
  lines,
  voice_parts: { detected: true, confidence: 0.7, lines_singer2: 1, reason: '', applied: false },
};
const heard = {
  detected: true,
  confidence: 0.7,
  lines_singer2: 1,
  reason: '11 semitones apart',
  parts: lines.map(({ id }) => ({ id, singer: id === 4 ? 'singer2' : 'singer1' })),
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

beforeAll(() => loadDeferredScreens());

describe('a song whose vocals sounded like two voices', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url.includes('/api/projects')) return json({ song1: summary });
      if (url.endsWith('/api/project/song1/voice-parts')) return json(heard);
      if (url.endsWith('/api/project/song1')) return json(fullSong);
      return json({});
    });
  });

  it('is offered its parts in the check-up, which opens Duet parts on By Voice', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );
    await user.click(await screen.findByRole('button', { name: 'Neon Skyline' }));
    await screen.findByRole('heading', { level: 1, name: 'Neon Skyline' });

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await user.click(await screen.findByRole('option', { name: /Song check-up/ }));
    const checkup = await screen.findByRole('dialog', { name: 'Song check-up' });
    expect(within(checkup).getByText('Two voices seem to take turns in this song')).toBeVisible();

    await user.click(within(checkup).getByRole('button', { name: 'Assign parts by voice' }));

    const duet = await screen.findByRole('dialog', { name: 'Duet parts' });
    expect(within(duet).getByRole('tab', { name: /By Voice/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(await within(duet).findByTestId('duet-voice-status')).toHaveTextContent(
      'Two voices found'
    );
    expect(within(duet).getByTestId('duet-preview-summary')).toHaveTextContent('Singer 21 (25%)');

    // Opening on By Voice does not hold the dialog there
    await user.click(within(duet).getByRole('tab', { name: 'Alternating' }));
    expect(within(duet).getByRole('tab', { name: 'Alternating' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });
});
