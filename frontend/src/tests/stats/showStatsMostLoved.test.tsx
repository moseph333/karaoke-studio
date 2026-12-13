/**
 * The songs guests loved most, on a show's stats page (`components/show/ShowStats`): how many
 * people loved each and who sang it, never who loved it.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ShowStats } from '../../components/show/ShowStats';
import { parseShowStats, type ShowStats as Stats } from '../../utils/showStats';
import { A_FRIDAY_NIGHT, showStats } from '../helpers/statsFixtures';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

const LOVED: Stats['top_loved'] = [
  {
    singer: 'Maya & Big Dave',
    title: 'Islands in the Stream (Karaoke Version)',
    artist: 'Sing King',
    source: 'youtube',
    loves: 6,
    sung_at: A_FRIDAY_NIGHT,
  },
  {
    singer: 'Maya',
    title: 'Neon Skyline',
    artist: 'The Static',
    source: 'library',
    loves: 1,
    sung_at: A_FRIDAY_NIGHT - 600,
  },
];

let answer: Stats;

beforeEach(() => {
  answer = { ...showStats(1), top_loved: LOVED };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => json(answer))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the songs loved most', () => {
  it('lists each with who sang it and how many people loved it', async () => {
    render(<ShowStats isOpen onClose={vi.fn()} room="main" />);

    expect(await screen.findByRole('heading', { name: 'Most loved' })).toBeInTheDocument();
    const rows = within(
      screen.getByRole('list', { name: 'The songs guests loved most' })
    ).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Islands in the Stream (Karaoke Version)');
    expect(rows[0]).toHaveTextContent('Maya & Big Dave');
    expect(rows[0]).toHaveTextContent('6 loves');
    expect(rows[1]).toHaveTextContent('1 love');
  });

  it('is left out where nobody loved a song', async () => {
    answer = { ...showStats(1), top_loved: [] };
    render(<ShowStats isOpen onClose={vi.fn()} room="main" />);

    await screen.findByTestId('show-stats-figures');
    expect(screen.queryByRole('heading', { name: 'Most loved' })).toBeNull();
  });

  it('reads an older server, and rows that are not songs, as none', () => {
    const { top_loved: _left, ...older } = showStats(7);

    expect(parseShowStats(older)?.top_loved).toEqual([]);
    expect(
      parseShowStats({ ...older, top_loved: [{ title: '', loves: 2 }, { title: 'Halo' }] })
        ?.top_loved
    ).toEqual([]);
    expect(parseShowStats({ ...older, top_loved: LOVED })?.top_loved).toEqual(LOVED);
  });
});
