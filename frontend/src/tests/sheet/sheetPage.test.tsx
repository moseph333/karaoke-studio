/**
 * The sheet page (`/?sheet=<song id>`): what a player reads, the options that change the
 * sheet alone, printing and the way back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SheetPage } from '../../components/sheet/SheetPage';
import type { Sheet } from '../../utils/sheet';
import { sheetOf } from './sheetFixtures';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Server {
  sheet: (params: URLSearchParams) => Sheet | Response;
  asked: string[];
}

function serve(sheet: Server['sheet'] = () => sheetOf()): Server {
  const server: Server = { sheet, asked: [] };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://studio.test');
    if (url.pathname === '/api/auth/status') return json({ auth_required: false });
    if (url.pathname === '/api/project/song-1/sheet') {
      server.asked.push(url.search);
      const found = server.sheet(url.searchParams);
      return found instanceof Response ? found : json(found);
    }
    return json({});
  });
  return server;
}

async function open() {
  render(<SheetPage songId="song-1" />);
  await screen.findByTestId('sheet-paper');
}

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('reading the sheet', () => {
  it('shows the song, its key line and each chord with its word', async () => {
    serve();
    await open();

    expect(screen.getByRole('heading', { level: 1, name: 'City Lights' })).toBeInTheDocument();
    expect(screen.getByText('The Night Owls')).toBeInTheDocument();
    expect(screen.getByTestId('sheet-key-line')).toHaveTextContent('Key: C major.');
    expect(screen.getByText(/read from the recording and may be wrong/)).toBeInTheDocument();

    const units = screen.getAllByTestId('sheet-word').map((unit) => unit.textContent);
    // A word that starts a chord carries it; the others only their own text
    expect(units.slice(0, 4)).toEqual(['CCity', 'lights', 'Fmaj7are', 'humming']);
    expect(screen.getByTestId('sheet-part')).toHaveTextContent('Maya');
    expect(screen.getByTestId('sheet-romaji')).toHaveTextContent('daun za abenyu');
    expect(screen.getByTestId('sheet-intro')).toHaveTextContent('IntroC');
    expect(screen.getByTestId('sheet-break')).toHaveTextContent('BreakFmaj7G');
    expect(document.title).toBe('City Lights: chords and lyrics');
  });

  it('asks for the song as it is set in Audio mix: plain chords, no key, no capo', async () => {
    const server = serve();
    await open();

    expect(server.asked).toEqual(['']);
    expect(screen.getByRole('radio', { name: 'Plain' })).toBeChecked();
  });

  it('leads back to the song in this window', async () => {
    serve();
    await open();

    const back = screen.getByRole('link', { name: 'Back to the song' });
    expect(back.getAttribute('href')).toMatch(/\?project=song-1$/);
    expect(back).not.toHaveAttribute('target');
  });

  it('prints with the browser, and keeps its controls off the paper', async () => {
    serve();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await open();

    fireEvent.click(screen.getByRole('button', { name: 'Print' }));

    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('sheet-controls').className).toContain('print:hidden');
    // Paper colours are the sheet's own, whatever the app's
    expect(screen.getByTestId('sheet-paper')).toHaveStyle({ color: 'rgb(0, 0, 0)' });
  });

  it('offers the same sheet as a text download, with the options chosen', async () => {
    serve((params) => sheetOf({ capo: Number(params.get('capo') ?? 0) }));
    await open();

    fireEvent.change(screen.getByLabelText('Capo'), { target: { value: '2' } });
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Download as text' }).getAttribute('href')).toBe(
        '/api/project/song-1/export/chord-sheet?capo=2'
      )
    );
  });
});

describe('the options change the sheet alone', () => {
  it('asks again for full chords and for lyrics only', async () => {
    const server = serve((params) =>
      sheetOf({ mode: (params.get('chords') as Sheet['mode']) ?? 'plain' })
    );
    await open();

    fireEvent.click(screen.getByRole('radio', { name: 'Full' }));
    await waitFor(() => expect(server.asked).toContain('?chords=full'));

    fireEvent.click(screen.getByRole('radio', { name: 'Lyrics only' }));
    await waitFor(() => expect(server.asked).toContain('?chords=none'));
    await waitFor(() =>
      expect(screen.getByTestId('sheet-paper')).toHaveAttribute('data-mode', 'none')
    );
    // Lyrics alone have no capo to choose
    expect(screen.queryByLabelText('Capo')).not.toBeInTheDocument();
  });

  it('moves the sheet key by semitones and says the key it is in', async () => {
    const server = serve((params) => {
      const moved = Number(params.get('semitones') ?? 0);
      return sheetOf({
        semitones: moved,
        key: {
          name: moved === 1 ? 'Db Major' : 'C Major',
          own: 'C Major',
          source: 'chords',
          sure: true,
          shapes: null,
        },
      });
    });
    await open();
    expect(screen.getByTestId('sheet-key')).toHaveTextContent('C major');

    fireEvent.click(screen.getByRole('button', { name: 'Sheet key one semitone up' }));

    await waitFor(() => expect(server.asked).toContain('?semitones=1'));
    await waitFor(() =>
      expect(screen.getByTestId('sheet-key')).toHaveTextContent('D flat major1 semitone up')
    );
  });

  it('offers the capo that gives open shapes, and takes it on a press', async () => {
    const server = serve((params) =>
      sheetOf({
        capo: Number(params.get('capo') ?? 0),
        capo_suggestion: { capo: 3, key: 'C Major', chords: ['C', 'F', 'G', 'Am'] },
      })
    );
    await open();

    fireEvent.click(screen.getByRole('button', { name: 'Capo 3 gives C, F, G, Am' }));

    await waitFor(() => expect(server.asked).toContain('?capo=3'));
    await waitFor(() => expect(screen.getByLabelText('Capo')).toHaveValue('3'));
    // Taken: it is not offered again
    expect(screen.queryByTestId('sheet-capo-suggestion')).not.toBeInTheDocument();
  });
});

describe('when the sheet cannot be shown', () => {
  it('says a song that is gone is not in the library', async () => {
    serve(() => json({ detail: 'Project not found' }, 404));
    render(<SheetPage songId="song-1" />);

    expect(await screen.findByText('This song is not in the library.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the song' })).toBeInTheDocument();
  });

  it('says what the server said, and tries again on a press', async () => {
    let fail = true;
    serve(() =>
      fail ? json({ detail: 'This song has no lyrics or chords yet' }, 400) : sheetOf()
    );
    render(<SheetPage songId="song-1" />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This song has no lyrics or chords yet'
    );
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('sheet-paper')).toBeInTheDocument();
  });

  it('asks for the studio sign-in, and opens the sheet once signed in', async () => {
    let signedIn = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://studio.test');
      if (url.pathname === '/api/auth/status') {
        return json({ auth_required: true, authenticated: signedIn });
      }
      if (url.pathname === '/api/auth/login') {
        signedIn = true;
        return json({ token: 'session-token', username: 'Maya' });
      }
      if (url.pathname === '/api/project/song-1/sheet') {
        return signedIn ? json(sheetOf()) : json({ detail: 'Unauthorized' }, 401);
      }
      return json({});
    });
    render(<SheetPage songId="song-1" />);

    expect(await screen.findByText('Sign in to read this sheet.')).toBeInTheDocument();
    const gate = await screen.findByRole('dialog');
    fireEvent.change(within(gate).getByLabelText(/name/i), { target: { value: 'Maya' } });
    fireEvent.change(within(gate).getByLabelText(/passphrase/i), { target: { value: 'secret' } });
    await act(async () => {
      fireEvent.submit(gate.querySelector('form')!);
    });

    expect(await screen.findByTestId('sheet-paper')).toBeInTheDocument();
  });
});
