/**
 * A song from an uploaded file is started again from the file the server kept. Its failed
 * screen had no Try again at all: every failure, also a restart or a separation that ran
 * out of memory, said "upload it again".
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ProcessingView } from '../../components/ProcessingView';
import { ToastProvider } from '../../hooks/useToast';
import { offersUpload } from '../../utils/processingErrors';
import type { ProjectState } from '../../types';

const SEPARATION = 'RoFormer separation failed (exit 1): CUDA out of memory';
const GONE = 'The server no longer has this song’s file. Upload it again.';

const upload = (fields: Partial<ProjectState> = {}): ProjectState =>
  ({
    id: 'local_1a2b3c4d',
    track_id: 'local_1a2b3c4d',
    title: 'My Song',
    artist: 'Me',
    status: 'error',
    error: 'Interrupted by a server restart',
    created_by: 'Friend',
    separation_quality: 'best',
    lines: [],
    ...fields,
  }) as ProjectState;

const show = (project: ProjectState) =>
  render(
    <ProcessingView
      project={project}
      onCancelProcess={vi.fn()}
      onResetProject={vi.fn()}
      onRetry={vi.fn()}
      onRetryFast={vi.fn()}
      onUploadFile={vi.fn()}
    />
  );

const lit = () =>
  screen
    .getAllByRole('button')
    .filter((button) => button.className.includes('bg-theme-accent'))
    .map((button) => button.textContent);

describe('the failed screen of an uploaded song', () => {
  it('lights Try again after a restart, and does not say to upload it again', () => {
    show(upload());

    expect(lit()).toEqual(['Try again']);
    expect(screen.queryByText(/upload it again/)).toBeNull();
    expect(screen.getByTestId('failure-reason')).toHaveTextContent(/the server kept its file/);
  });

  it('offers Fast after a failed separation', () => {
    show(upload({ error: SEPARATION }));

    expect(lit()).toEqual(['Try again with Fast']);
  });

  it('asks for another file where the file itself could not be read', () => {
    show(upload({ error: 'ffmpeg: Invalid data found when processing input' }));

    expect(screen.queryByTestId('retry-song')).toBeNull();
    expect(lit()).toEqual(['Upload the song file']);
    expect(screen.getByText(/This song came from a file: upload it again/)).toBeInTheDocument();
  });

  it('offers neither on a full disk', () => {
    const full = upload({ error: '[Errno 28] No space left on device' });
    show(full);

    expect(offersUpload(full)).toBe(false);
    expect(lit()).toEqual(['New Song']);
    expect(screen.queryByText(/upload it again/)).toBeNull();
  });
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('in the app', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/?project=local_1a2b3c4d');
  });

  function serve(failed: ProjectState, answer: () => Response) {
    const asked: { url: string; body: unknown }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.includes('/retry-upload')) {
          asked.push({ url, body: JSON.parse(String(init?.body)) });
          return answer();
        }
        if (url.includes('/api/projects')) return json({});
        if (url.includes(`/api/project/${failed.id}`)) {
          return json(asked.length > 0 && answer().ok ? { ...failed, status: 'queued' } : failed);
        }
        return json({});
      }
    );
    render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );
    return asked;
  }

  it('asks the server to make the song again from the kept file', async () => {
    const asked = serve(upload(), () => json({ project_id: 'local_1a2b3c4d', status: 'queued' }));

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].url).toContain('/api/project/local_1a2b3c4d/retry-upload');
    expect(asked[0].body).toEqual({});
    // The waiting screen, named as the song was
    await waitFor(() => expect(screen.queryByText('Track Processing Failed')).toBeNull());
    expect(screen.getByTestId('processing-song')).toHaveTextContent('My Song');
  });

  it('asks for Fast after a failed separation', async () => {
    const asked = serve(upload({ error: SEPARATION }), () =>
      json({ project_id: 'local_1a2b3c4d', status: 'queued' })
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Try again with Fast' }));

    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].body).toEqual({ separation_quality: 'fast' });
  });

  it('says on the screen when the file is gone', async () => {
    serve(upload(), () => json({ detail: GONE }, 409));

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('retry-refused')).toHaveTextContent(GONE);
    expect(screen.getByRole('button', { name: 'Upload the song file' })).toBeInTheDocument();
  });
});
