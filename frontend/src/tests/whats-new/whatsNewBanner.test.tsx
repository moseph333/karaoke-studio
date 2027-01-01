/**
 * The What's new banner: shown when this browser last saw an older version, dismissed
 * into storage, and silent on a first visit.
 */

import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { loadDeferredScreens } from '../../deferredScreens';
import { json, mockStudioFetch } from '../helpers/qualityFixtures';
import { WHATS_NEW_SEEN_KEY } from '../../utils/whatsNewSeen';

const NOTES = {
  releases: [
    {
      version: '2.38.0',
      date: '2026-12-31',
      features: [
        { text: 'Stems: Add an optional Stem Fission separation worker' },
        { text: 'Requests: Make a karaoke song from a plain-language request' },
      ],
      fixes: [{ text: 'Cloud: Install CUDA 12 cuBLAS so GPU transcripts can load' }],
    },
    {
      version: '2.37.0',
      date: '2026-12-24',
      features: [{ text: 'Show: A night that holds' }],
      fixes: [],
    },
  ],
};

function mockHome(version = 'v2.38.0') {
  mockStudioFetch((url) => {
    if (url.includes('/api/auth/status')) {
      return json({ auth_required: false, authenticated: true });
    }
    if (url.includes('/api/health')) return json({ version });
    if (url.includes('/api/whats-new')) return json(NOTES);
    if (url.includes('/api/projects')) return json({});
    return undefined;
  });
}

async function openHome(address = '/') {
  window.history.pushState({}, '', address);
  render(<App />);
  await screen.findByRole('heading', { level: 1 });
}

beforeAll(() => loadDeferredScreens());

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.pushState({}, '', '/');
});

describe("the What's new banner", () => {
  it('stays away on a first visit and records the running version', async () => {
    mockHome();
    await openHome();

    await waitFor(() => expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2.38.0'));
    expect(screen.queryByRole('status', { name: /what's new/i })).toBeNull();
    expect(screen.queryByText(/is here/i)).toBeNull();
  });

  it.each(['v2.38.0', 'v2.38.0-8-gabc', 'v2.37.0-45-gabc', '52ba68a6'])(
    'shows 2.38 when health reports %s and this browser last saw 2.37',
    async (version) => {
      localStorage.setItem(WHATS_NEW_SEEN_KEY, '2.37.0');
      mockHome(version);
      await openHome();

      const banner = await screen.findByRole('status', { name: /what's new/i });
      expect(banner).toHaveTextContent(/Karaoke Studio 2\.38 is here/);
    }
  );

  it('does not show a banner older than the version already seen', async () => {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2.38.0');
    mockHome('v2.37.0-45-gabc');
    await openHome();

    await waitFor(() => expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2.38.0'));
    expect(screen.queryByRole('status', { name: /what's new/i })).toBeNull();
  });

  it('names the new version and its top features when this browser last saw an older one', async () => {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2.37.0');
    mockHome();
    await openHome();

    const banner = await screen.findByRole('status', { name: /what's new/i });
    expect(banner).toHaveTextContent(/Karaoke Studio 2\.38 is here/);
    expect(banner).toHaveTextContent(/Stem Fission/);
    expect(banner).toHaveTextContent(/plain-language request/);
    expect(screen.getByRole('link', { name: /see what's new/i })).toBeInTheDocument();
  });

  it('records the version and goes away when dismissed', async () => {
    const user = userEvent.setup();
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2.37.0');
    mockHome();
    await openHome();

    await screen.findByRole('status', { name: /what's new/i });
    await user.click(screen.getByRole('button', { name: /dismiss what's new/i }));

    expect(screen.queryByRole('status', { name: /what's new/i })).toBeNull();
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2.38.0');
  });

  it('opens the page from the banner and records the version', async () => {
    const user = userEvent.setup();
    localStorage.setItem(WHATS_NEW_SEEN_KEY, '2.37.0');
    mockHome();
    await openHome();

    await user.click(await screen.findByRole('link', { name: /see what's new/i }));

    expect(await screen.findByRole('heading', { name: "What's new" })).toBeInTheDocument();
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2.38.0');
    expect(screen.queryByRole('status', { name: /what's new/i })).toBeNull();
  });
});
