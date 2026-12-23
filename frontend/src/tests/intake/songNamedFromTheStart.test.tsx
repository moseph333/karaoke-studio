/**
 * A song has its name from the moment it is asked for. A song picked from a list is known
 * by its title and artist, which used to be dropped: the start carried only the link, and
 * the waiting screen had no name to show until the download ended.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ToastProvider } from '../../hooks/useToast';
import { useTrackIntake } from '../../hooks/useTrackIntake';
import type { ProjectState } from '../../types';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const LINK = 'https://www.deezer.com/track/3135556';

function intake() {
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      if (input.toString().includes('/api/process')) {
        sent.push(JSON.parse(String(init?.body)));
        return json({ project_id: 'deezer-3135556' });
      }
      return json({});
    }
  );
  const setProject = vi.fn();
  const { result } = renderHook(() => useTrackIntake({ currentUser: 'Friend', setProject }), {
    wrapper: ToastProvider,
  });
  const shown = (): ProjectState => setProject.mock.calls[setProject.mock.calls.length - 1][0];
  return { result, sent, shown };
}

describe('a song named from the start', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('sends the picked title and artist with the start', async () => {
    const { result, sent } = intake();

    await act(() =>
      result.current.handleSelectTrack(LINK, undefined, undefined, {
        title: ' Harder, Better, Faster, Stronger ',
        artist: 'Daft Punk',
      })
    );

    expect(sent[0]).toMatchObject({
      url_or_id: LINK,
      title: 'Harder, Better, Faster, Stronger',
      artist: 'Daft Punk',
    });
  });

  it('shows the name on the waiting screen before the server is asked again', async () => {
    const { result, shown } = intake();

    await act(() =>
      result.current.handleSelectTrack(LINK, undefined, undefined, {
        title: 'One More Time',
        artist: 'Daft Punk',
      })
    );

    expect(shown()).toMatchObject({
      status: 'queued',
      title: 'One More Time',
      artist: 'Daft Punk',
    });
  });

  it('keeps the name of a song started again, without sending it', async () => {
    const { result, sent, shown } = intake();

    await act(() =>
      result.current.handleSelectTrack(LINK, undefined, {
        created_by: 'Friend',
        title: 'Around the World',
        artist: 'Daft Punk',
      })
    );

    expect(shown()).toMatchObject({ title: 'Around the World', artist: 'Daft Punk' });
    // The server kept the name with the failed song
    expect(sent[0]).toMatchObject({ retry: true });
    expect(sent[0]).not.toHaveProperty('title');
  });

  it('sends no name for a pasted link, which has none yet', async () => {
    const { result, sent, shown } = intake();

    await act(() => result.current.handleSelectTrack('https://youtu.be/dQw4w9WgXcQ'));

    expect(sent[0]).not.toHaveProperty('title');
    expect(sent[0]).not.toHaveProperty('artist');
    expect(shown().title).toBeUndefined();
  });
});
