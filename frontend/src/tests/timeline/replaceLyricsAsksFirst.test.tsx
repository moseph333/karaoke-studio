/**
 * New lyrics are timed again from the start, so lines somebody timed by hand lose that
 * work. Pasting lyrics, taking another listing and "Re-query" each did it at one press. With
 * hand-timed lines in the song the dialog now asks first; a song with none is replaced as
 * before.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LyricReplacementModal } from '../../components/timeline/LyricReplacementModal';
import type { LyricLine } from '../../types';

const line = (id: number, byHand: boolean): LyricLine => ({
  id,
  text: `Line ${id}`,
  start_time: id,
  end_time: id + 1,
  words: [],
  ...(byHand ? { align_method: 'manual' } : {}),
});

const answer = () =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
    const body = url.toString().includes('realign-lyrics')
      ? { lines: [line(1, false)], sync_report: {} }
      : {};
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

const realigns = (fetchSpy: ReturnType<typeof answer>) =>
  fetchSpy.mock.calls.filter(([url]) => url.toString().includes('realign-lyrics')).length;

const open = (lines: LyricLine[]) =>
  render(
    <LyricReplacementModal
      isOpen
      onClose={vi.fn()}
      projectId="song"
      onSuccess={vi.fn()}
      currentLines={lines}
    />
  );

const paste = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByRole('textbox'), 'New first line');
  const submit = screen
    .getAllByRole('button')
    .find((button) => (button as HTMLButtonElement).type === 'submit') as HTMLElement;
  await user.click(submit);
};

afterEach(() => vi.restoreAllMocks());

describe('replacing the lyrics of a song with hand-timed lines', () => {
  it('asks first, says how many lines were timed by hand, and keeps them on "Keep"', async () => {
    const user = userEvent.setup();
    const fetchSpy = answer();
    open([line(1, true), line(2, true), line(3, false)]);

    await paste(user);

    const question = screen.getByTestId('replace-lyrics-question');
    expect(question).toHaveTextContent('Replace all 3 lines?');
    expect(question).toHaveTextContent('2 of them were timed by hand.');
    expect(realigns(fetchSpy)).toBe(0);
    // The keyboard is on the safe answer
    const keep = screen.getByRole('button', { name: 'Keep these lyrics' });
    expect(keep).toHaveFocus();

    await user.click(keep);
    expect(screen.queryByTestId('replace-lyrics-question')).toBeNull();
    expect(realigns(fetchSpy)).toBe(0);
    // What was pasted is still there
    expect(screen.getByRole('textbox')).toHaveValue('New first line');
  });

  it('replaces them once that is confirmed', async () => {
    const user = userEvent.setup();
    const fetchSpy = answer();
    open([line(1, true), line(2, false)]);

    await paste(user);
    expect(screen.getByTestId('replace-lyrics-question')).toHaveTextContent(
      'One of them was timed by hand.'
    );
    await user.click(screen.getByRole('button', { name: 'Replace the lyrics' }));

    await waitFor(() => expect(realigns(fetchSpy)).toBe(1));
  });

  it('does not ask when no line was timed by hand', async () => {
    const user = userEvent.setup();
    const fetchSpy = answer();
    open([line(1, false), line(2, false)]);

    await paste(user);

    expect(screen.queryByTestId('replace-lyrics-question')).toBeNull();
    await waitFor(() => expect(realigns(fetchSpy)).toBe(1));
  });
});
