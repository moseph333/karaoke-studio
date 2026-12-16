/**
 * The ways to the sheet: the chord bar's button and Export's section, both through the
 * palette's command (which asks about unsaved lyric edits before leaving the studio).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChordBar } from '../../components/ChordBar';
import { ExportSheetSection } from '../../components/export/ExportSheetSection';
import {
  CommandPaletteContext,
  type CommandPaletteContextValue,
} from '../../components/commandPalette/context';
import { OPEN_SHEET_COMMAND } from '../../utils/sheetLink';
import type { ProjectState } from '../../types';

const chords = [
  { id: 'c0', start: 0, end: 4, chord: 'C' },
  { id: 'c1', start: 4, end: 8, chord: 'N' },
  { id: 'c2', start: 8, end: 12, chord: 'G' },
];
const project = {
  id: 'song-1',
  title: 'City Lights',
  artist: 'The Night Owls',
  status: 'ready',
  lines: [],
  chords,
} as unknown as ProjectState;

function palette(runCommand: (id: string) => boolean): CommandPaletteContextValue {
  return {
    isOpen: false,
    open: () => {},
    close: () => {},
    toggle: () => {},
    registerCommands: () => () => {},
    registerSource: () => () => {},
    runCommand,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the chord bar', () => {
  it('has a way to the sheet where one is given', () => {
    const onOpenSheet = vi.fn();
    render(<ChordBar chords={chords} currentTime={1} onOpenSheet={onOpenSheet} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sheet: open the chord and lyric sheet' }));

    expect(onOpenSheet).toHaveBeenCalledTimes(1);
  });

  it('has none on a stage that only watches (a show, the stage window)', () => {
    render(<ChordBar chords={chords} currentTime={1} />);

    expect(screen.queryByTestId('chord-bar-sheet')).not.toBeInTheDocument();
  });
});

describe("Export's sheet section", () => {
  it('opens the sheet through the palette command, which asks about unsaved edits', () => {
    const runCommand = vi.fn(() => true);
    render(
      <CommandPaletteContext.Provider value={palette(runCommand)}>
        <ExportSheetSection project={project} semitones={0} />
      </CommandPaletteContext.Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open the sheet' }));

    expect(runCommand).toHaveBeenCalledWith(OPEN_SHEET_COMMAND);
  });

  it('says in words which key the sheet opens in, and how many chords it has', () => {
    const { rerender } = render(<ExportSheetSection project={project} semitones={0} />);
    expect(
      screen.getByText(/in the key you have\s+set \(the song’s own key\)/)
    ).toBeInTheDocument();
    // "No chord" stretches are not chords
    expect(screen.getByText('2 chords')).toBeInTheDocument();

    rerender(<ExportSheetSection project={project} semitones={-1} />);
    expect(screen.getByText(/\(1 semitone down\)/)).toBeInTheDocument();
    expect(screen.queryByText(/\bst\)/)).not.toBeInTheDocument();
  });

  it('downloads the plain-text sheet in the key that is set', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response('City Lights\n', {
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition': `attachment; filename="x.txt"; filename*=UTF-8''City%20Lights%20%28Chords%29.txt`,
          },
        })
    );
    const created = vi.fn(() => 'blob:sheet');
    Object.assign(window.URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicked.push(this.download);
    });
    render(<ExportSheetSection project={project} semitones={2} />);

    fireEvent.click(screen.getByRole('button', { name: /Download as text/ }));

    await vi.waitFor(() => expect(clicked).toEqual(['City Lights (Chords).txt']));
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      '/api/project/song-1/export/chord-sheet?semitones=2'
    );
  });

  it('says so when the download fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ detail: 'This song has no lyrics or chords yet' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    render(<ExportSheetSection project={project} semitones={0} />);

    fireEvent.click(screen.getByRole('button', { name: /Download as text/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This song has no lyrics or chords yet'
    );
  });
});
