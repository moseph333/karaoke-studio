/**
 * After a failed separation the failed screen offered "Try again with Fast" whenever the
 * song had been asked for with Balanced or Best. But those fall back to Fast by themselves,
 * so when the error is Fast's own ("Demucs failed"), Fast has just been tried: the button
 * started the same thing again and the advice named a preset that had failed a minute ago.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProcessingView } from '../../components/ProcessingView';
import {
  explainProcessingError,
  fastItselfFailed,
  isSeparationFailure,
} from '../../utils/processingErrors';
import type { ProjectState } from '../../types';

// What the separator raises: the last engine it tried, by name
const FAST = 'Demucs failed (exit -9): it ran out of memory. Close other heavy jobs';
const ROFORMER = 'RoFormer separation failed (exit 1): CUDA out of memory';
const NONE = 'No separation engine can run: Best: skipped, the cloud GPU is unavailable';

const song = (error: string, fields: Partial<ProjectState> = {}): ProjectState =>
  ({
    id: 'dQw4w9WgXcQ',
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
    />
  );

describe('a separation that failed with Fast too', () => {
  it('is told from one that failed before Fast was tried', () => {
    expect(fastItselfFailed(FAST)).toBe(true);
    expect(fastItselfFailed(NONE)).toBe(true);
    expect(fastItselfFailed(ROFORMER)).toBe(false);
    expect(fastItselfFailed('ERROR: [youtube] abc: Video unavailable')).toBe(false);
    // Still a separation failure, for what else the screen decides by that
    expect(isSeparationFailure(FAST)).toBe(true);
  });

  it('is not told to try Fast', () => {
    const { summary, advice } = explainProcessingError(FAST);

    expect(summary).toMatch(/also with Fast/);
    expect(advice).not.toMatch(/with Fast|Advanced options/);
    expect(advice).toMatch(/short of memory or busy/);
    expect(explainProcessingError(FAST, { uploaded: true }).advice).not.toMatch(
      /with Fast|Advanced options/
    );
  });

  it('offers plain Try again, not Try again with Fast', () => {
    show(song(FAST));

    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again with Fast' })).toBeNull();
    expect(screen.getByTestId('failure-reason')).not.toHaveTextContent(/Try again with it/);
  });

  it('still offers Fast when a heavier preset failed and Fast was not tried', () => {
    show(song(ROFORMER));

    expect(screen.getByRole('button', { name: 'Try again with Fast' })).toBeInTheDocument();
  });

  it('reads a full disk during the separation as a full disk', () => {
    const full = 'Demucs failed (exit 1): the disk is full. Tell the person who runs this server';

    expect(explainProcessingError(full).summary).toBe('This server is out of room.');
    expect(isSeparationFailure(full)).toBe(false);
  });
});
