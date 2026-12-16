/**
 * The song's key in Audio mix: read from the chords, and said with where it comes from and
 * whether the studio is sure of it.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SongKeyControl } from '../../components/audio/SongKeyControl';

describe('the key line', () => {
  it('says where the key comes from and when the studio is not sure', () => {
    const { rerender } = render(
      <SongKeyControl semitones={0} songKey={{ name: 'F# Minor', source: 'chords', sure: true }} />
    );
    expect(screen.getByTestId('song-key')).toHaveTextContent(
      'The song is in F sharp minor (read from the chords).'
    );

    rerender(
      <SongKeyControl semitones={0} songKey={{ name: 'Eb Major', source: 'vocals', sure: false }} />
    );
    expect(screen.getByTestId('song-key')).toHaveTextContent(
      'The song is in E flat major (a guess from the vocal melody, not sure).'
    );

    rerender(
      <SongKeyControl semitones={-2} songKey={{ name: 'C Major', source: 'chosen', sure: true }} />
    );
    expect(screen.getByTestId('song-key')).toHaveTextContent(
      'The song is in C major. It now plays in B flat major.'
    );
  });

  it('shows nothing where there is neither a key nor anything to do', () => {
    const { container } = render(<SongKeyControl semitones={0} songKey={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
