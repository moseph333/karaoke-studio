/** Add a singer says when the typed name is already in tonight's show, and never blocks. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ShowAddSinger } from '../../components/show/ShowAddSinger';
import type { Tonight } from '../../utils/showNamesake';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';

const VIDEO_ROW = {
  id: 'WHayJZ3eMcE',
  title: 'Shallow (Karaoke Duet)',
  artist: 'Sing King',
  duration: 216,
  thumbnail: '',
  views: 1000,
  karaoke: true,
  notes: [],
};

const TONIGHT: Tonight = {
  queue: [
    {
      id: 'e1',
      singer: 'Chris',
      source: { kind: 'youtube', videoId: 'abcdefghijk', title: 'Jolene', artist: 'Sing King' },
      status: 'waiting',
    },
  ],
  inbox: [],
  singers: [],
};

const SENTENCE =
  'Chris is already waiting to sing “Jolene”. Somebody else? Give them another name, like Chris B.';

describe('Add a singer, with tonight', () => {
  beforeEach(() => {
    installFakeYouTube();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input) === '/api/show/videos/search'
          ? new Response(JSON.stringify({ results: [VIDEO_ROW] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          : new Response('{}', { status: 404 })
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    removeFakeYouTube();
  });

  const type = (value: string) =>
    fireEvent.change(screen.getByLabelText('Singer'), { target: { value } });

  it('says the name is waiting, and ties the note to the field', () => {
    render(<ShowAddSinger onAdd={vi.fn()} tonight={TONIGHT} />);
    type('chris');

    const note = screen.getByTestId('show-add-namesake');
    expect(note).toHaveTextContent(SENTENCE);
    expect(note).not.toHaveAttribute('role');
    expect(screen.getByLabelText('Singer').getAttribute('aria-describedby')).toContain(note.id);
  });

  it('says nothing of a name that is not in the show', () => {
    render(<ShowAddSinger onAdd={vi.fn()} tonight={TONIGHT} />);
    type('Dana');
    expect(screen.queryByTestId('show-add-namesake')).toBeNull();
  });

  it('says nothing without tonight', () => {
    render(<ShowAddSinger onAdd={vi.fn()} />);
    type('chris');
    expect(screen.queryByTestId('show-add-namesake')).toBeNull();
  });

  it('still adds the song under the typed name', async () => {
    const onAdd = vi.fn();
    render(<ShowAddSinger onAdd={onAdd} tonight={TONIGHT} />);
    type('chris');
    expect(screen.getByTestId('show-add-namesake')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Song, artist or a YouTube link'), {
      target: { value: 'shallow' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(
      await screen.findByRole('button', { name: `Add the video ${VIDEO_ROW.title}` })
    );

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0][0]).toBe('chris');
  });
});
