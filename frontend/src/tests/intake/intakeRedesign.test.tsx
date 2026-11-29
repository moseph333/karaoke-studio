import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TrackSearch } from '../../components/TrackSearch';
import { ProcessingView, getActivePipelineStage } from '../../components/ProcessingView';
import { ProjectState } from '../../types';

const libraryResponse = (projects: Record<string, Partial<ProjectState>>) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
    if (url.toString().includes('/api/projects')) {
      return new Response(JSON.stringify(projects), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  });

const baseProcessing: ProjectState = {
  id: 'proc-1',
  title: 'Night Drive',
  artist: 'Synth Duo',
  status: 'separating',
  progress: 42,
  lines: [],
  semitones: 0,
  guide_volume: 0,
};

describe('Home intake card', () => {
  beforeEach(() => {
    libraryResponse({});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('switches intake modes through a toggle group that keeps the legacy ids', async () => {
    const user = userEvent.setup();
    render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} />);
    const group = screen.getByRole('group', { name: 'Track intake mode' });
    const youtube = within(group).getByRole('button', { name: 'Search or Link' });
    const local = within(group).getByRole('button', { name: 'Local Audio File' });
    expect(youtube).toHaveAttribute('id', 'toggle-youtube-mode');
    expect(local).toHaveAttribute('id', 'toggle-local-mode');
    expect(youtube).toHaveAttribute('aria-pressed', 'true');

    await user.click(local);
    expect(local).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/choose local audio file/i)).toHaveAttribute(
      'accept',
      expect.stringContaining('.opus')
    );
  });

  it('summarizes custom lyrics in the collapsed Advanced options row', async () => {
    const user = userEvent.setup();
    render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} />);
    const toggle = screen.getByRole('button', { name: /^Advanced options/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // Named by all it shows: the title, then what is set inside
    expect(toggle).toHaveAccessibleName('Advanced options: Custom lyrics');

    await user.click(toggle);
    fireEvent.change(screen.getByLabelText(/custom plain lyrics text/i), {
      target: { value: 'line one\nline two\n\nline three' },
    });
    expect(toggle).toHaveAccessibleName('Advanced options: Custom lyrics · 3 lines');
  });

  it('announces intake errors as alerts', async () => {
    const user = userEvent.setup();
    render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} />);
    await user.type(
      screen.getByRole('textbox', { name: /Paste a song link/i }),
      'https://music.amazon.com/tracks/B0ABCDEFGH'
    );
    await user.click(screen.getByRole('button', { name: /search for a song or load a link/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Links from YouTube, SoundCloud, .* work here/
    );
  });
});

describe('Song library', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows skeleton cards while the library loads', async () => {
    let release: (r: Response) => void = () => {};
    // Only the library's answer is held back: the home screen also asks for the song requests
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
      String(input).includes('/api/projects')
        ? new Promise<Response>((resolve) => (release = resolve))
        : Promise.resolve(new Response(JSON.stringify({}), { status: 200 }))
    );
    const { container } = render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} />);
    expect(screen.getByText('Loading library tracks...')).toHaveClass('sr-only');
    expect(container.querySelectorAll('[aria-hidden="true"] .aspect-square').length).toBe(8);
    await act(async () => release(new Response(JSON.stringify({}), { status: 200 })));
    await waitFor(() => expect(screen.queryByText('Loading library tracks...')).toBeNull());
  });

  it('opens a song from the keyboard through the card title button', async () => {
    const onOpenProject = vi.fn();
    libraryResponse({
      a: { id: 'a', title: 'Keyboard Song', status: 'ready', created_by: 'Friend' },
    });
    const user = userEvent.setup();
    render(<TrackSearch onSelectTrack={vi.fn()} onOpenProject={onOpenProject} isLoading={false} />);
    const title = await screen.findByRole('button', { name: 'Keyboard Song' });
    title.focus();
    await user.keyboard('{Enter}');
    expect(onOpenProject).toHaveBeenCalledTimes(1);
    expect(onOpenProject.mock.calls[0][0].id).toBe('a');
  });

  it('says what state an unfinished song is in', async () => {
    libraryResponse({
      r: { id: 'r', title: 'Done Song', status: 'ready', created_by: 'Friend' },
      e: { id: 'e', title: 'Broken Song', status: 'error', created_by: 'Friend' },
      w: { id: 'w', title: 'Busy Song', status: 'fetching_lyrics', created_by: 'Friend' },
    });
    const { container } = render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} />);
    await screen.findByText('Broken Song');
    const badge = (status: string) => container.querySelector(`[data-status="${status}"]`);
    // A finished song is quiet: "Ready" is there for assistive tech only
    expect(badge('ready')).toHaveTextContent('Ready');
    expect(badge('ready')?.querySelector('.sr-only')).toHaveTextContent('Ready');
    expect(badge('error')).toHaveTextContent('Failed');
    expect(badge('error')?.className).toContain('text-theme-danger');
    expect(badge('fetching_lyrics')).toHaveTextContent('fetching lyrics 0%');
  });

  it('moves between library tabs with the arrow keys (roving focus)', async () => {
    libraryResponse({
      a: { id: 'a', title: 'Mine', status: 'ready', created_by: 'Friend' },
      b: { id: 'b', title: 'Theirs', status: 'ready', created_by: 'Someone' },
    });
    const user = userEvent.setup();
    render(<TrackSearch onSelectTrack={vi.fn()} isLoading={false} />);
    const mine = await screen.findByRole('tab', { name: 'My Songs 1 song' });
    const all = screen.getByRole('tab', { name: 'Community Library 2 songs' });
    expect(mine).toHaveAttribute('tabindex', '0');
    expect(all).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', mine.id);

    // My Songs, Favorites, Community: the arrows go from one to the next and round again
    const favorites = screen.getByRole('tab', { name: 'Favorites 0 songs' });
    mine.focus();
    await user.keyboard('{ArrowRight}');
    expect(favorites).toHaveAttribute('aria-selected', 'true');
    expect(favorites).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(all).toHaveAttribute('aria-selected', 'true');
    expect(all).toHaveFocus();
    expect(screen.getByText('Theirs')).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(mine).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(all).toHaveFocus();
    await user.keyboard('{Home}');
    expect(mine).toHaveFocus();
    await user.keyboard('{End}');
    expect(all).toHaveFocus();
  });
});

describe('Processing view', () => {
  it('maps the local-upload "processing" status to the intake stage with a default detail', () => {
    expect(getActivePipelineStage('processing')).toBe(0);
    render(
      <ProcessingView
        project={{ ...baseProcessing, status: 'processing', progress: 5 }}
        onCancelProcess={vi.fn()}
        onResetProject={vi.fn()}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Getting ready');
    // The detail is shown but not announced: it changes with every separation chunk
    expect(screen.getByText('Preparing the audio.')).toBeInTheDocument();
    expect(screen.getByRole('status')).not.toHaveTextContent('Preparing the audio.');
  });

  it('keeps the live region to the stage heading', () => {
    render(
      <ProcessingView project={baseProcessing} onCancelProcess={vi.fn()} onResetProject={vi.fn()} />
    );
    const status = screen.getByRole('status');
    expect(within(status).getByRole('heading', { level: 1 })).toHaveTextContent(
      'Removing the vocals'
    );
    // The percent is the bar's to announce, not the live region's
    expect(status).not.toContainElement(screen.getByTestId('processing-percent'));
    expect(screen.getByTestId('processing-percent')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('progressbar', { name: 'Processing progress' })).toHaveAttribute(
      'aria-valuenow',
      '42'
    );
    expect(screen.getByText('Night Drive')).toBeInTheDocument();
  });

  it('offers Retry while polling is reconnecting', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(
      <ProcessingView
        project={baseProcessing}
        isReconnecting
        onRetryPolling={onRetry}
        onCancelProcess={vi.fn()}
        onResetProject={vi.fn()}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/Reconnecting to server/);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('marks completed and active steps in the stepper', () => {
    render(
      <ProcessingView
        project={{ ...baseProcessing, status: 'aligning' }}
        onCancelProcess={vi.fn()}
        onResetProject={vi.fn()}
      />
    );
    const steps = within(screen.getByRole('list', { name: 'Processing Stages' })).getAllByRole(
      'listitem'
    );
    expect(steps).toHaveLength(4);
    expect(steps[2]).toHaveAttribute('aria-current', 'step');
    expect(within(steps[0]).getByLabelText('Completed: Get the audio')).toBeInTheDocument();
    expect(steps[2]).toHaveTextContent('3.Find and time the lyrics');
    expect(steps.filter((step) => step.hasAttribute('aria-current'))).toHaveLength(1);
  });
});
