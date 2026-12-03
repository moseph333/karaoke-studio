/**
 * The ways into the Server stats page: the command palette, the link `/?admin=stats` and
 * the button in Server settings (and back). Offered only where the server has an admin
 * passphrase, and never in the header.
 */
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { loadDeferredScreens } from '../../deferredScreens';
import { resetCapabilitiesCache } from '../../hooks/useCapabilities';
import { ADMIN_TOKEN_KEY } from '../../utils/adminSession';
import { ADMIN_TOKEN, AdminServer, mockAdminServer } from '../helpers/serverSettingsFixtures';

let server: AdminServer;

async function openHome(address = '/') {
  window.history.pushState({}, '', address);
  render(<App />);
  await screen.findByRole('heading', { level: 1 });
}

const statsDialog = () => screen.findByRole('dialog', { name: 'Server stats' });
const settingsDialog = () => screen.findByRole('dialog', { name: 'Server settings' });

beforeAll(() => loadDeferredScreens());

beforeEach(() => {
  localStorage.clear();
  resetCapabilitiesCache();
  server = mockAdminServer();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.pushState({}, '', '/');
});

describe('on a server with an admin passphrase', () => {
  it('opens from the command palette, locked', async () => {
    const user = userEvent.setup();
    await openHome();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await user.type(await screen.findByRole('combobox', { name: /search commands/i }), 'stats');
    await user.click(await screen.findByRole('option', { name: /Server stats/ }));

    const dialog = await statsDialog();
    expect(await within(dialog).findByLabelText('Admin passphrase')).toBeInTheDocument();
    expect(server.statsRequests).toHaveLength(0);
  });

  it('opens from the link, which then loses its parameter', async () => {
    await openHome('/?admin=stats');

    expect(await statsDialog()).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Server settings' })).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('opens from Server settings, and goes back, without asking for the passphrase twice', async () => {
    const user = userEvent.setup();
    localStorage.setItem(ADMIN_TOKEN_KEY, ADMIN_TOKEN);
    await openHome('/?admin=1');
    const settings = await settingsDialog();

    await user.click(await within(settings).findByRole('button', { name: 'Server stats' }));

    const stats = await statsDialog();
    expect(await within(stats).findByRole('heading', { name: 'The library' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Server settings' })).toBeNull();

    await user.click(within(stats).getByRole('button', { name: 'Server settings' }));

    expect(await settingsDialog()).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Server stats' })).toBeNull();
  });

  it('closes back to the screen it was opened over', async () => {
    const user = userEvent.setup();
    await openHome('/?admin=stats');
    const dialog = await statsDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Server stats' })).toBeNull());
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('has no button in the header', async () => {
    await openHome();

    expect(within(screen.getByRole('banner')).queryByText(/stats/i)).toBeNull();
  });
});

describe('on a server without one', () => {
  beforeEach(() => {
    server.enabled = false;
  });

  it('is not offered in the command palette', async () => {
    const user = userEvent.setup();
    await openHome();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await user.type(await screen.findByRole('combobox', { name: /search commands/i }), 'stats');

    await waitFor(() => expect(screen.queryByRole('option', { name: /Server stats/ })).toBeNull());
  });

  it('says why when the link is opened anyway', async () => {
    await openHome('/?admin=stats');

    const dialog = await statsDialog();
    expect(await within(dialog).findByText(/has no admin passphrase/)).toBeInTheDocument();
  });
});
