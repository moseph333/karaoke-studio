/**
 * Before the doors open: one button that checks what a night needs and says what it found.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ShowDoorsCheck } from '../../components/show/ShowDoorsCheck';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url === '/api/show/videos/search') {
        return json({
          results: [
            {
              id: 'dQw4w9WgXcQ',
              title: 'Dancing Queen Karaoke',
              artist: 'KaraFun',
              duration: 231,
            },
          ],
        });
      }
      if (url.endsWith('/fetch') && method === 'POST') return json({ status: 'fetching' });
      if (url.startsWith('/api/show/videos/')) {
        return json({
          embeddable: true,
          status: 'ready',
          progress: 100,
          url: '/api/show/videos/dQw4w9WgXcQ/file',
          error: null,
          downloads: true,
        });
      }
      if (url === '/api/show/ready') {
        return json({ disk_free_mb: 4096, disk_ok: true, downloads: true, address: '127.0.0.1' });
      }
      if (url === '/api/auth/status') {
        return json({ expires_in: 6 * 24 * 3600, show_expires_in: 6 * 24 * 3600 });
      }
      return json({});
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('before the doors open', () => {
  it('checks the night and says what it found', async () => {
    const openStage = vi.fn();
    render(<ShowDoorsCheck stageOpen={false} onOpenStage={openStage} />);

    fireEvent.click(screen.getByRole('button', { name: 'Check the night' }));

    await waitFor(() => expect(screen.getByText('YouTube search')).toBeInTheDocument());
    expect(openStage).toHaveBeenCalled();
    expect(screen.getByText(/YouTube answered with/)).toBeInTheDocument();
    expect(screen.getByText('The server has a copy of that video.')).toBeInTheDocument();
    expect(screen.getByText('4096 MB free on the server.')).toBeInTheDocument();
    expect(screen.getByText(/Guests open/)).toBeInTheDocument();
    expect(screen.getByText(/The sign-in lasts another/)).toBeInTheDocument();
    expect(screen.getByText('Microphone')).toBeInTheDocument();
  });
});
