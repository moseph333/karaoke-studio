/**
 * The sheet page (`/?sheet=<song id>`): what a player reads, the options that change the
 * sheet alone, printing, the way back, and fixing chords by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SheetPage } from '../../components/sheet/SheetPage';
import type { Sheet } from '../../utils/sheet';
import { sheetOf, storedChords } from './sheetFixtures';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Server {
  sheet: (params: URLSearchParams) => Sheet | Response;
  chords: ReturnType<typeof storedChords>;
  saved: unknown[];
  asked: string[];
  /** What a save is answered with instead of being taken, while set. */
  refuse: (() => Response) | null;
  /** The sheet is not answered until this settles, while set (a slow connection). */
  hold: Promise<void> | null;
}

function serve(sheet: Server['sheet'] = () => sheetOf()): Server {
  const server: Server = {
    sheet,
    chords: storedChords(),
    saved: [],
    asked: [],
    refuse: null,
    hold: null,
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://studio.test');
    if (url.pathname === '/api/auth/status') return json({ auth_required: false });
    if (url.pathname === '/api/project/song-1/sheet') {
      server.asked.push(url.search);
      if (server.hold) await server.hold;
      const found = server.sheet(url.searchParams);
      return found instanceof Response ? found : json(found);
    }
    if (url.pathname === '/api/project/song-1/chords') {
      if (init?.method === 'POST') {
        if (server.refuse) return server.refuse();
        const body = JSON.parse(String(init.body));
        server.saved.push(body.chords);
        server.chords = body.chords;
        return json({ status: 'ok', chords: body.chords });
      }
      return json({ project_id: 'song-1', chords: server.chords });
    }
    return json({});
  });
  return server;
}

async function open() {
  render(<SheetPage songId="song-1" />);
  await screen.findByTestId('sheet-paper');
}

const shape = (chords: unknown) =>
  (chords as { chord: string; start: number; end: number }[]).map(
    (c) => `${c.chord}@${c.start}-${c.end}`
  );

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
    // Set by an effect once the sheet is drawn
    await waitFor(() => expect(document.title).toBe('City Lights: chords and lyrics'));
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

describe('fixing the chords by hand', () => {
  async function openFixing(
    server = serve((params) =>
      sheetOf({ mode: (params.get('chords') as Sheet['mode']) ?? 'plain' })
    )
  ) {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Fix the chords' }));
    // Every chord becomes a button once the stored chords are in
    await screen
      .findByRole('button', { name: 'G: change this chord', hidden: false })
      .catch(() => null);
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /: change this chord$/ }).length
      ).toBeGreaterThan(0)
    );
    return server;
  }

  it('shows the chords in full while they are fixed, whatever was chosen', async () => {
    const server = await openFixing();

    expect(server.asked).toContain('?chords=full');
    expect(screen.getByText(/Every\s+change is saved at once/)).toBeInTheDocument();
  });

  it('renames one chord', async () => {
    const server = await openFixing();

    fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[0]);
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByLabelText('The chord');
    expect(field).toHaveValue('Fmaj7');
    fireEvent.change(field, { target: { value: 'F' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));

    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(shape(server.saved[0])).toEqual([
      'C@0-8',
      'F@8-11',
      'G@11-13',
      'Fmaj7@13-20',
      'G@20-27',
    ]);
    expect(await screen.findByText('Fmaj7 is now F.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renames every chord of that name at once', async () => {
    const server = await openFixing();

    fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('The chord'), { target: { value: 'F' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change all 2 Fmaj7 chords to F' }));

    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(shape(server.saved[0])).toEqual(['C@0-8', 'F@8-11', 'G@11-13', 'F@13-20', 'G@20-27']);
  });

  it('removes a chord: the one before sounds on', async () => {
    const server = await openFixing();

    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));

    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(shape(server.saved[0])).toEqual(['C@0-8', 'Fmaj7@8-13', 'Fmaj7@13-20', 'G@20-27']);
  });

  it('moves a chord one word later', async () => {
    const server = await openFixing();

    // Fmaj7 starts on "are" (8 s); the next word, "humming", starts at 9 s
    fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'One word later' }));

    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(shape(server.saved[0]).slice(0, 2)).toEqual(['C@0-9', 'Fmaj7@9-11']);
    expect(await screen.findByText('Fmaj7 now starts on “humming”.')).toBeInTheDocument();
  });

  it('does not offer a move the chord cannot make', async () => {
    // G on "down" (11 s) is over at 11.8 s, before "the" (12 s) begins: it cannot start
    // there. The press used to close the dialog and change nothing, without a word.
    const server = serve((params) =>
      sheetOf({ mode: (params.get('chords') as Sheet['mode']) ?? 'plain' })
    );
    server.chords = storedChords().map((c) => (c.id === 'chord-2' ? { ...c, end: 11.8 } : c));
    await openFixing(server);

    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);

    expect(await screen.findByRole('button', { name: 'One word later' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'One word earlier' })).toBeEnabled();
  });

  it('adds a chord at a word', async () => {
    const server = await openFixing();

    fireEvent.click(screen.getByRole('button', { name: 'lights: add a chord here' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('The new chord'), { target: { value: 'Am' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add the chord' }));

    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(shape(server.saved[0]).slice(0, 3)).toEqual(['C@0-7', 'Am@7-8', 'Fmaj7@8-11']);
  });

  it('undoes the last change', async () => {
    const server = await openFixing();
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toBeDisabled();

    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));
    await waitFor(() => expect(server.saved).toHaveLength(1));
    await waitFor(() => expect(undo).toBeEnabled());
    fireEvent.click(undo);

    await waitFor(() => expect(server.saved).toHaveLength(2));
    expect(shape(server.saved[1])).toEqual(shape(storedChords()));
    expect(await screen.findByText('The last change is undone.')).toBeInTheDocument();
  });

  it('takes no press on the old sheet while the changed one is on its way', async () => {
    // After a chord is removed every later chord has another place in the stored list, so
    // a press on the sheet as it was would change the chord next to the one pressed
    const server = await openFixing();
    let release = () => {};
    server.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));
    expect(await screen.findByText('G is removed.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'lights: add a chord here' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    server.hold = null;
    await act(async () => {
      release();
    });
    await waitFor(() => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[0]);
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  it('takes up chords changed somewhere else when the page is come back to', async () => {
    // The sheet left open in one tab while the studio, in another, fixed a chord: the next
    // change here was built on the chords this page had read, and saved over the other
    const server = await openFixing();
    fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled());
    const drawn = server.asked.length;

    server.chords = server.chords.map((c) => (c.start === 20 ? { ...c, chord: 'Am' } : c));
    fireEvent.focus(window);

    expect(
      await screen.findByText(
        'The chords were changed somewhere else. The sheet shows them as they are now.'
      )
    ).toBeInTheDocument();
    await waitFor(() => expect(server.asked.length).toBe(drawn + 1));
    // An Undo would put back the chords from before the other change
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

    fireEvent.click(screen.getAllByRole('button', { name: 'C: change this chord' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('The chord'), { target: { value: 'C6' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    await waitFor(() => expect(server.saved).toHaveLength(2));
    expect(shape(server.saved[1])).toContain('Am@20-27');
  });

  it('says nothing on coming back to chords nobody else changed', async () => {
    const server = await openFixing();
    const drawn = server.asked.length;

    fireEvent.focus(window);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(screen.getByTestId('sheet-said')).toHaveTextContent('');
    expect(server.asked.length).toBe(drawn);
  });

  it('can still undo a change after an Undo that could not be saved', async () => {
    const server = await openFixing();
    const undo = screen.getByRole('button', { name: 'Undo' });
    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));
    await waitFor(() => expect(undo).toBeEnabled());

    server.refuse = () => json({ detail: 'This server is out of room' }, 507);
    fireEvent.click(undo);
    expect(await screen.findByText('This server is out of room')).toBeInTheDocument();
    await waitFor(() => expect(undo).toBeEnabled());

    server.refuse = null;
    fireEvent.click(undo);
    await waitFor(() => expect(server.saved).toHaveLength(2));
    expect(shape(server.saved[1])).toEqual(shape(storedChords()));
    await waitFor(() => expect(undo).toBeDisabled());
  });

  it('stores a chord typed on a moved sheet in the song own key', async () => {
    const server = serve((params) => {
      const moved = Number(params.get('semitones') ?? 0);
      return sheetOf({ semitones: moved, mode: 'full' });
    });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Sheet key one semitone up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sheet key one semitone up' }));
    await waitFor(() => expect(server.asked).toContain('?semitones=2'));
    fireEvent.click(screen.getByRole('button', { name: 'Fix the chords' }));
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /: change this chord$/ }).length
      ).toBeGreaterThan(0)
    );

    // Two up from C major the player hears D major and types a chord of that key
    fireEvent.click(screen.getByRole('button', { name: 'lights: add a chord here' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('The new chord'), { target: { value: 'Bm' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add the chord' }));

    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(shape(server.saved[0])[1]).toBe('Am@7-8');
  });

  it('says so when a change cannot be saved, and keeps the dialog open', async () => {
    const server = await openFixing();
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://studio.test');
      if (init?.method === 'POST') return json({ detail: 'This server is out of room' }, 507);
      if (url.pathname.endsWith('/sheet')) return json(sheetOf({ mode: 'full' }));
      return json({ project_id: 'song-1', chords: server.chords });
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));

    expect(await screen.findByText('This server is out of room')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
  it('offers to draw the sheet again when a saved change could not be drawn', async () => {
    // The save goes through and the fetch that draws the changed sheet does not: the page
    // took no press after that and offered no way on
    let down = false;
    const server = serve((params) =>
      down
        ? json({ detail: 'The server is restarting' }, 503)
        : sheetOf({ mode: (params.get('chords') as Sheet['mode']) ?? 'plain' })
    );
    await openFixing(server);

    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);
    down = true;
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));

    expect(await screen.findByTestId('sheet-not-drawn')).toHaveTextContent(
      'The change is saved, but the sheet could not be drawn again. The server is restarting'
    );
    expect(server.saved).toHaveLength(1);
    expect(screen.getByTestId('sheet-paper-state')).toHaveAttribute('aria-busy', 'true');
    // The sheet on screen is still the old one: a press on it is not taken
    fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Draw the sheet again' }));

    await waitFor(() => expect(screen.queryByTestId('sheet-not-drawn')).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByTestId('sheet-paper-state')).toHaveAttribute('aria-busy', 'false')
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[0]);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('offers to draw the sheet again when a chosen key did not come', async () => {
    let down = false;
    serve(() => (down ? json({ detail: 'The server is restarting' }, 503) : sheetOf()));
    await open();

    down = true;
    fireEvent.click(screen.getByRole('button', { name: 'Sheet key one semitone up' }));
    expect(await screen.findByTestId('sheet-not-drawn')).toHaveTextContent(
      /^The server is restarting/
    );

    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Draw the sheet again' }));
    await waitFor(() => expect(screen.queryByTestId('sheet-not-drawn')).not.toBeInTheDocument());
  });
  it('reads the chords again when fixing is switched back on, so a change made elsewhere is kept', async () => {
    // Fix a chord, switch fixing off to read, and meanwhile the studio renames a chord in
    // another tab: the next save from this page sent its old list and undid that rename
    const server = await openFixing();
    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: 'Fix the chords' }));
    server.chords = server.chords.map((c, i) => (i === 0 ? { ...c, chord: 'Csus4' } : c));
    fireEvent.click(screen.getByRole('button', { name: 'Fix the chords' }));

    expect(
      await screen.findByText(
        'The chords were changed somewhere else. The sheet shows them as they are now.'
      )
    ).toBeInTheDocument();
    // The undo steps are whole lists from before the other change
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await waitFor(() =>
      expect(screen.getByTestId('sheet-paper-state')).toHaveAttribute('aria-busy', 'false')
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Fmaj7: change this chord' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('The chord'), { target: { value: 'F' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));

    await waitFor(() => expect(server.saved).toHaveLength(2));
    expect((server.saved[1] as { chord: string }[])[0].chord).toBe('Csus4');
  });

  it('keeps its undo steps when fixing is switched back on to chords nobody else changed', async () => {
    const server = await openFixing();
    fireEvent.click(screen.getAllByRole('button', { name: 'G: change this chord' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove this chord' }));
    await waitFor(() => expect(server.saved).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: 'Fix the chords' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fix the chords' }));

    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /: change this chord$/ }).length
      ).toBeGreaterThan(0)
    );
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    expect(screen.getByTestId('sheet-said')).toHaveTextContent('');
  });
});
