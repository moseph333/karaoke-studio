/**
 * The stage's chord bar writes chords as the video and the sheet do: for the key the song
 * sounds in now. The cases are the ones the backend runs against the video's chord line
 * (backend/tests/chords/test_chord_spelling_cases.py).
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import cases from '@shared/chord_spelling_cases.json';
import { ChordBar } from '../../components/ChordBar';
import type { ChordSegment } from '../../types';

function segments(names: readonly string[]): ChordSegment[] {
  return names.map((chord, i) => ({ id: `chord-${i}`, start: i, end: i + 1, chord }));
}

describe('the chord bar writes chords for the key the song sounds in', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    // Every chord is upcoming at once: playback stands just before the first one
    render(
      <ChordBar
        chords={segments(c.chords).map((s) => ({ ...s, start: s.start + 1, end: s.end + 1 }))}
        currentTime={0.5}
        previewWindow={c.chords.length + 1}
        semitones={c.semitones}
        keyHint={c.key}
      />
    );
    const shown = screen.getAllByTestId('upcoming-chord-cue').map((cue) => cue.textContent);
    expect(shown).toEqual(c.written);
  });
});

describe('editing a chord while the key is moved', () => {
  const chords = segments(['C', 'G', 'Am', 'F']);

  function edit(semitones: number, keyHint: string | null, typed: string) {
    const onEditChord = vi.fn();
    render(
      <ChordBar
        chords={chords}
        currentTime={0.5}
        semitones={semitones}
        keyHint={keyHint}
        onEditChord={onEditChord}
      />
    );
    fireEvent.click(screen.getByTestId('edit-active-chord-btn'));
    const field = screen.getByTestId('chord-edit-input');
    const opensWith = (field as HTMLInputElement).value;
    fireEvent.change(field, { target: { value: typed } });
    fireEvent.click(screen.getByTestId('save-chord-edit-btn'));
    return { opensWith, onEditChord };
  }

  it('opens the field on the name the badge shows, not the stored one', () => {
    const { opensWith } = edit(2, 'C Major', 'D');
    expect(opensWith).toBe('D');
  });

  it('stores what is typed in the song own key, so the badge shows what was typed', () => {
    // Up two from C major: the singer hears D major and types the chord they hear
    const { onEditChord } = edit(2, 'C Major', 'Bm');
    expect(onEditChord).toHaveBeenCalledWith(0, 'Am');
  });

  it('names the stored chord as the song own key names it', () => {
    // A song in F, moved up one, sounds in F sharp: a typed B is the song's own B flat
    const { onEditChord } = edit(1, 'F Major', 'B');
    expect(onEditChord).toHaveBeenCalledWith(0, 'Bb');
  });

  it('stores the typed chord as it is when the song is not moved', () => {
    const { onEditChord } = edit(0, 'F Major', 'A#sus4');
    expect(onEditChord).toHaveBeenCalledWith(0, 'A#sus4');
  });

  it('passes "no chord" and text that is no chord through', () => {
    expect(edit(2, 'C Major', 'N').onEditChord).toHaveBeenCalledWith(0, 'N');
  });

  it('moves the typed chord back without a key too', () => {
    const { onEditChord } = edit(-3, null, 'A');
    expect(onEditChord).toHaveBeenCalledWith(0, 'C');
  });
});
