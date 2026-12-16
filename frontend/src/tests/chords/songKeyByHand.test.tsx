/**
 * The song's key in Audio mix: read from the chords, said with its doubt, and set by hand
 * from a list when somebody knows better.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import { useProjectChords } from '../../hooks/useProjectChords';
import { SongKeyControl } from '../../components/audio/SongKeyControl';
import { songKey } from '../../utils/songKey';
import type { ChordSegment, ProjectState } from '../../types';

const chords = (...names: string[]): ChordSegment[] =>
  names.map((chord, i) => ({ chord, start: i * 2, end: i * 2 + 2 }));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('setting the key by hand', () => {
  it('says when no key is known, where the key can be set', () => {
    render(<SongKeyControl semitones={0} songKey={null} onChooseKey={() => {}} />);
    expect(screen.getByTestId('song-key')).toHaveTextContent('The key of this song is not known.');
  });

  it('lists every key as a player writes it, and the studio own reading first', () => {
    render(<SongKeyControl semitones={0} songKey={null} onChooseKey={() => {}} />);

    const options = Array.from(
      screen.getByRole<HTMLSelectElement>('combobox', { name: "The song's key" }).options
    ).map((option) => option.textContent);
    expect(options[0]).toBe('As the studio reads it');
    expect(options).toHaveLength(25);
    expect(options).toContain('Bb Major');
    expect(options).toContain('Eb Minor');
    expect(options).toContain('F# Minor');
    expect(options).not.toContain('A# Major');
  });

  it('hands the chosen key on, and null when the choice is taken back', () => {
    const onChooseKey = vi.fn();
    render(
      <SongKeyControl
        semitones={0}
        songKey={{ name: 'G Major', source: 'chosen', sure: true }}
        onChooseKey={onChooseKey}
      />
    );
    const list = screen.getByRole<HTMLSelectElement>('combobox', { name: "The song's key" });
    expect(list.value).toBe('G Major');

    fireEvent.change(list, { target: { value: 'Bb Major' } });
    expect(onChooseKey).toHaveBeenLastCalledWith('Bb Major');

    fireEvent.change(list, { target: { value: '' } });
    expect(onChooseKey).toHaveBeenLastCalledWith(null);
  });
});

describe('saving the chosen key', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function renderSong() {
    const initial = {
      id: 'a',
      title: 'a',
      status: 'ready',
      lines: [],
      chords: chords('C', 'F', 'G'),
    } as unknown as ProjectState;
    return renderHook(() => {
      const [project, setProject] = useState<ProjectState | null>(initial);
      return { project, ...useProjectChords({ project, setProject, isStudioReady: true }) };
    });
  }

  it('sends the key and keeps it on the song, where it wins over the chords', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({}));
    const { result } = renderSong();
    expect(songKey(result.current.project)?.name).toBe('C Major');

    await act(async () => result.current.handleChooseKey('F Major'));

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/project/a');
    expect(init?.method).toBe('PATCH');
    expect(JSON.parse(String(init?.body))).toEqual({ key: 'F Major' });
    expect(songKey(result.current.project)).toEqual({
      name: 'F Major',
      source: 'chosen',
      sure: true,
    });
  });

  it('sends an empty key to take the choice back', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({}));
    const { result } = renderSong();
    await act(async () => result.current.handleChooseKey('F Major'));

    await act(async () => result.current.handleChooseKey(null));

    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ key: '' });
    expect(songKey(result.current.project)?.source).toBe('chords');
  });

  it('keeps the key as it was when the server refuses', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json({ detail: 'This server is out of room' }, 507)
    );
    const { result } = renderSong();

    await act(async () => result.current.handleChooseKey('F Major'));

    expect(songKey(result.current.project)?.name).toBe('C Major');
  });
});
