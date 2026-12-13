/**
 * Somebody who came to host a karaoke night finds "Run a show" on the home screen's first
 * screen: a row of its own under the headline, before the song search, for first-time and
 * returning visitors alike. It used to be a small button beside Refresh, below the library's
 * heading, which hosts missed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';
import { openShow } from '../../utils/stageWindowOpen';

vi.mock('../../utils/stageWindowOpen', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/stageWindowOpen')>()),
  openShow: vi.fn(),
}));

function serveEmptyLibrary() {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(
      async () =>
        new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
    );
}

const renderHome = () =>
  render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} currentUser="Alex" />);

/** Whether `a` comes before `b` in the page. */
const comesBefore = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('Run a show on the home screen', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(openShow).mockClear();
    localStorage.clear();
    serveEmptyLibrary();
  });

  it('is a row of its own under the headline, before the song search', () => {
    renderHome();
    const band = screen.getByRole('region', { name: 'Running karaoke tonight?' });
    const headline = screen.getByRole('heading', { level: 1 });
    const search = screen.getByRole('search');

    expect(comesBefore(headline, band)).toBe(true);
    expect(comesBefore(band, search)).toBe(true);
    expect(within(band).getByRole('button', { name: 'Run a show' })).toBeInTheDocument();
  });

  it('is there for a returning visitor too, whose headline is compact', () => {
    localStorage.setItem('karaoke_has_songs', '1');
    renderHome();
    const band = screen.getByRole('region', { name: 'Running karaoke tonight?' });
    expect(comesBefore(band, screen.getByRole('search'))).toBe(true);
  });

  it('is the one way to the host screen on the page, not one beside Refresh as well', () => {
    renderHome();
    expect(screen.getAllByRole('button', { name: 'Run a show' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Refresh' }).parentElement).not.toContainElement(
      screen.getByRole('button', { name: 'Run a show' })
    );
  });

  it('opens the host screen', async () => {
    const user = userEvent.setup();
    renderHome();
    await user.click(screen.getByRole('button', { name: 'Run a show' }));
    expect(openShow).toHaveBeenCalledTimes(1);
  });

  it('keeps the yellow for the song search, as the one action that moves a song forward', () => {
    renderHome();
    const button = screen.getByRole('button', { name: 'Run a show' });
    expect(button.className).not.toMatch(/bg-theme-accent/);
    expect(button).toHaveAttribute('data-guide', 'run-show');
  });
});
