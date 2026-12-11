/**
 * The word editor names each control for its word. A word sung more than once in a line
 * says which one it is, and the word itself is a button, not a label that only a mouse
 * can press.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ExpandedWordEditor } from '../../components/timeline/ExpandedWordEditor';
import { wordNames } from '../../utils/wordNames';
import type { LyricLine } from '../../types';

const lineOf = (text: string): LyricLine => {
  const words = text.split(' ').map((word, i) => ({ word, start_time: 10 + i, end_time: 11 + i }));
  return { id: 4, text, start_time: 10, end_time: 10 + words.length, words };
};

function renderEditor(line: LyricLine, onWordClick = vi.fn()) {
  render(
    <ExpandedWordEditor
      line={line}
      activeWordLoc={null}
      currentTime={10.5}
      onWordClick={onWordClick}
      onNudgeWord={vi.fn()}
      onNudgeWordBoundary={vi.fn()}
      onUpdateWordTiming={vi.fn()}
      onSplitAfterWord={vi.fn()}
    />
  );
  return onWordClick;
}

const controlNames = () =>
  [...document.querySelectorAll<HTMLElement>('button, input')].map(
    (el) => el.getAttribute('aria-label') ?? el.textContent ?? ''
  );

describe('how words are named', () => {
  it('names a word that is in the line once as written', () => {
    expect(wordNames([{ word: 'City' }, { word: 'lights' }])).toEqual(['City', 'lights']);
  });

  it('says which one a repeated word is, capitals aside', () => {
    expect(wordNames([{ word: 'La' }, { word: 'la' }, { word: 'now' }, { word: 'la' }])).toEqual([
      'La (1 of 3)',
      'la (2 of 3)',
      'now',
      'la (3 of 3)',
    ]);
  });
});

describe('the word editor of a line that repeats a word', () => {
  it('gives every control a name of its own', () => {
    renderEditor(lineOf('la la la now'));

    const names = controlNames();
    expect(names.length).toBeGreaterThan(30);
    expect(names.filter((name) => !name)).toEqual([]);
    expect(new Set(names).size).toBe(names.length);

    expect(
      screen.getByRole('button', { name: 'Nudge start of word la (2 of 3) 0.05s earlier' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('End time for word la (3 of 3)')).toHaveValue(13);
    expect(
      screen.getByRole('button', { name: 'Start to Playhead: snap the start of word la (1 of 3)' })
    ).toBeInTheDocument();
    // A word that is there once keeps its plain name
    expect(screen.getByLabelText('Start time for word now')).toHaveValue(13);
  });

  it('plays from a word when the word is pressed, by keyboard as by mouse', () => {
    const line = lineOf('la la la now');
    const onWordClick = renderEditor(line);

    const second = screen.getByRole('button', { name: 'la (2 of 3): play from this word' });
    // What it shows is the word, and its name starts with that (WCAG 2.5.3)
    expect(second).toHaveTextContent(/^la$/);
    expect(second.tagName).toBe('BUTTON');
    second.focus();
    expect(second).toHaveFocus();

    fireEvent.click(second);
    expect(onWordClick).toHaveBeenCalledWith(line.words[1]);

    fireEvent.click(screen.getByRole('button', { name: 'now: play from this word' }));
    expect(onWordClick).toHaveBeenLastCalledWith(line.words[3]);
  });
});
