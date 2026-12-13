/**
 * A failed song offers the way out that fits what went wrong: after a failed separation,
 * Try again starts it again with Fast; a link that could not be made into a song offers an
 * audio file of it instead; and the demo song is there for somebody who only wanted to try
 * the studio. A YouTube refusal of every download is said in plain words.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ProcessingView } from '../../components/ProcessingView';
import { ToastProvider } from '../../hooks/useToast';
import type { ProjectState } from '../../types';
import {
  explainProcessingError,
  isSeparationFailure,
  offersUpload,
} from '../../utils/processingErrors';

const SEPARATION = 'Stem separation failed: CUDA out of memory';
const RESTART = 'Interrupted by a server restart';
const DISK = 'No space left on device';
const GONE = 'ERROR: [youtube] abc: Video unavailable';

const song = (fields: Partial<ProjectState> = {}): ProjectState =>
  ({
    id: 'dQw4w9WgXcQ',
    track_id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Neon Skyline',
    status: 'error',
    error: GONE,
    created_by: 'Sam',
    separation_quality: 'best',
    lines: [],
    ...fields,
  }) as ProjectState;

const view = (
  project: ProjectState,
  extra: Partial<React.ComponentProps<typeof ProcessingView>> = {}
) =>
  render(
    <ProcessingView
      project={project}
      onCancelProcess={vi.fn()}
      onResetProject={vi.fn()}
      onRetry={vi.fn()}
      onRetryFast={vi.fn()}
      onUploadFile={vi.fn()}
      onTryDemo={vi.fn()}
      {...extra}
    />
  );

describe('what a failure offers', () => {
  it('tells a separation failure', () => {
    expect(isSeparationFailure(SEPARATION)).toBe(true);
    expect(isSeparationFailure(RESTART)).toBe(false);
    expect(isSeparationFailure(GONE)).toBe(false);
  });

  it('offers an audio file for a failed link and an upload, not when the song was fine', () => {
    expect(offersUpload(song())).toBe(true);
    expect(offersUpload(song({ id: 'local_1', track_id: 'local_1', error: SEPARATION }))).toBe(
      true
    );
    expect(offersUpload(song({ error: RESTART }))).toBe(false);
    expect(offersUpload(song({ error: SEPARATION }))).toBe(false);
    expect(offersUpload(song({ error: DISK }))).toBe(false);
    expect(
      offersUpload(song({ album_track: { album_id: 'a1', number: 2 } } as Partial<ProjectState>))
    ).toBe(false);
  });

  it('says plainly that YouTube would not hand over a song', () => {
    const { summary, advice } = explainProcessingError(
      'ERROR: [youtube] abc: Requested format is not available. Use --list-formats'
    );
    expect(summary).toBe('YouTube would not hand over this song’s audio to the server.');
    expect(advice).toMatch(/Try again later/);
  });

  it('says a song cut off by a restart starts again by itself', () => {
    expect(explainProcessingError(RESTART).advice).toMatch(/starts such songs again by itself/);
  });
});

describe('the failed screen', () => {
  it('starts a failed separation again with Fast', async () => {
    const onRetry = vi.fn();
    const onRetryFast = vi.fn();
    view(song({ error: SEPARATION }), { onRetry, onRetryFast });

    await userEvent.click(screen.getByRole('button', { name: 'Try again with Fast' }));

    expect(onRetryFast).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
    expect(screen.getByTestId('failure-reason')).toHaveTextContent(/Try again with it/);
    expect(screen.queryByRole('button', { name: 'Upload the song file' })).not.toBeInTheDocument();
  });

  it('keeps plain Try again when the song was already made with Fast', () => {
    view(song({ error: SEPARATION, separation_quality: 'fast' }));
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again with Fast' })).not.toBeInTheDocument();
  });

  it('offers an audio file of a song whose link failed', async () => {
    const onUploadFile = vi.fn();
    view(song(), { onUploadFile });

    await userEvent.click(screen.getByRole('button', { name: 'Upload the song file' }));

    expect(onUploadFile).toHaveBeenCalledTimes(1);
  });

  it('makes the upload the main button for a song from a file', () => {
    view(song({ id: 'local_1', track_id: 'local_1', url: undefined }), { onRetry: undefined });
    expect(screen.getByTestId('upload-song-file')).toBeInTheDocument();
    expect(screen.queryByTestId('retry-song')).not.toBeInTheDocument();
  });

  it('offers the demo song', async () => {
    const onTryDemo = vi.fn();
    view(song({ error: RESTART }), { onTryDemo });

    await userEvent.click(screen.getByRole('button', { name: 'Try the demo song' }));

    expect(onTryDemo).toHaveBeenCalledTimes(1);
  });

  it('offers neither on the cancelled screen', () => {
    view(song({ status: 'cancelled', error: undefined }));
    expect(screen.queryByRole('button', { name: 'Upload the song file' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try the demo song' })).not.toBeInTheDocument();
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

  function serve(failed: ProjectState) {
    const started: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.includes('/api/process')) {
          started.push(JSON.parse(String(init?.body)));
          return json({ project_id: failed.id });
        }
        if (url.includes('/api/projects')) return json({});
        if (url.includes(`/api/project/${failed.id}`)) return json(failed);
        return json({});
      }
    );
    render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );
    return started;
  }

  it('sends the song again with Fast after its separation failed', async () => {
    const started = serve(song({ error: SEPARATION }));

    await userEvent.click(await screen.findByRole('button', { name: 'Try again with Fast' }));

    await waitFor(() => expect(started).toHaveLength(1));
    expect(started[0]).toMatchObject({
      url_or_id: song().url,
      created_by: 'Sam',
      separation_quality: 'fast',
      retry: true,
    });
  });

  it('opens the home screen on Local Audio File for an upload', async () => {
    serve(song());

    await userEvent.click(await screen.findByRole('button', { name: 'Upload the song file' }));

    expect(await screen.findByRole('button', { name: 'Local Audio File' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
});
