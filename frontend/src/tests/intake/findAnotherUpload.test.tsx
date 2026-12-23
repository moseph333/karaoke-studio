/**
 * **Find another upload** on a failed song. The failed screen told people to "pick another
 * upload of the song" and offered no way to: they went back to an empty search box, typed
 * the song again and had to know that YouTube uploads are listed on request. The button
 * opens the search on the song with its uploads listed, the one that failed left out.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ProcessingView } from '../../components/ProcessingView';
import { ToastProvider } from '../../hooks/useToast';
import { explainProcessingError, uploadSearchWords } from '../../utils/processingErrors';
import type { ProjectState } from '../../types';

const PRIVATE = 'ERROR: [youtube] dQw4w9WgXcQ: Private video. Sign in if you have access';

const song = (fields: Partial<ProjectState> = {}): ProjectState =>
  ({
    id: 'dQw4w9WgXcQ',
    track_id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Neon Skyline',
    artist: 'The Band',
    status: 'error',
    error: PRIVATE,
    created_by: 'Friend',
    lines: [],
    ...fields,
  }) as ProjectState;

/** `onFindAnother` null: the app found no words to search by, and passes no handler. */
const show = (project: ProjectState, onFindAnother: (() => void) | null = vi.fn()) =>
  render(
    <ProcessingView
      project={project}
      onCancelProcess={vi.fn()}
      onResetProject={vi.fn()}
      onRetry={vi.fn()}
      onFindAnother={onFindAnother ?? undefined}
      onUploadFile={vi.fn()}
    />
  );

const lit = () =>
  screen
    .getAllByRole('button')
    .filter((button) => button.className.includes('bg-theme-accent'))
    .map((button) => button.textContent);

describe('whether another upload can work', () => {
  it.each([
    [PRIVATE, 'first'],
    ['ERROR: [youtube] abc: Video unavailable', 'first'],
    ['Could not find “Song” by Artist on YouTube', 'first'],
    ['The video is not available in your country', 'first'],
    ['ERROR: [youtube] abc: Sign in to confirm you’re not a bot', 'also'],
    ['Interrupted by a server restart', 'no'],
    ['Stem separation failed: worker exited with code -9', 'no'],
    ['[Errno 28] No space left on device', 'no'],
    ['HTTP Error 503: Service Unavailable', 'no'],
  ])('%j: %s', (error, another) => {
    expect(explainProcessingError(error).another).toBe(another);
  });

  it('is never offered for a song made from a file', () => {
    expect(explainProcessingError('ffmpeg: Invalid data', { uploaded: true }).another).toBe('no');
  });

  it('searches by the title and artist, and not by a placeholder', () => {
    expect(uploadSearchWords({ title: 'Neon Skyline', artist: 'The Band' })).toBe(
      'Neon Skyline The Band'
    );
    expect(uploadSearchWords({ title: 'Neon Skyline', artist: 'Unknown Artist' })).toBe(
      'Neon Skyline'
    );
    expect(uploadSearchWords({ title: 'Track dQw4w9WgXcQ', artist: 'Unknown Artist' })).toBeNull();
    expect(uploadSearchWords({})).toBeNull();
  });
});

describe('the failed screen', () => {
  it('lights Find another upload for a private video', async () => {
    const onFindAnother = vi.fn();
    show(song(), onFindAnother);

    expect(lit()).toEqual(['Find another upload']);
    await userEvent.click(screen.getByRole('button', { name: 'Find another upload' }));
    expect(onFindAnother).toHaveBeenCalledTimes(1);
  });

  it('does not offer it where another upload would fail the same way', () => {
    show(song({ error: 'HTTP Error 503: Service Unavailable' }));

    expect(screen.queryByTestId('find-another-upload')).toBeNull();
    expect(lit()).toEqual(['Try again']);
  });

  it('does not offer it for a song with no name to search by', () => {
    show(song({ title: undefined, artist: undefined }), null);

    expect(screen.queryByTestId('find-another-upload')).toBeNull();
    expect(lit()).toEqual(['Upload the song file']);
  });

  it('does not offer it for a song picked from an album', () => {
    show(
      song({
        error: 'The album this song came from is gone',
        album_track: { album_id: 'a1', number: 2 },
      } as Partial<ProjectState>)
    );

    expect(screen.queryByTestId('find-another-upload')).toBeNull();
  });
});

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

describe('in the app', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/?project=dQw4w9WgXcQ');
  });

  it('opens the search on the song with its YouTube uploads listed, without the failed one', async () => {
    const searched: { songs: string[]; uploads: string[] } = { songs: [], uploads: [] };
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.includes('/api/search/songs')) {
          searched.songs.push(JSON.parse(String(init?.body)).query);
          return json({ results: [], sources: ['deezer'] });
        }
        if (url.includes('/api/search')) {
          searched.uploads.push(JSON.parse(String(init?.body)).query);
          return json({
            results: [
              {
                id: 'dQw4w9WgXcQ',
                title: 'The Band - Neon Skyline (Official Video)',
                artist: 'The Band',
                url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              },
              {
                id: 'otherUpload1',
                title: 'The Band - Neon Skyline (Audio)',
                artist: 'The Band',
                url: 'https://www.youtube.com/watch?v=otherUpload1',
              },
            ],
          });
        }
        if (url.includes('/api/projects')) return json({});
        if (url.includes('/api/project/dQw4w9WgXcQ')) return json(song());
        return json({});
      }
    );
    render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Find another upload' }));

    const uploads = await screen.findByRole('list', { name: 'YouTube uploads' });
    expect(searched.uploads).toEqual(['Neon Skyline The Band']);
    expect(within(uploads).getByText('The Band - Neon Skyline (Audio)')).toBeInTheDocument();
    // The upload that failed is not offered again
    expect(within(uploads).queryByText(/Official Video/)).toBeNull();
    // The words are in the box, and the catalogs were asked once, not again by the pause
    expect(screen.getByLabelText(/Paste a song link/i)).toHaveValue('Neon Skyline The Band');
    await waitFor(() => expect(searched.songs).toEqual(['Neon Skyline The Band']));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(searched.songs).toHaveLength(1);
    expect(searched.uploads).toHaveLength(1);
  });
});
