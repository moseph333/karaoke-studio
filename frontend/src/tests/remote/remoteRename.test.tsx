/**
 * Renaming a waiting singer from the phone remote: one `rename` command, the row reads the
 * new name at once, and the same command applied to a night that already has it changes
 * nothing.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RemoteApp } from '../../components/remote/RemoteApp';
import { ToastProvider } from '../../hooks/useToast';
import { setAuthToken, setShowToken } from '../../api';
import { applyCommand, type RemoteView } from '../../utils/showRemote';
import type { ShowQueue, ShowSource } from '../../utils/showQueue';
import { installFakeShowServer, type FakeShowServer } from '../helpers/fakeShowServer';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const SONG: ShowSource = {
  kind: 'library',
  projectId: 'demo',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  duration: 62,
};

const entry = (id: string, singer: string, status: ShowQueue[number]['status'] = 'waiting') => ({
  id,
  singer,
  status,
  source: SONG,
});

let server: FakeShowServer;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  server = installFakeShowServer((url) => {
    if (url === '/api/auth/status') {
      return json({ auth_required: false, authenticated: true, show: false });
    }
    if (url.startsWith('/api/projects')) {
      return json({ demo: { id: 'demo', status: 'ready', ...SONG } });
    }
    return undefined;
  });
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setAuthToken(null);
  setShowToken(null);
});

describe('renaming from the remote', () => {
  it('sends one rename command and shows the new name at once', async () => {
    server.night = {
      ...server.night,
      rev: 2,
      queue: [entry('a', 'Chris'), entry('b', 'Chris')],
    };
    server.hostScreenSays();
    render(
      <ToastProvider>
        <RemoteApp />
      </ToastProvider>
    );
    const press = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    const [rename] = await screen.findAllByRole('button', { name: 'Rename Chris' });
    await press.click(rename);
    const field = screen.getByRole('textbox', { name: 'New name for Chris' });
    await press.clear(field);
    await press.type(field, 'Chris B');
    await press.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() =>
      expect(server.remote.sent).toMatchObject([{ name: 'rename', entry: 'a', singer: 'Chris B' }])
    );
    const rows = within(screen.getByTestId('show-queue')).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Chris B');
  });
});

describe('applying a rename twice', () => {
  const view = (queue: ShowQueue) => ({ queue, inbox: [] }) as unknown as RemoteView;

  it('leaves the queue as it was the first time', () => {
    const command = { id: 'c1', name: 'rename', entry: 'a', singer: 'Chris B' } as const;
    const once = applyCommand(view([entry('a', 'Chris')]), command);
    const twice = applyCommand(once, command);

    expect(once.queue[0].singer).toBe('Chris B');
    expect(twice.queue).toBe(once.queue);
  });
});
