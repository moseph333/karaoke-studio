/**
 * The failed screen offers **Try again** only where starting the same song again can work,
 * and lights one button: the one most likely to get the song made. It used to light Try
 * again for every failure, so a private video, a song with no matching upload and a full
 * disk were each tried again, and failed again a minute later.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProcessingView } from '../../components/ProcessingView';
import { explainProcessingError } from '../../utils/processingErrors';
import type { ProjectState } from '../../types';

const song = (error: string, fields: Partial<ProjectState> = {}): ProjectState =>
  ({
    id: 'dQw4w9WgXcQ',
    track_id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Neon Skyline',
    status: 'error',
    error,
    separation_quality: 'best',
    lines: [],
    ...fields,
  }) as ProjectState;

const show = (project: ProjectState) =>
  render(
    <ProcessingView
      project={project}
      onCancelProcess={vi.fn()}
      onResetProject={vi.fn()}
      onRetry={vi.fn()}
      onRetryFast={vi.fn()}
      onUploadFile={vi.fn()}
    />
  );

/** The lit button is the primary one; the design system marks it. */
const lit = () =>
  screen
    .getAllByRole('button')
    .filter((button) => button.className.includes('bg-theme-accent'))
    .map((button) => button.textContent);

describe('whether trying again can work', () => {
  it.each([
    ['ERROR: [youtube] abc: Private video. Sign in if you have been granted access', 'no'],
    ['ERROR: [youtube] abc: Video unavailable', 'no'],
    ['Could not find “Song” by Artist on YouTube', 'no'],
    ['This video is a live stream', 'no'],
    ['The video is not available in your country', 'no'],
    ['[Errno 28] No space left on device', 'no'],
    ['ffmpeg: Invalid data found when processing input', 'no'],
    ['ERROR: [youtube] abc: Sign in to confirm you’re not a bot', 'also'],
    ['ERROR: [youtube] abc: Requested format is not available', 'also'],
    ['Interrupted by a server restart', 'first'],
    ['Stem separation failed: worker exited with code -9', 'first'],
    ['HTTP Error 503: Service Unavailable', 'first'],
    ['Something nobody has seen before', 'first'],
  ])('%j: %s', (error, retry) => {
    expect(explainProcessingError(error).retry).toBe(retry);
  });
});

describe('the failed screen', () => {
  it('has no Try again for a private video, and lights the audio file', () => {
    show(song('ERROR: [youtube] abc: Private video'));

    expect(screen.queryByTestId('retry-song')).toBeNull();
    expect(lit()).toEqual(['Upload the song file']);
  });

  it('lights New Song where nothing else can work', () => {
    show(song('[Errno 28] No space left on device'));

    expect(screen.queryByTestId('retry-song')).toBeNull();
    expect(screen.queryByTestId('upload-song-file')).toBeNull();
    expect(lit()).toEqual(['New Song']);
  });

  it('keeps Try again, unlit and second, where it may work later', () => {
    show(song('ERROR: [youtube] abc: Sign in to confirm you’re not a bot'));

    expect(lit()).toEqual(['Upload the song file']);
    const names = screen.getAllByRole('button').map((button) => button.textContent);
    expect(names.indexOf('Upload the song file')).toBeLessThan(names.indexOf('Try again'));
  });

  it('lights Try again where the song itself was fine', () => {
    show(song('HTTP Error 503: Service Unavailable'));

    expect(lit()).toEqual(['Try again']);
  });

  it('still offers Start again for a song that was cancelled', () => {
    show(song('', { status: 'cancelled', error: undefined }));

    expect(lit()).toEqual(['Start again']);
  });
});
