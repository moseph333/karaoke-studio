/**
 * On the host screen, in an opened past night: a singer's setlist of that night, made from
 * the night's songs the screen already has, to download or share.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowNightSetlists } from '../../components/show/ShowNightSetlists';
import { ShowPastNights } from '../../components/show/ShowPastNights';
import { setlistDay, setlistFileName } from '../../utils/setlist';
import { drawPoster } from '../../utils/setlistPoster';
import type { PastNight, PastNightSong } from '../../utils/showHistory';

// The picture itself is a real browser's to draw: here the drawing is stood in for
vi.mock('../../utils/setlistPoster', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../utils/setlistPoster')>();
  return {
    ...real,
    drawPoster: vi.fn(async () => ({ width: 1080, height: 1350, marks: [], shown: 1, scale: 1 })),
    posterPng: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
  };
});

const FRIDAY = 1_764_360_000;
const NIGHT: PastNight = {
  id: 'a1b2c3',
  title: 'Friday at Sluggos',
  startedAt: FRIDAY,
  endedAt: FRIDAY + 7200,
  songs: 3,
  singers: 2,
};
const SONGS: PastNightSong[] = [
  {
    singer: 'Robin',
    title: 'Darius Rucker - Wagon Wheel (Karaoke Version)',
    artist: 'Sing King',
    kind: 'youtube',
    at: FRIDAY,
  },
  {
    singer: 'Dana',
    title: 'Neon Skyline',
    artist: 'The Midnight Static',
    kind: 'library',
    at: FRIDAY + 3600,
  },
  {
    singer: 'robin',
    title: 'ABBA - Dancing Queen (Karaoke Version)',
    artist: 'Sing King',
    kind: 'youtube',
    at: FRIDAY + 7200,
  },
];

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:setlist');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.mocked(drawPoster).mockClear();
});

describe('a singer’s setlist of a past night', () => {
  it('offers the night’s singers, whoever sang first first, with how many songs', () => {
    render(<ShowNightSetlists night={NIGHT} songs={SONGS} />);

    const select = screen.getByRole('combobox', { name: 'A singer’s setlist' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toEqual([
      'Choose a singer',
      // One singer whatever the capitals, named as last written
      'robin · 2 songs',
      'Dana · 1 song',
    ]);
    // Nothing is drawn until somebody is picked
    expect(screen.queryByTestId('setlist-picture')).not.toBeInTheDocument();
    expect(drawPoster).not.toHaveBeenCalled();
  });

  it('draws the picked singer’s songs of that night, in the order they sang them', async () => {
    const typing = userEvent.setup();
    render(<ShowNightSetlists night={NIGHT} songs={SONGS} />);

    await typing.selectOptions(
      screen.getByRole('combobox', { name: 'A singer’s setlist' }),
      'robin · 2 songs'
    );

    expect(await screen.findByRole('img')).toHaveAccessibleName(
      `Setlist of robin, Friday at Sluggos, ${setlistDay(FRIDAY + 7200)}: Darius Rucker - Wagon Wheel; ABBA - Dancing Queen`
    );
    await waitFor(() => expect(drawPoster).toHaveBeenCalledTimes(1));
    expect(vi.mocked(drawPoster).mock.calls[0][1]).toMatchObject({
      singer: 'robin',
      night: 'Friday at Sluggos',
      songs: [
        { title: 'Darius Rucker - Wagon Wheel', artist: '' },
        { title: 'ABBA - Dancing Queen', artist: '' },
      ],
    });
  });

  it('downloads it as that singer’s file', async () => {
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      saved.push(this.download);
    });
    const typing = userEvent.setup();
    render(<ShowNightSetlists night={NIGHT} songs={SONGS} />);
    await typing.selectOptions(
      screen.getByRole('combobox', { name: 'A singer’s setlist' }),
      'Dana · 1 song'
    );

    const download = await screen.findByRole('button', { name: 'Download the setlist' });
    await waitFor(() => expect(download).toBeEnabled());
    await typing.click(download);

    expect(saved).toEqual([setlistFileName('Dana', FRIDAY + 7200)]);
    click.mockRestore();
  });

  it('draws another singer’s when another is picked, and none when nobody is', async () => {
    const typing = userEvent.setup();
    render(<ShowNightSetlists night={NIGHT} songs={SONGS} />);
    const select = screen.getByRole('combobox', { name: 'A singer’s setlist' });

    await typing.selectOptions(select, 'Dana · 1 song');
    expect(await screen.findByRole('img')).toHaveAccessibleName(/^Setlist of Dana,/);
    await typing.selectOptions(select, 'robin · 2 songs');
    expect(await screen.findByRole('img')).toHaveAccessibleName(/^Setlist of robin,/);
    await typing.selectOptions(select, 'Choose a singer');

    expect(screen.queryByTestId('setlist-picture')).not.toBeInTheDocument();
  });
});

describe('an opened past night', () => {
  it('offers its singers’ setlists under its songs', async () => {
    const typing = userEvent.setup();
    render(<ShowPastNights nights={[NIGHT]} readNight={async () => SONGS} />);

    await typing.click(screen.getByRole('button', { expanded: false }));

    const setlists = await screen.findByTestId('show-night-setlists');
    expect(
      within(setlists).getByRole('combobox', { name: 'A singer’s setlist' })
    ).toBeInTheDocument();
  });

  it('offers none while its songs are still being read', async () => {
    const typing = userEvent.setup();
    render(<ShowPastNights nights={[NIGHT]} readNight={() => new Promise(() => undefined)} />);

    await typing.click(screen.getByRole('button', { expanded: false }));

    expect(screen.queryByTestId('show-night-setlists')).not.toBeInTheDocument();
  });
});
