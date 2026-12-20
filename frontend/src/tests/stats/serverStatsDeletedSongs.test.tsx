/**
 * Deleted songs on the Server stats page (`components/admin/DeletedSongs`): the bin. A
 * finished song that somebody deletes is kept on the server for a week, and here the owner
 * sees what is kept, puts a song back or removes it for good.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ServerStatsDialog } from '../../components/admin/ServerStatsDialog';
import { ADMIN_TOKEN_KEY } from '../../utils/adminSession';
import { asSongBin, binTimeLeft, LIBRARY_CHANGED_EVENT } from '../../utils/songBin';
import { momentWords } from '../../utils/statsFormat';
import { assertZeroHorizontalOverflow, setTestViewport } from '../helpers/responsiveTestUtils';
import {
  ADMIN_TOKEN,
  AdminServer,
  binnedSong,
  mockAdminServer,
} from '../helpers/serverSettingsFixtures';

let server: AdminServer;

const CITY = binnedSong('city', 'City Lights');
const HARBOUR = binnedSong('harbour', 'Harbour', {
  artist: '',
  made_by: 'Ken',
  deleted_by: 'Ken (as the owner)',
  seconds_left: 5 * 3600,
  bytes: 10_485_760,
});

function fill(...songs: Array<typeof CITY>) {
  server.bin = {
    keep_days: 7,
    songs,
    bytes: songs.reduce((sum, song) => sum + song.bytes, 0),
  };
}

async function openPage() {
  localStorage.setItem(ADMIN_TOKEN_KEY, ADMIN_TOKEN);
  render(<ServerStatsDialog isOpen onClose={vi.fn()} />);
  await screen.findByRole('heading', { name: 'The library' });
}

const bin = () => within(screen.getByTestId('server-stats-bin'));
const row = (title: string) =>
  within(
    bin()
      .getAllByRole('listitem')
      .find((item) => within(item).queryByText(title)) as HTMLElement
  );

beforeEach(() => {
  server = mockAdminServer();
});

afterEach(() => {
  vi.restoreAllMocks();
  setTestViewport(1280);
});

describe('what the bin holds', () => {
  it('says an empty bin is empty, and how long a deleted song would be kept', async () => {
    await openPage();

    expect(await screen.findByRole('heading', { name: 'Deleted songs' })).toBeInTheDocument();
    expect(bin().getByTestId('server-stats-bin-empty')).toHaveTextContent(
      'Nothing here. A finished song that somebody deletes is kept for 7 days, and can be put back from this page.'
    );
    expect(bin().queryByRole('button')).toBeNull();
    expect(server.binRequests).toEqual(['GET /api/admin/bin']);
  });

  it('says so when the bin is switched off', async () => {
    server.bin = { keep_days: 0, songs: [], bytes: 0 };
    await openPage();

    expect(await screen.findByTestId('server-stats-bin-empty')).toHaveTextContent(
      'The bin is switched off (BIN_KEEP_DAYS is 0), so a deleted song is gone at once.'
    );
  });

  it('lists each song with who made it, who deleted it and when, the time left and its size', async () => {
    fill(CITY, HARBOUR);
    await openPage();

    await screen.findByRole('heading', { name: 'Deleted songs' });
    expect(bin().getByText(/^2 deleted songs, 60 MB\./)).toHaveTextContent(
      'Each is kept for 7 days and then removed for good. If the disk runs out of room for a new song, the bin is emptied first.'
    );
    const city = bin().getAllByRole('listitem')[0];
    expect(city).toHaveTextContent('City Lights by The Band');
    expect(city).toHaveTextContent(
      `Made by Miho. Deleted by Ken ${momentWords(CITY.deleted_at)}. 6 days left, 50 MB.`
    );
    const harbour = bin().getAllByRole('listitem')[1];
    expect(harbour).toHaveTextContent(
      `Made by Ken. Deleted by Ken (as the owner) ${momentWords(HARBOUR.deleted_at)}. 5 hours left, 10 MB.`
    );
    expect(harbour).not.toHaveTextContent('Harbour by');
  });

  it('leaves the section out on a server from before the bin', async () => {
    server.bin = null;
    await openPage();

    await waitFor(() => expect(server.binRequests).toEqual(['GET /api/admin/bin']));
    expect(screen.queryByRole('heading', { name: 'Deleted songs' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks for the bin only once the page is unlocked', async () => {
    render(<ServerStatsDialog isOpen onClose={vi.fn()} />);

    await screen.findByLabelText('Admin passphrase');
    expect(server.binRequests).toEqual([]);
    expect(screen.queryByRole('heading', { name: 'Deleted songs' })).toBeNull();
  });

  it('names every control by what it shows and the song it is for', async () => {
    fill(CITY, HARBOUR);
    await openPage();
    await screen.findByRole('heading', { name: 'Deleted songs' });

    const names = bin()
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent);
    expect(names).toEqual([
      'Restore: City Lights',
      'Delete for good: City Lights',
      'Restore: Harbour',
      'Delete for good: Harbour',
      'Empty the bin',
    ]);
    // Label in Name: each starts with the words on the button
    for (const button of bin().getAllByRole('button')) {
      expect(button.getAttribute('aria-label') ?? button.textContent).toContain(
        (button.textContent ?? '').trim()
      );
    }
  });

  it('fits a phone', async () => {
    setTestViewport(375);
    fill(CITY, HARBOUR);
    await openPage();
    await screen.findByRole('heading', { name: 'Deleted songs' });

    assertZeroHorizontalOverflow(screen.getByRole('dialog', { name: 'Server stats' }), 375);
  });
});

describe('putting a song back', () => {
  it('restores it, says so and tells the library behind the page', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    window.addEventListener(LIBRARY_CHANGED_EVENT, changed);
    fill(CITY, HARBOUR);
    await openPage();
    await screen.findByRole('heading', { name: 'Deleted songs' });

    await user.click(row('City Lights').getByRole('button', { name: 'Restore: City Lights' }));

    expect(await bin().findByRole('status')).toHaveTextContent(
      '“City Lights” is back in the library.'
    );
    expect(server.binRequests).toContain('POST /api/admin/bin/1764968400-city/restore');
    expect(bin().queryByText('City Lights')).toBeNull();
    expect(bin().getAllByRole('listitem')).toHaveLength(1);
    expect(changed).toHaveBeenCalledTimes(1);
    window.removeEventListener(LIBRARY_CHANGED_EVENT, changed);
  });

  it("shows the server's reason when a song is in the way, and keeps the song listed", async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    window.addEventListener(LIBRARY_CHANGED_EVENT, changed);
    fill(CITY);
    server.failNextBinChange = {
      status: 409,
      detail: 'A song with this id is in the library again. Delete that one first.',
    };
    await openPage();
    await screen.findByRole('heading', { name: 'Deleted songs' });

    await user.click(bin().getByRole('button', { name: 'Restore: City Lights' }));

    expect(await bin().findByRole('alert')).toHaveTextContent(
      'A song with this id is in the library again. Delete that one first.'
    );
    expect(bin().getAllByRole('listitem')).toHaveLength(1);
    expect(changed).not.toHaveBeenCalled();
    window.removeEventListener(LIBRARY_CHANGED_EVENT, changed);
  });
});

describe('removing for good', () => {
  it('asks first, and keeps the song when the owner says keep it', async () => {
    const user = userEvent.setup();
    fill(CITY);
    await openPage();
    await screen.findByRole('heading', { name: 'Deleted songs' });

    await user.click(bin().getByRole('button', { name: 'Delete for good: City Lights' }));

    const question = bin().getByRole('alertdialog');
    expect(question).toHaveTextContent(
      'Delete “City Lights” for good? It cannot be put back after this.'
    );
    await user.click(within(question).getByRole('button', { name: 'Keep it' }));

    expect(server.binRequests).toEqual(['GET /api/admin/bin']);
    expect(bin().getAllByRole('listitem')).toHaveLength(1);
  });

  it('deletes one song once confirmed', async () => {
    const user = userEvent.setup();
    fill(CITY, HARBOUR);
    await openPage();
    await screen.findByRole('heading', { name: 'Deleted songs' });

    await user.click(bin().getByRole('button', { name: 'Delete for good: Harbour' }));
    await user.click(
      within(bin().getByRole('alertdialog')).getByRole('button', { name: 'Delete for good' })
    );

    expect(await bin().findByRole('status')).toHaveTextContent('“Harbour” is gone for good.');
    expect(server.binRequests).toContain('DELETE /api/admin/bin/1764968400-harbour');
    expect(bin().getAllByRole('listitem')).toHaveLength(1);
    expect(bin().getByText(/^1 deleted song, 50 MB\./)).toBeInTheDocument();
  });

  it('empties the bin once confirmed', async () => {
    const user = userEvent.setup();
    fill(CITY, HARBOUR);
    await openPage();
    await screen.findByRole('heading', { name: 'Deleted songs' });

    await user.click(bin().getByRole('button', { name: 'Empty the bin' }));
    const question = bin().getByRole('alertdialog');
    expect(question).toHaveTextContent('Delete 2 songs for good? None can be put back after this.');
    await user.click(within(question).getByRole('button', { name: 'Empty the bin' }));

    expect(await bin().findByRole('status')).toHaveTextContent('The bin is empty.');
    expect(server.binRequests).toContain('DELETE /api/admin/bin');
    expect(bin().queryByRole('listitem')).toBeNull();
    expect(bin().getByTestId('server-stats-bin-empty')).toBeInTheDocument();
  });
});

describe("reading the server's answer", () => {
  it('takes a bin and leaves out a row without an entry name', () => {
    expect(
      asSongBin({ keep_days: 7, songs: [CITY, { title: 'No entry' }, null], bytes: 12 })
    ).toEqual({
      keepDays: 7,
      bytes: 12,
      songs: [
        {
          entry: '1764968400-city',
          id: 'city',
          title: 'City Lights',
          artist: 'The Band',
          madeBy: 'Miho',
          deletedBy: 'Ken',
          deletedAt: 1_764_968_400,
          secondsLeft: 6 * 24 * 3600,
          bytes: 52_428_800,
        },
      ],
    });
  });

  it.each([[null], [{}], [{ detail: 'Not Found' }], [{ keep_days: 7 }], [{ songs: [] }]])(
    'takes %j for no bin',
    (answer) => {
      expect(asSongBin(answer)).toBeNull();
    }
  );

  it.each([
    [7 * 24 * 3600, '7 days'],
    [36 * 3600, '2 days'],
    [30 * 3600, '1 day'],
    [5 * 3600, '5 hours'],
    [4000, '1 hour'],
    [600, 'under an hour'],
    [0, 'under an hour'],
  ])('says %i seconds as %s', (seconds, words) => {
    expect(binTimeLeft(seconds)).toBe(words);
  });
});
