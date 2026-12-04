/**
 * A show's stats page (`components/show/ShowStats`): what this room has sung over a stretch
 * of nights, as the server counts it.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowStats } from '../../components/show/ShowStats';
import type { ShowStats as Stats } from '../../utils/showStats';
import { assertZeroHorizontalOverflow, setTestViewport } from '../helpers/responsiveTestUtils';
import { A_FRIDAY_NIGHT, quietShowStats, showStats } from '../helpers/statsFixtures';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** What the server answers for each stretch, and what it was asked. */
let answers: Record<string, () => Response | Promise<Response>>;
let asked: URLSearchParams[];

beforeEach(() => {
  asked = [];
  answers = {
    '1': () => json({ ...showStats(1), songs: 20, singers: 12, nights: 1, from_phones: 14 }),
    '7': () => json(showStats(7)),
    '30': () => json(showStats(30)),
    '0': () => json(showStats(0)),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://studio');
      if (url.pathname !== '/api/show/stats') return json({});
      asked.push(url.searchParams);
      return answers[url.searchParams.get('days') ?? '']();
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setTestViewport(1280);
});

function open(props: Partial<React.ComponentProps<typeof ShowStats>> = {}) {
  const onClose = vi.fn();
  const view = render(<ShowStats isOpen onClose={onClose} room="main" {...props} />);
  return { onClose, ...view };
}

const figure = (label: string) => {
  const term = within(screen.getByTestId('show-stats-figures')).getByText(label);
  return term.parentElement as HTMLElement;
};

describe('opening it', () => {
  it("shows tonight's numbers for this room, by this browser's clock", async () => {
    open({ room: 'back-bar' });

    expect(await screen.findByTestId('show-stats-figures')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Show stats' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Tonight' })).toBeChecked();
    expect(figure('Songs sung')).toHaveTextContent('20');
    expect(figure('Singers')).toHaveTextContent('12');
    expect(figure('From phones')).toHaveTextContent('14');
    expect(asked).toHaveLength(1);
    expect(asked[0].get('room')).toBe('back-bar');
    expect(asked[0].get('days')).toBe('1');
    expect(asked[0].get('tz')).toBe(String(-new Date().getTimezoneOffset()));
  });

  it('leaves the nights out of tonight: there is one', async () => {
    open();
    await screen.findByTestId('show-stats-figures');

    expect(within(screen.getByTestId('show-stats-figures')).queryByText('Nights')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Night by night' })).toBeNull();
  });

  it('asks nothing while it is closed', () => {
    open({ isOpen: false });

    expect(asked).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('a stretch of nights', () => {
  it('lists the songs sung most, the artist only where it is the song’s', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('radio', { name: '30 nights' }));

    const songs = await screen.findByRole('list', { name: 'The songs sung most' });
    const rows = within(songs).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Dancing Queen ABBA');
    expect(rows[0]).toHaveTextContent('5 times by 4 singers');
    expect(rows[1]).toHaveTextContent('Neon Skyline The Static');
    // A video's "artist" is the channel that uploaded it
    expect(rows[2]).toHaveTextContent('Wagon Wheel (Karaoke Version)');
    expect(rows[2]).not.toHaveTextContent('Sing King');
    expect(rows[2]).toHaveTextContent('1 time');
    expect(rows[2]).not.toHaveTextContent('by 1');
  });

  it('lists the singers who sang most, and on how many nights', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('radio', { name: '30 nights' }));

    const singers = await screen.findByRole('list', { name: 'The singers who sang most' });
    const rows = within(singers).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Maya');
    expect(rows[0]).toHaveTextContent('6 songs on 3 nights');
    expect(rows[1]).toHaveTextContent('Big Dave');
    expect(rows[1]).toHaveTextContent('4 songs');
    expect(rows[1]).not.toHaveTextContent('night');
  });

  it('lists each night with its name, songs and singers, and the songs a night', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('radio', { name: '30 nights' }));

    const nights = await screen.findByRole('list', { name: 'Each night, the latest first' });
    const rows = within(nights).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Friday karaoke');
    expect(rows[0]).toHaveTextContent('20 songs by 12 singers');
    expect(rows[2]).toHaveTextContent('7 songs by 5 singers');
    expect(figure('Nights')).toHaveTextContent('3');
    expect(figure('Nights')).toHaveTextContent('14 songs a night');
    expect(figure('From phones')).toHaveTextContent('6 songs from your library');
    expect(asked[asked.length - 1]?.get('days')).toBe('30');
  });

  it('draws each bar against the longest in its list', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('radio', { name: '30 nights' }));

    const songs = await screen.findByRole('list', { name: 'The songs sung most' });
    const bars = Array.from(songs.querySelectorAll<HTMLElement>('[aria-hidden="true"] > div'));
    expect(bars.map((bar) => bar.style.width)).toEqual(['100%', '60%', '20%']);
  });

  it('counts everything when asked for all of it, and says since when', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('radio', { name: 'All' }));

    await waitFor(() => expect(asked[asked.length - 1]?.get('days')).toBe('0'));
    expect(await screen.findByRole('heading', { name: 'Night by night' })).toBeInTheDocument();
    expect(screen.getByText(/Songs have been counted here since .*2025/)).toHaveTextContent(
      'A night runs until six in the morning.'
    );
  });

  it('never shows one stretch’s numbers under another’s name', async () => {
    const user = userEvent.setup();
    let answer: (response: Response) => void = () => undefined;
    answers['7'] = () => new Promise<Response>((resolve) => (answer = resolve));
    open();
    await screen.findByTestId('show-stats-figures');

    await user.click(screen.getByRole('radio', { name: '7 nights' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Counting');
    expect(screen.queryByTestId('show-stats-figures')).toBeNull();
    answer(json(showStats(7)));
    expect(await screen.findByTestId('show-stats-figures')).toBeInTheDocument();
    expect(figure('Songs sung')).toHaveTextContent('42');
  });
});

describe('a room nobody has sung in', () => {
  const quiet = (stats: Stats) => () => json(stats);

  it('says so for tonight, and when counting began', async () => {
    answers['1'] = quiet(quietShowStats(1, A_FRIDAY_NIGHT));
    open();

    const empty = await screen.findByTestId('show-stats-empty');
    expect(empty).toHaveTextContent('Nobody has sung tonight yet.');
    expect(empty).toHaveTextContent(/Songs have been counted here since .*2025/);
    expect(screen.queryByTestId('show-stats-figures')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Sung most' })).toBeNull();
  });

  it('says how songs come to be counted where none ever was', async () => {
    const user = userEvent.setup();
    answers['1'] = quiet(quietShowStats(1));
    answers['0'] = quiet(quietShowStats(0));
    open();
    await user.click(await screen.findByRole('radio', { name: 'All' }));

    await waitFor(() =>
      expect(screen.getByTestId('show-stats-empty')).toHaveTextContent('Nobody has sung here yet.')
    );
    expect(screen.getByTestId('show-stats-empty')).toHaveTextContent(
      'Songs are counted from the first one a singer finishes.'
    );
  });
});

describe('when the numbers cannot be read', () => {
  it('says what the server said and reads them again when asked', async () => {
    const user = userEvent.setup();
    answers['1'] = () => json({ detail: 'The show is not signed in.' }, 403);
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('The show is not signed in.');
    expect(screen.queryByRole('status')).toBeNull();

    answers['1'] = () => json(showStats(1));
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('show-stats-figures')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so in plain words when the server cannot be reached', async () => {
    answers['1'] = () => Promise.reject(new TypeError('Failed to fetch'));
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent(/reach the server/i);
  });

  it('takes an answer that is not numbers for no answer', async () => {
    answers['1'] = () => json({ songs: 'many' });
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('The numbers could not be read.');
  });
});

describe('while a show is on behind it', () => {
  it('reads the numbers again once another song has been sung', async () => {
    const view = open({ reloadKey: 1 });
    await screen.findByTestId('show-stats-figures');
    expect(asked).toHaveLength(1);

    answers['1'] = () => json({ ...showStats(1), songs: 21 });
    view.rerender(<ShowStats isOpen onClose={view.onClose} room="main" reloadKey={2} />);

    await waitFor(() => expect(figure('Songs sung')).toHaveTextContent('21'));
    expect(asked).toHaveLength(2);
  });

  it('closes from its footer and from its corner', async () => {
    const user = userEvent.setup();
    const { onClose } = open();
    await screen.findByTestId('show-stats-figures');

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Close show stats' }));

    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('on a phone', () => {
  it('fits the screen, with every control large enough to press', async () => {
    const user = userEvent.setup();
    setTestViewport(375);
    open();
    await user.click(await screen.findByRole('radio', { name: '30 nights' }));
    await screen.findByRole('heading', { name: 'Night by night' });

    const dialog = screen.getByRole('dialog', { name: 'Show stats' });
    assertZeroHorizontalOverflow(dialog, 375);
    for (const control of within(dialog).getAllByRole('radio')) {
      expect(control.className).toMatch(/min-h-\[44px\]|h-11|min-h-11/);
    }
  });
});
