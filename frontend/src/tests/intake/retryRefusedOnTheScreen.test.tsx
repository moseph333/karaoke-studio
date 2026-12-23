/**
 * A retry the server refuses is said on the failed screen. It was a notice in a corner,
 * gone after eight seconds, while the screen itself still showed the old failure and a
 * Try again button that looked as if it had done nothing.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { ProcessingView } from '../../components/ProcessingView';
import { ToastProvider } from '../../hooks/useToast';
import type { ProjectState } from '../../types';

const DRAINING = 'The server is about to update. Try again in a few minutes.';

const song = (fields: Partial<ProjectState> = {}): ProjectState =>
  ({
    id: 'dQw4w9WgXcQ',
    track_id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Neon Skyline',
    status: 'error',
    error: 'HTTP Error 503: Service Unavailable',
    created_by: 'Friend',
    lines: [],
    ...fields,
  }) as ProjectState;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('the failed screen', () => {
  it('says why the song was not started again, under its buttons', () => {
    render(
      <ProcessingView
        project={song()}
        onCancelProcess={vi.fn()}
        onResetProject={vi.fn()}
        onRetry={vi.fn()}
        retryRefusal={DRAINING}
      />
    );

    const refusal = screen.getByTestId('retry-refused');
    expect(refusal).toHaveAttribute('role', 'alert');
    expect(refusal).toHaveTextContent(`The song was not started again. ${DRAINING}`);
  });

  it('says nothing of it while the next try is on its way', () => {
    render(
      <ProcessingView
        project={song()}
        onCancelProcess={vi.fn()}
        onResetProject={vi.fn()}
        onRetry={vi.fn()}
        retryRefusal={DRAINING}
        isRetrying
      />
    );

    expect(screen.queryByTestId('retry-refused')).toBeNull();
  });

  it('says it on the cancelled screen too', () => {
    render(
      <ProcessingView
        project={song({ status: 'cancelled', error: undefined })}
        onCancelProcess={vi.fn()}
        onResetProject={vi.fn()}
        onRetry={vi.fn()}
        retryRefusal={DRAINING}
      />
    );

    expect(screen.getByTestId('retry-refused')).toHaveTextContent(DRAINING);
  });
});

describe('in the app', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/?project=dQw4w9WgXcQ');
  });

  it('keeps the refusal on the failed screen and shows no notice', async () => {
    let refuse = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url.includes('/api/process')) {
        return refuse ? json({ detail: DRAINING }, 503) : json({ project_id: 'dQw4w9WgXcQ' });
      }
      if (url.includes('/api/projects')) return json({});
      if (url.includes('/api/project/dQw4w9WgXcQ')) return json(song());
      return json({});
    });
    render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('retry-refused')).toHaveTextContent(DRAINING);
    // Said once, where the button is: no notice in the corner repeats it
    expect(screen.getAllByText(new RegExp(DRAINING.slice(0, 30)))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();

    // The next try clears it
    refuse = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByTestId('retry-refused')).toBeNull());
  });
});
