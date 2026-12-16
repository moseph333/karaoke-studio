/**
 * Export dialog layout: section order, the shape-aware video preview and the YouTube kit's
 * clipboard fallback for plain-HTTP installs.
 */

import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ExportModal } from '../../components/ExportModal';
import { ExportYouTubeKit } from '../../components/export/ExportYouTubeKit';
import { copyText } from '../../utils/clipboard';
import { ProjectState } from '../../types';

const baseProject: ProjectState = {
  id: 'export-layout',
  status: 'ready',
  progress: 100,
  title: 'Golden Hour',
  artist: 'The Night Shift',
  lines: [{ id: 1, start_time: 0, end_time: 2, text: 'Hello there', words: [] }],
  semitones: 0,
  guide_volume: 0,
  render_status: 'idle',
  render_progress: 0,
};

const youtubePackage = {
  title: 'Golden Hour (Karaoke)',
  description: 'Sing along\n\n🕒 Timestamps:\n0:00 - Intro\n0:20 - Verse\n1:10 - Chorus',
  tags: ['karaoke', 'golden hour'],
  key_note: '0',
  lyrics: 'Hello there',
  privacy_status: 'public',
};

const completedProject: ProjectState = {
  ...baseProject,
  render_status: 'completed',
  render_progress: 100,
  video_url: '/media/golden-hour.mp4',
  youtube_package: youtubePackage,
};

const headingOrder = () =>
  screen
    .getAllByRole('heading', { level: 3 })
    .map((h) => h.textContent?.trim() ?? '')
    .filter(Boolean);

describe('ExportModal layout', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('leads with the video section, then the chord sheet, subtitles and stems', () => {
    render(<ExportModal project={baseProject} isOpen onClose={vi.fn()} />);
    const order = headingOrder();
    const index = (re: RegExp) => order.findIndex((t) => re.test(t));
    expect(index(/karaoke video/i)).toBe(0);
    // The sheet was last, two screens down on a phone: it is the first thing after the video
    expect(index(/chord and lyric sheet/i)).toBe(1);
    expect(index(/subtitles \(\.lrc and \.ass\)/i)).toBeGreaterThan(
      index(/chord and lyric sheet/i)
    );
    expect(index(/^audio$/i)).toBeGreaterThan(index(/subtitles \(\.lrc and \.ass\)/i));
    // The YouTube steps only appear once a video has been rendered.
    expect(index(/upload to youtube/i)).toBe(-1);
  });

  it('puts the YouTube steps right under the finished video', () => {
    render(<ExportModal project={completedProject} isOpen onClose={vi.fn()} />);
    const order = headingOrder();
    expect(order[0]).toMatch(/your video is ready/i);
    expect(order[1]).toMatch(/^upload to youtube$/i);
    expect(order[2]).toMatch(/chord and lyric sheet/i);
    expect(order[3]).toMatch(/subtitles \(\.lrc and \.ass\)/i);
  });

  it('labels each section region by its heading', () => {
    render(<ExportModal project={completedProject} isOpen onClose={vi.fn()} />);
    for (const name of [
      /your video is ready/i,
      /subtitles \(\.lrc and \.ass\)/i,
      /^audio$/i,
      /chord and lyric sheet/i,
      /upload to youtube/i,
    ]) {
      expect(screen.getByRole('region', { name })).toBeInTheDocument();
    }
  });

  it('lets keyboard users scroll the long YouTube description', () => {
    render(<ExportModal project={completedProject} isOpen onClose={vi.fn()} />);
    const description = screen.getByRole('region', {
      name: 'Description, with chapters and lyrics',
    });
    expect(description.tagName).toBe('PRE');
    expect(description).toHaveAttribute('tabindex', '0');
  });

  it('frames the preview to the rendered video shape once metadata loads', () => {
    const { container } = render(
      <ExportModal project={completedProject} isOpen onClose={vi.fn()} />
    );
    const video = container.querySelector('video') as HTMLVideoElement;
    const frame = video.parentElement as HTMLElement;
    expect(Number(frame.style.aspectRatio)).toBeCloseTo(16 / 9, 3);
    expect(frame.className).not.toContain('max-w-xs');

    Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1080 });
    Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1920 });
    fireEvent.loadedMetadata(video);

    expect(Number(frame.style.aspectRatio)).toBeCloseTo(9 / 16, 3);
    expect(frame.className).toContain('max-w-xs');
  });

  it('uses a portrait frame for 9:16 exports before metadata arrives', () => {
    const { container } = render(
      <ExportModal project={completedProject} isOpen onClose={vi.fn()} aspectRatio="9:16" />
    );
    const frame = (container.querySelector('video') as HTMLVideoElement)
      .parentElement as HTMLElement;
    expect(Number(frame.style.aspectRatio)).toBeCloseTo(9 / 16, 3);
    expect(frame.className).toContain('max-w-xs');
  });
});

describe('copyText', () => {
  const originalClipboard = Object.getOwnPropertyDescriptor(window.navigator, 'clipboard');
  const originalExec = Object.getOwnPropertyDescriptor(document, 'execCommand');

  const setClipboard = (value: unknown) =>
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value });
  const setExecCommand = (value: unknown) =>
    Object.defineProperty(document, 'execCommand', { configurable: true, value });

  afterEach(() => {
    if (originalClipboard) Object.defineProperty(window.navigator, 'clipboard', originalClipboard);
    else delete (window.navigator as unknown as Record<string, unknown>).clipboard;
    if (originalExec) Object.defineProperty(document, 'execCommand', originalExec);
    else delete (document as unknown as Record<string, unknown>).execCommand;
    vi.useRealTimers();
  });

  it('uses the async Clipboard API when it is available', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    expect(copyText('hello')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('falls back to a hidden textarea when the Clipboard API is missing (plain HTTP)', () => {
    setClipboard(undefined);
    const exec = vi.fn().mockReturnValue(true);
    setExecCommand(exec);
    expect(copyText('lan copy')).toBe(true);
    expect(exec).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('reports failure when no copy path exists, and the kit says so', () => {
    vi.useFakeTimers();
    setClipboard(undefined);
    setExecCommand(undefined);
    expect(copyText('nothing')).toBe(false);

    render(<ExportYouTubeKit youtubePackage={youtubePackage} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy tags' }));
    expect(screen.getByRole('button', { name: 'Copy blocked' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole('button', { name: 'Copy tags' })).toBeInTheDocument();
  });

  it('shows Copied! feedback for the field that was copied', () => {
    vi.useFakeTimers();
    setClipboard({ writeText: vi.fn().mockResolvedValue(undefined) });
    render(<ExportYouTubeKit youtubePackage={youtubePackage} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy title' }));
    expect(screen.getByRole('button', { name: 'Copied!' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy description' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.queryByRole('button', { name: 'Copied!' })).toBeNull();
  });
});
