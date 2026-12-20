/**
 * The delete dialog says what a delete means on this server. A finished song goes to the
 * owner's bin for some days (`bin_days` of the capabilities); a song that is not finished,
 * the demo song, and any song on a server without a bin are gone at once. It never promises
 * a way back it cannot be sure of.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { DeleteConfirmModal } from '../../components/DeleteConfirmModal';
import { resetCapabilitiesCache } from '../../hooks/useCapabilities';
import { CAPABILITIES } from '../helpers/qualityFixtures';

const KEPT =
  'It leaves the library for everybody who uses this studio, with its stems, mixes and videos. The person who runs this server can put it back for 7 days; after that it is gone for good.';
const FINAL =
  'It is deleted for everybody who uses this studio, with its stems, mixes and videos. This cannot be undone.';

let capabilities: () => Response;

function open(props: Partial<React.ComponentProps<typeof DeleteConfirmModal>> = {}) {
  render(
    <DeleteConfirmModal
      isOpen
      projectId="a"
      projectTitle="City Lights"
      madeBy="Miho"
      user="Miho"
      status="ready"
      onClose={vi.fn()}
      onDeleted={vi.fn()}
      {...props}
    />
  );
}

const told = () => document.getElementById('delete-confirm-desc') as HTMLElement;
const asked = () =>
  vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/api/capabilities')).length;

beforeEach(() => {
  resetCapabilitiesCache();
  capabilities = () => new Response(JSON.stringify({ ...CAPABILITIES, bin_days: 7 }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => capabilities())
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetCapabilitiesCache();
});

describe('a server that keeps deleted songs', () => {
  it('says the owner can put a finished song back, and for how long', async () => {
    open();

    await waitFor(() => expect(told()).toHaveTextContent(KEPT));
    expect(screen.getByText('Removal from the library')).toBeInTheDocument();
    expect(told()).not.toHaveTextContent('cannot be undone');
  });

  it('says one day as one day', async () => {
    capabilities = () => new Response(JSON.stringify({ ...CAPABILITIES, bin_days: 1 }));
    open();

    await waitFor(() => expect(told()).toHaveTextContent('can put it back for 1 day; after'));
  });

  it.each([['error'], ['cancelled'], ['separating'], ['album'], [undefined]])(
    'says a song whose status is %s is gone at once',
    async (status) => {
      open({ status });

      await waitFor(() => expect(asked()).toBe(1));
      expect(told()).toHaveTextContent(FINAL);
      expect(screen.getByText('Permanent removal from studio')).toBeInTheDocument();
    }
  );

  it('says the demo song is gone at once', async () => {
    open({ projectId: 'demo-song', madeBy: 'Karaoke Studio' });

    await waitFor(() => expect(asked()).toBe(1));
    expect(told()).toHaveTextContent(FINAL);
  });
});

describe('a server that does not', () => {
  it('says a delete cannot be undone where the bin is switched off', async () => {
    capabilities = () => new Response(JSON.stringify({ ...CAPABILITIES, bin_days: 0 }));
    open();

    await waitFor(() => expect(asked()).toBe(1));
    expect(told()).toHaveTextContent(FINAL);
  });

  it('promises nothing on a server from before the bin', async () => {
    capabilities = () => new Response(JSON.stringify(CAPABILITIES));
    open();

    await waitFor(() => expect(asked()).toBe(1));
    expect(told()).toHaveTextContent(FINAL);
  });

  it('promises nothing while the server does not answer', async () => {
    capabilities = () => new Response('Bad Gateway', { status: 502 });
    open();

    await waitFor(() => expect(asked()).toBe(1));
    expect(told()).toHaveTextContent(FINAL);
  });

  it('asks nothing while the dialog is closed', () => {
    open({ isOpen: false });

    expect(asked()).toBe(0);
  });
});
