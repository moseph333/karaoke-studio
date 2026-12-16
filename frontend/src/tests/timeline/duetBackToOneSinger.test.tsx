/**
 * A song that is not a duet goes back to one singer in one press: a button inside Duet
 * parts while some line has another singer, and the same thing from the palette and from
 * Help's fix for lines in two colours. It is one edit that Undo takes back.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CommandPaletteProvider } from '../../components/commandPalette/CommandPaletteProvider';
import { useCommandPalette } from '../../components/commandPalette/context';
import { DuetAssignmentModal } from '../../components/timeline/DuetAssignmentModal';
import { useLyricEditorState } from '../../hooks/useLyricEditorState';
import { ToastProvider } from '../../hooks/useToast';
import { useTimelineCommands } from '../../hooks/useTimelineCommands';
import { PROBLEMS } from '../../utils/troubleshooting';
import type { BulkAssignOptions, LyricLine } from '../../types';

const duet: LyricLine[] = [
  { id: 1, text: 'Buddy you are a boy', start_time: 1, end_time: 4, words: [] },
  {
    id: 2,
    text: 'Playing in the street',
    start_time: 4,
    end_time: 7,
    words: [],
    singer: 'singer2',
  },
  {
    id: 3,
    text: 'You got mud on your face',
    start_time: 7,
    end_time: 10,
    words: [],
    singer: 'both',
  },
  { id: 4, text: 'Kicking your can', start_time: 10, end_time: 13, words: [], singer: 'singer2' },
];
const solo: LyricLine[] = duet.map(({ singer: _singer, ...line }) => line);
const everyLineToSinger1: BulkAssignOptions = {
  mode: 'range',
  startLineIndex: 0,
  endLineIndex: 3,
  singer: 'singer1',
};

function renderModal(lines: LyricLine[]) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(<DuetAssignmentModal isOpen onClose={onClose} lines={lines} onApply={onApply} />);
  return { onApply, onClose };
}

const Commands: React.FC<{
  lines: LyricLine[];
  onAssignSingers: (options: BulkAssignOptions) => void;
  onResult: (ran: boolean) => void;
}> = ({ lines, onAssignSingers, onResult }) => {
  useTimelineCommands({
    lines,
    hasUnsavedChanges: false,
    canUndo: false,
    canRedo: false,
    isTapToSyncActive: false,
    reviewCount: 0,
    filter: 'all',
    onSave: vi.fn(),
    onDiscard: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onOpenOffset: vi.fn(),
    onOpenDuet: vi.fn(),
    onAssignSingers,
    onOpenReplace: vi.fn(),
    onToggleTapToSync: vi.fn(),
    onFilterChange: vi.fn(),
    onAddLine: vi.fn(),
    onGoToLine: vi.fn(),
  });
  const palette = useCommandPalette();
  return (
    <button
      type="button"
      onClick={() => onResult(Boolean(palette?.runCommand('lyrics-one-singer')))}
    >
      Run
    </button>
  );
};

async function runOneSinger(lines: LyricLine[]) {
  const onAssignSingers = vi.fn();
  const onResult = vi.fn();
  render(
    <CommandPaletteProvider>
      <Commands lines={lines} onAssignSingers={onAssignSingers} onResult={onResult} />
    </CommandPaletteProvider>
  );
  await userEvent.click(screen.getByRole('button', { name: 'Run' }));
  return { onAssignSingers, onResult };
}

describe('setting a song back to one singer', () => {
  it('is one press inside Duet parts while a line has another singer', async () => {
    const { onApply, onClose } = renderModal(duet);
    expect(screen.getByTestId('duet-one-singer')).toHaveTextContent(
      'Not a duet? Every line can go back to Singer 1.'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Make it one singer' }));
    expect(onApply).toHaveBeenCalledWith(everyLineToSinger1);
    expect(onClose).toHaveBeenCalled();
  });

  it('is not offered in Duet parts when every line already has one singer', () => {
    renderModal(solo);
    expect(screen.queryByRole('button', { name: 'Make it one singer' })).toBeNull();
  });

  it('is one press from the palette', async () => {
    const { onAssignSingers, onResult } = await runOneSinger(duet);
    expect(onAssignSingers).toHaveBeenCalledWith(everyLineToSinger1);
    expect(onResult).toHaveBeenCalledWith(true);
  });

  it('is not in the palette when every line already has one singer', async () => {
    const { onAssignSingers, onResult } = await runOneSinger(solo);
    expect(onAssignSingers).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith(false);
  });

  it('is one edit in the editor that says what it did, and Undo brings the parts back', () => {
    const { result } = renderHook(
      () =>
        useLyricEditorState({ lines: duet, currentTime: 0, duration: 60, onSaveLines: vi.fn() }),
      { wrapper: ToastProvider }
    );
    act(() => result.current.handleBulkAssignSinger(everyLineToSinger1));
    expect(result.current.editableLines.map((l) => l.singer ?? 'singer1')).toEqual(
      Array(4).fill('singer1')
    );
    // Not "Duet parts assigned", which is the opposite of what was asked for
    expect(screen.getByText('Every line is Singer 1 again')).toBeInTheDocument();
    expect(screen.queryByText('Duet parts assigned')).toBeNull();
    act(() => result.current.handleUndo());
    expect(result.current.editableLines.map((l) => l.singer)).toEqual(duet.map((l) => l.singer));
  });

  it('is what Help suggests for a song that is not a duet', () => {
    const problem = PROBLEMS.find((p) => p.id === 'not-a-duet');
    expect(problem?.symptom).toBe('It is not a duet, but lines have two colours');
    expect(problem?.actions).toEqual(['one-singer']);
  });
});
