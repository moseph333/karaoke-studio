/**
 * Renaming a waiting singer from their row: two people who came in under one name are told
 * apart by the host, in the row, with the keyboard or a pointer, and the focus stays on the
 * row's own button.
 */

import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShowQueueList, type ShowQueueListProps } from '../../components/show/ShowQueueList';
import type { ShowEntry } from '../../utils/showQueue';

const entry = (id: string, singer: string, status: ShowEntry['status'] = 'waiting'): ShowEntry => ({
  id,
  singer,
  status,
  source: { kind: 'library', projectId: 'demo', title: 'Neon Skyline', artist: 'The Static' },
});

const props = (over: Partial<ShowQueueListProps> = {}): ShowQueueListProps => ({
  waiting: [entry('e1', 'Alex'), entry('e2', 'Chris')],
  finished: [],
  videos: {},
  busy: false,
  onStart: vi.fn(),
  onMove: vi.fn(),
  onPlace: vi.fn(),
  onRemove: vi.fn(),
  onAgain: vi.fn(),
  onClearFinished: vi.fn(),
  onRename: vi.fn(),
  ...over,
});

const field = () => screen.getByRole('textbox', { name: 'New name for Chris' });

describe('renaming from the row', () => {
  it('renames from the row: Rename, type, Save name', async () => {
    const user = userEvent.setup();
    const p = props();
    const view = render(<ShowQueueList {...p} />);

    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));
    expect(field()).toHaveFocus();
    expect(field()).toHaveValue('Chris');
    await user.type(field(), ' B');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(p.onRename).toHaveBeenCalledWith('e2', 'Chris B');
    expect(screen.queryByTestId('show-rename')).toBeNull();
    // The host screen draws the new name
    view.rerender(<ShowQueueList {...p} waiting={[entry('e1', 'Alex'), entry('e2', 'Chris B')]} />);
    expect(screen.getByTestId('show-queue-said')).toHaveTextContent('Chris is now Chris B');
  });

  it('Enter saves and Escape keeps the old name', async () => {
    const user = userEvent.setup();
    const p = props();
    render(<ShowQueueList {...p} />);

    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));
    await user.type(field(), ' B{Enter}');
    expect(p.onRename).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));
    await user.type(field(), ' C{Escape}');
    expect(p.onRename).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('show-rename')).toBeNull();
  });

  it('gives the focus back to the row’s Rename button either way', async () => {
    const user = userEvent.setup();
    const p = props();
    const view = render(<ShowQueueList {...p} />);

    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));
    await user.type(field(), ' B');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    view.rerender(<ShowQueueList {...p} waiting={[entry('e1', 'Alex'), entry('e2', 'Chris B')]} />);
    expect(screen.getByRole('button', { name: 'Rename Chris B' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Rename Chris B' }));
    await user.click(screen.getByRole('button', { name: 'Keep the old name' }));
    expect(screen.getByRole('button', { name: 'Rename Chris B' })).toHaveFocus();
  });

  it('says “Type a name.” for an empty one and saves nothing', async () => {
    const user = userEvent.setup();
    const p = props();
    render(<ShowQueueList {...p} />);

    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));
    await user.clear(field());
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(screen.getByText('Type a name.')).toBeInTheDocument();
    expect(p.onRename).not.toHaveBeenCalled();
    expect(screen.getByTestId('show-rename')).toBeInTheDocument();
  });

  it('closes without saving when the name is unchanged', async () => {
    const user = userEvent.setup();
    const p = props();
    render(<ShowQueueList {...p} />);

    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(p.onRename).not.toHaveBeenCalled();
    expect(screen.queryByTestId('show-rename')).toBeNull();
  });

  it('has no Rename button without onRename, and none for who has sung', () => {
    const without = render(<ShowQueueList {...props({ onRename: undefined })} />);
    expect(screen.queryByRole('button', { name: /^Rename / })).toBeNull();
    without.unmount();

    render(<ShowQueueList {...props({ finished: [entry('e9', 'Dee', 'done')] })} />);
    expect(screen.getAllByRole('button', { name: /^Rename / })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Rename Dee' })).toBeNull();
  });

  it('does not let Space or Enter in the field reach the page', async () => {
    const user = userEvent.setup();
    const p = props();
    render(<ShowQueueList {...p} />);
    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));

    const seen: string[] = [];
    const listen = (e: KeyboardEvent) => seen.push(e.key);
    document.addEventListener('keydown', listen);
    fireEvent.keyDown(field(), { key: ' ' });
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.keyDown(field(), { key: 'Escape' });
    document.removeEventListener('keydown', listen);

    expect(seen).toEqual([]);
    expect(p.onStart).not.toHaveBeenCalled();
  });

  it('does not start a drag from a press in the field', async () => {
    const user = userEvent.setup();
    const p = props();
    render(<ShowQueueList {...p} />);
    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));

    fireEvent.pointerDown(field(), { button: 0, pointerType: 'mouse', clientY: 10 });
    fireEvent.pointerMove(field(), { clientY: 120, pointerType: 'mouse' });
    fireEvent.pointerUp(field(), { clientY: 120, pointerType: 'mouse' });

    expect(p.onPlace).not.toHaveBeenCalled();
    expect(document.querySelector('[data-dragging]')).toBeNull();
  });
});

describe('the row’s Rename button and its form', () => {
  it('names the one singer it renames, not the billed duet', () => {
    const duet: ShowEntry = { ...entry('e3', 'Dana'), partners: ['Sam'] };
    render(<ShowQueueList {...props({ waiting: [duet] })} />);
    expect(screen.getByRole('button', { name: 'Rename Dana' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rename Dana & Sam' })).toBeNull();
  });

  it('does not reopen the form when a singer returns to the queue', async () => {
    const user = userEvent.setup();
    const p = props();
    const view = render(<ShowQueueList {...p} />);
    await user.click(screen.getByRole('button', { name: 'Rename Chris' }));
    expect(screen.getByTestId('show-rename')).toBeInTheDocument();

    // Chris leaves the waiting list (started, turned away) and comes back (Again, Undo)
    view.rerender(<ShowQueueList {...p} waiting={[entry('e1', 'Alex')]} />);
    view.rerender(<ShowQueueList {...p} />);

    expect(screen.queryByTestId('show-rename')).toBeNull();
    expect(screen.getByRole('button', { name: 'Rename Chris' })).toBeInTheDocument();
  });
});
