/**
 * Every processing screen says which song it is about. The waiting screen showed a name
 * only once the download had answered, and the failed and cancelled screens none at all:
 * "Track Processing Failed" with three songs started did not say which one.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ProcessingView } from '../../components/ProcessingView';
import { shownLink } from '../../utils/shownLink';
import type { ProjectState } from '../../types';

const song = (fields: Partial<ProjectState>): ProjectState => ({
  id: 'dQw4w9WgXcQ',
  status: 'queued',
  progress: 5,
  lines: [],
  semitones: 0,
  guide_volume: 0,
  ...fields,
});

const show = (project: ProjectState) =>
  render(<ProcessingView project={project} onCancelProcess={vi.fn()} onResetProject={vi.fn()} />);

const named = () => within(screen.getByTestId('processing-song'));

describe('the processing screens name the song', () => {
  it('names a waiting song before it has a cover', () => {
    show(song({ title: 'Africa', artist: 'Toto' }));

    expect(named().getByText('Africa')).toBeInTheDocument();
    expect(named().getByText('Toto')).toBeInTheDocument();
  });

  it('shows the link of a waiting song that has no name yet', () => {
    show(song({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }));

    expect(named().getByText('The song from this link')).toBeInTheDocument();
    expect(screen.getByTestId('processing-song-link')).toHaveTextContent(
      'youtube.com/watch?v=dQw4w9WgXcQ'
    );
  });

  it('names the song that failed', () => {
    show(song({ status: 'error', error: 'Video unavailable', title: 'Africa', artist: 'Toto' }));

    expect(named().getByText('Africa')).toBeInTheDocument();
    expect(named().getByText('Toto')).toBeInTheDocument();
    // The name comes before the verdict, as on the waiting screen
    const heading = screen.getByRole('heading', { level: 1 });
    expect(
      screen.getByTestId('processing-song').compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('shows the link of a song that failed before it had a name', () => {
    show(
      song({
        status: 'error',
        error: 'Video unavailable',
        url: 'https://soundcloud.com/Artist/Some-Song',
      })
    );

    expect(screen.getByTestId('processing-song-link')).toHaveTextContent(
      'soundcloud.com/Artist/Some-Song'
    );
  });

  it('names the song that was cancelled', () => {
    show(song({ status: 'cancelled', title: 'Jolene', artist: 'Dolly Parton' }));

    expect(named().getByText('Jolene')).toBeInTheDocument();
  });

  it('says nothing of a song it knows nothing about', () => {
    show(song({ status: 'error', error: 'Something broke' }));

    expect(screen.queryByTestId('processing-song')).toBeNull();
  });
});

describe('a link as it is shown', () => {
  it('drops the scheme and www, and keeps the capitals', () => {
    expect(shownLink('https://www.youtube.com/watch?v=AbC')).toBe('youtube.com/watch?v=AbC');
    expect(shownLink('http://archive.org/details/Item/')).toBe('archive.org/details/Item');
  });

  it('is nothing for what is not a link', () => {
    expect(shownLink('dQw4w9WgXcQ')).toBeNull();
    expect(shownLink(undefined)).toBeNull();
    expect(shownLink('')).toBeNull();
  });
});
