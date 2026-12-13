/**
 * While YouTube downloads fail on the server, the home screen says so above the search,
 * before anybody pastes a link that would fail, and offers an audio file and the demo song.
 * When the server says nothing is wrong, or cannot be asked, there is no notice.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';

function serve(status: { downloads_failing: boolean; search_failing: boolean } | 'down') {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/api/youtube/status')) {
      if (status === 'down') return new Response('', { status: 500 });
      return new Response(JSON.stringify(status), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
}

const renderHome = (onTryDemo?: () => void) =>
  render(
    <TrackSearch
      onSelectTrack={vi.fn()}
      isLoading={false}
      currentUser="Alex"
      onTryDemo={onTryDemo}
    />
  );

describe('The heads-up while YouTube downloads fail', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows above the search when the server says downloads fail', async () => {
    serve({ downloads_failing: true, search_failing: false });
    renderHome(vi.fn());

    const notice = await screen.findByTestId('youtube-trouble-notice');
    expect(notice).toHaveTextContent(/YouTube isn.t letting this server download songs/);
    expect(
      notice.compareDocumentPosition(screen.getByRole('search')) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('opens the audio file upload', async () => {
    serve({ downloads_failing: true, search_failing: false });
    renderHome();

    await userEvent.click(await screen.findByRole('button', { name: 'Upload a song file' }));

    expect(screen.queryByRole('search')).not.toBeInTheDocument();
    expect(screen.queryByTestId('youtube-trouble-notice')).not.toBeInTheDocument();
  });

  it('opens the demo song', async () => {
    serve({ downloads_failing: true, search_failing: false });
    const onTryDemo = vi.fn();
    renderHome(onTryDemo);

    await userEvent.click(await screen.findByTestId('youtube-trouble-demo'));

    expect(onTryDemo).toHaveBeenCalledTimes(1);
  });

  it('is not there when downloads work', async () => {
    const fetchSpy = serve({ downloads_failing: false, search_failing: true });
    renderHome(vi.fn());

    await waitFor(() =>
      expect(
        fetchSpy.mock.calls.some(([input]) => String(input).includes('/api/youtube/status'))
      ).toBe(true)
    );
    expect(screen.queryByTestId('youtube-trouble-notice')).not.toBeInTheDocument();
  });

  it('is not there when the server cannot be asked', async () => {
    const fetchSpy = serve('down');
    renderHome(vi.fn());

    await waitFor(() =>
      expect(
        fetchSpy.mock.calls.some(([input]) => String(input).includes('/api/youtube/status'))
      ).toBe(true)
    );
    expect(screen.queryByTestId('youtube-trouble-notice')).not.toBeInTheDocument();
  });
});
