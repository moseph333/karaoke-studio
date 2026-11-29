/**
 * Signing out: the profile dialog offers it on a studio that has a passphrase, the server is
 * told, this browser forgets every sign-in it holds and its nickname, and the gate asks for
 * the passphrase again with nothing of the last person's behind it.
 */
import { loadDeferredScreens } from '../../deferredScreens';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { AuthModal } from '../../components/AuthModal';
import { ToastProvider } from '../../hooks/useToast';
import {
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  SHOW_TOKEN_KEY,
  setAuthToken,
  setAuthUser,
  setShowToken,
} from '../../api';
import { ADMIN_TOKEN_KEY, setAdminToken } from '../../utils/adminSession';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const song = {
  id: 'song1',
  title: 'Neon Skyline',
  artist: 'The Midnight Static',
  status: 'ready',
  progress: 100,
  created_by: 'Alex',
  master_audio_url: '/static/output/song1.mp3',
  semitones: 0,
  guide_volume: 0,
  lines: [{ id: 1, text: 'City lights', start_time: 1, end_time: 2, words: [] }],
};

/** A studio with a passphrase (or without one), signed in until `/api/auth/logout`. */
function serve({ passphrase = true }: { passphrase?: boolean } = {}) {
  const requests: Array<{ url: string; method: string }> = [];
  let signedIn = true;
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      requests.push({ url, method: init?.method ?? 'GET' });
      if (url.includes('/api/auth/logout')) {
        signedIn = false;
        return json({ status: 'ok' });
      }
      if (url.includes('/api/auth/status')) {
        return json({ auth_required: passphrase, authenticated: signedIn, admin: false });
      }
      if (url.includes('/api/projects')) return json({ song1: { ...song, summary: true } });
      if (url.endsWith('/api/project/song1')) return json(song);
      return json({});
    }
  );
  return requests;
}

const renderApp = () =>
  render(
    <ToastProvider>
      <App />
    </ToastProvider>
  );

beforeAll(() => loadDeferredScreens());

describe('the profile dialog', () => {
  it('offers Sign out while switching profile on a studio with a passphrase', async () => {
    const user = userEvent.setup();
    const onSignOut = vi.fn();
    render(
      <AuthModal isOpen onSuccess={vi.fn()} onClose={vi.fn()} dismissable onSignOut={onSignOut} />
    );

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('does not offer it at the gate, where nobody is signed in', () => {
    render(<AuthModal isOpen onSuccess={vi.fn()} onSignOut={vi.fn()} />);

    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('does not offer it on a studio without a passphrase', () => {
    render(
      <AuthModal
        isOpen
        onSuccess={vi.fn()}
        onClose={vi.fn()}
        dismissable
        requirePassword={false}
        onSignOut={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });
});

describe('signing out of the studio', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAuthToken('signed.token');
    setAuthUser('Alex');
    setShowToken('show.token');
    setAdminToken('admin.token');
  });

  it('tells the server, forgets every sign-in and the nickname, and shows the gate', async () => {
    const user = userEvent.setup();
    const requests = serve();
    renderApp();

    await user.click(await screen.findByRole('button', { name: /Logged in as Alex/ }));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByText('Welcome to Karaoke Studio')).toBeInTheDocument();
    expect(requests).toContainEqual({ url: '/api/auth/logout', method: 'POST' });
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(AUTH_USER_KEY)).toBeNull();
    expect(localStorage.getItem(SHOW_TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(ADMIN_TOKEN_KEY)).toBeNull();
    // The gate cannot be closed, and it starts with an empty nickname
    const gate = screen.getByRole('dialog');
    expect(within(gate).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(within(gate).getByLabelText(/your nickname/i)).toHaveValue('');
  });

  it('closes the open song first, so the next person does not land in it', async () => {
    const user = userEvent.setup();
    serve();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Neon Skyline' }));
    await screen.findByRole('heading', { level: 1, name: 'Neon Skyline' });

    await user.click(screen.getByRole('button', { name: /Logged in as Alex/ }));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));

    await screen.findByText('Welcome to Karaoke Studio');
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { level: 1, name: 'Neon Skyline', hidden: true })
      ).not.toBeInTheDocument()
    );
    expect(new URLSearchParams(window.location.search).get('project')).toBeNull();
  });

  it('still signs this browser out when the server cannot be reached', async () => {
    const user = userEvent.setup();
    serve();
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      if (input.toString().includes('/api/auth/logout')) throw new TypeError('Failed to fetch');
      return answer(input, init);
    });
    renderApp();

    await user.click(await screen.findByRole('button', { name: /Logged in as Alex/ }));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByText('Welcome to Karaoke Studio')).toBeInTheDocument();
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
  });

  it('is not offered on a studio without a passphrase', async () => {
    const user = userEvent.setup();
    serve({ passphrase: false });
    renderApp();

    await user.click(await screen.findByRole('button', { name: /Logged in as Alex/ }));

    expect(await screen.findByRole('heading', { name: 'Switch Profile' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });
});
