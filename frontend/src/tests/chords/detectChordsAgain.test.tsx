/**
 * "Detect the chords again": songs made before the detector changed keep their old chords
 * until somebody asks. The route existed with nothing calling it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import { useProjectChords } from '../../hooks/useProjectChords';
import { SongKeyControl } from '../../components/audio/SongKeyControl';
import type { ChordSegment, ProjectState } from '../../types';

const chords = (...names: string[]): ChordSegment[] =>
  names.map((chord, i) => ({ chord, start: i * 2, end: i * 2 + 2 }));

const song = (id: string, songChords?: ChordSegment[]): ProjectState =>
  ({ id, title: id, status: 'ready', lines: [], chords: songChords }) as unknown as ProjectState;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function renderChords(initial: ProjectState) {
  return renderHook(() => {
    const [project, setProject] = useState<ProjectState | null>(initial);
    return {
      project,
      setProject,
      ...useProjectChords({ project, setProject, isStudioReady: true }),
    };
  });
}

describe('detecting the chords again', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('asks the server and shows what it found, as saved', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => json({ project_id: 'a', chords: chords('C', 'Am') }));
    const { result } = renderChords(song('a', chords('Cmaj7', 'Fmaj7', 'Gmaj7')));

    await act(async () => result.current.handleDetectChords());

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/project/a/chords/detect');
    expect(init?.method).toBe('POST');
    expect(result.current.project?.chords?.map((c) => c.chord)).toEqual(['C', 'Am']);
    expect(result.current.chordHistory.isDirty).toBe(false);
    expect(result.current.detectingChords).toBe(false);
  });

  it('keeps the chords it replaced for Undo', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).endsWith('/detect')
        ? json({ project_id: 'a', chords: chords('C', 'Am') })
        : json({ chords: chords('Cmaj7', 'Fmaj7') })
    );
    const { result } = renderChords(song('a', chords('Cmaj7', 'Fmaj7')));

    await act(async () => result.current.handleDetectChords());
    expect(result.current.chordHistory.canUndo).toBe(true);

    await act(async () => result.current.chordHistory.undo());
    expect(result.current.chordHistory.canUndo).toBe(false);
  });

  it('leaves the chords alone when the server cannot detect them', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json({ detail: 'Cannot detect chords: instrumental stem missing or not ready' }, 400)
    );
    const { result } = renderChords(song('a', chords('C', 'G')));

    await act(async () => result.current.handleDetectChords());

    expect(result.current.project?.chords?.map((c) => c.chord)).toEqual(['C', 'G']);
    expect(result.current.chordHistory.canUndo).toBe(false);
    expect(result.current.detectingChords).toBe(false);
  });

  it('does not ask twice while one detection runs', async () => {
    let finish: (res: Response) => void = () => {};
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => new Promise<Response>((resolve) => (finish = resolve)));
    const { result } = renderChords(song('a', chords('C', 'G')));

    act(() => void result.current.handleDetectChords());
    act(() => void result.current.handleDetectChords());
    expect(result.current.detectingChords).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => finish(json({ project_id: 'a', chords: chords('D') })));
    expect(result.current.detectingChords).toBe(false);
  });

  it('drops a reply for a song that is no longer the open one', async () => {
    let finish: (res: Response) => void = () => {};
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      String(input).endsWith('/detect')
        ? new Promise<Response>((resolve) => (finish = resolve))
        : Promise.resolve(json({}))
    );
    const { result } = renderChords(song('a', chords('C', 'G')));

    act(() => void result.current.handleDetectChords());
    act(() => result.current.setProject(song('b', chords('E', 'A'))));
    await act(async () => finish(json({ project_id: 'a', chords: chords('D') })));

    expect(result.current.project?.chords?.map((c) => c.chord)).toEqual(['E', 'A']);
  });
});

describe('the button in Audio mix', () => {
  it('asks first, and detects only on yes', () => {
    const onDetectChords = vi.fn();
    render(<SongKeyControl semitones={0} onDetectChords={onDetectChords} />);

    fireEvent.click(screen.getByRole('button', { name: 'Detect the chords again' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'They replace the chords this song has'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Keep these chords' }));
    expect(onDetectChords).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Detect the chords again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Detect again' }));
    expect(onDetectChords).toHaveBeenCalledTimes(1);
  });

  it('says so while it detects, and takes no second press', () => {
    render(<SongKeyControl semitones={0} onDetectChords={() => {}} detectingChords />);

    expect(screen.getByRole('button', { name: 'Detecting the chords…' })).toBeDisabled();
  });
});
