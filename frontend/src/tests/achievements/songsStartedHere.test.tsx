/**
 * Which songs this browser started. Under the default nickname that is all that tells a
 * song somebody made from one they found in the library, so each way of starting a song
 * notes it, and starting somebody else's failed song again does not.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ToastProvider } from '../../hooks/useToast';
import { useTrackIntake } from '../../hooks/useTrackIntake';
import { SONGS_STARTED_KEY } from '../../utils/achievementLog';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const started = (): string[] => JSON.parse(localStorage.getItem(SONGS_STARTED_KEY) ?? '[]');

function intake() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    const url = input.toString();
    if (url.includes('/api/process')) return json({ project_id: 'fromLink' });
    if (url.includes('/api/upload-track')) return json({ project_id: 'fromFile' });
    if (url.includes('/album/songs')) {
      return json({ projects: [{ project_id: 'album-t01' }, { project_id: 'album-t02' }] });
    }
    return json({});
  });
  return renderHook(() => useTrackIntake({ currentUser: 'Friend', setProject: vi.fn() }), {
    wrapper: ToastProvider,
  }).result;
}

describe('the songs this browser started', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('holds a song started from a link', async () => {
    const result = intake();

    await act(() => result.current.handleSelectTrack('https://youtu.be/dQw4w9WgXcQ'));

    expect(started()).toEqual(['fromLink']);
  });

  it('holds a song started from a file', async () => {
    const result = intake();

    await act(() =>
      result.current.handleUploadTrack({
        file: new File(['x'], 'song.mp3', { type: 'audio/mpeg' }),
      })
    );

    expect(started()).toEqual(['fromFile']);
  });

  it('holds every song picked from an album', async () => {
    const result = intake();

    await act(() => result.current.handleAlbumSongs('album', [{ number: 1 }, { number: 2 }]));

    expect(started()).toEqual(['album-t01', 'album-t02']);
  });

  it('does not hold a failed song started again: somebody else may have made it', async () => {
    const result = intake();

    await act(() =>
      result.current.handleSelectTrack('https://youtu.be/dQw4w9WgXcQ', undefined, {
        created_by: 'Friend',
      })
    );

    expect(started()).toEqual([]);
  });

  it('holds nothing when the server refuses the song', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify({ detail: 'No room' }), { status: 507 })
    );
    const { result } = renderHook(
      () => useTrackIntake({ currentUser: 'Friend', setProject: vi.fn() }),
      { wrapper: ToastProvider }
    );

    await act(() => result.current.handleSelectTrack('https://youtu.be/dQw4w9WgXcQ'));

    expect(started()).toEqual([]);
  });
});
