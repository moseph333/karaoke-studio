/**
 * The What's new page: releases newest first, features first, opened from the address,
 * Help and the command palette.
 */

import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { loadDeferredScreens } from '../../deferredScreens';
import { json, mockStudioFetch } from '../helpers/qualityFixtures';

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

function mockHome() {
  mockStudioFetch((url) => {
    if (url.includes('/api/auth/status')) {
      return json({ auth_required: false, authenticated: true });
    }
    if (url.includes('/api/health')) return json({ version: 'v2.38.0' });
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

describe("the What's new page", () => {
  it('lists releases newest first, with features above the fixes', async () => {
    mockHome();
    await openHome('/?whats-new=1');

    expect(await screen.findByRole('heading', { name: "What's new" })).toBeInTheDocument();
    const releases = screen.getAllByRole('article');
    expect(releases).toHaveLength(2);
    expect(within(releases[0]).getByRole('heading', { name: /2\.38/ })).toBeInTheDocument();
    expect(within(releases[1]).getByRole('heading', { name: /2\.37/ })).toBeInTheDocument();

    const latest = within(releases[0]);
    const features = latest.getByRole('heading', { name: 'Features' });
    const fixes = latest.getByRole('heading', { name: 'Fixes' });
    expect(features.compareDocumentPosition(fixes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(latest.getByText(/Stem Fission/)).toBeInTheDocument();
    expect(latest.getByText(/CUDA 12 cuBLAS/)).toBeInTheDocument();
  });

  it('opens from Help', async () => {
    const user = userEvent.setup();
    mockHome();
    await openHome();

    await user.click(screen.getByRole('button', { name: /help and studio usage guide/i }));
    await user.click(await screen.findByRole('button', { name: "What's new" }));

    expect(await screen.findByRole('heading', { name: "What's new" })).toBeInTheDocument();
  });

  it('opens from the command palette', async () => {
    const user = userEvent.setup();
    mockHome();
    await openHome();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await user.type(await screen.findByRole('combobox', { name: /search commands/i }), 'whats new');
    await user.click(await screen.findByRole('option', { name: /What's new/ }));

    expect(await screen.findByRole('heading', { name: "What's new" })).toBeInTheDocument();
  });
});
