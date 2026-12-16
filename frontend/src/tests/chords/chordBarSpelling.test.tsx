/**
 * The stage's chord bar writes chords as the video and the sheet do: for the key the song
 * sounds in now. The cases are the ones the backend runs against the video's chord line
 * (backend/tests/chords/test_chord_spelling_cases.py).
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import cases from '@shared/chord_spelling_cases.json';
import { ChordBar } from '../../components/ChordBar';
import type { ChordSegment } from '../../types';

function segments(names: readonly string[]): ChordSegment[] {
  return names.map((chord, i) => ({ id: `chord-${i}`, start: i, end: i + 1, chord }));
}

describe('the chord bar writes chords for the key the song sounds in', () => {
  // A song that is not moved; a moved one is the next fix's
  const unmoved = cases.filter((c) => c.semitones === 0);
  it.each(unmoved.map((c) => [c.name, c] as const))('%s', (_name, c) => {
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
