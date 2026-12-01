/**
 * Interactive Waveform Scrubber Component
 *
 * Dual-mode audio energy visualization (instant envelope from vocal activity + Web Audio peaks),
 * progress tracking playhead, click-and-drag scrubbing, and internal accessible range slider.
 */

import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import { Tooltip } from '../Tooltip';
import { formatTime } from '../../utils/format';
import { seekTargetForKey } from '../../utils/seekKeys';

export interface LyricLine {
  id?: number;
  text?: string;
  start?: number;
  end?: number;
  start_time?: number;
  end_time?: number;
  words?: Array<{
    start?: number;
    end?: number;
    start_time?: number;
    end_time?: number;
    text?: string;
    word?: string;
  }>;
}

export interface WaveformScrubberProps {
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  audioUrl?: string;
  lines?: LyricLine[];
  isPlaying?: boolean;
  className?: string;
  /** Pre-computed normalized peaks (0-1); skips client-side decoding when provided. */
  peaks?: number[] | null;
  /** The peaks are still on their way: don't download and decode the audio meanwhile. */
  deferDecode?: boolean;
  /** Render lyric line start markers along the track. */
  showMarkers?: boolean;
  /** A stretch of the song marked along the top (the part that repeats in practice). */
  range?: { start: number; end: number } | null;
}

const BAR_COUNT = 100;

/** The waveform bars: re-rendered when the playhead passes a bar, not on every frame. */
const WaveformBars = React.memo(function WaveformBars({
  bars,
  playedCount,
}: {
  bars: number[];
  playedCount: number;
}) {
  return (
    <>
      {bars.map((height, i) => {
        const isPlayed = i < playedCount;
        return (
          <div
            key={i}
            data-testid="waveform-bar"
            data-played={isPlayed ? 'true' : 'false'}
            className={`flex-1 transition-colors duration-100 ${
              isPlayed
                ? 'bg-theme-sung'
                : 'bg-theme-text-muted/25 group-hover:bg-theme-text-muted/35'
            }`}
            style={{ height: `${Math.max(12, Math.round(height * 100))}%` }}
          />
        );
      })}
    </>
  );
});

export const WaveformScrubber: React.FC<WaveformScrubberProps> = ({
  currentTime,
  duration,
  onSeek,
  audioUrl,
  lines,
  isPlaying = false,
  className = '',
  peaks,
  deferDecode = false,
  showMarkers = false,
  range = null,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [decodedPeaks, setDecodedPeaks] = useState<number[] | null>(null);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  // Screen readers announce a focused slider whenever its value changes, so while the song
  // plays the slider holds the last position the user chose (the playhead keeps moving).
  const [isFocused, setIsFocused] = useState(false);
  const [heldTime, setHeldTime] = useState(currentTime);
  const currentTimeRef = useRef(currentTime);
  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);
  useEffect(() => {
    if (isPlaying) setHeldTime(currentTimeRef.current);
  }, [isPlaying]);
  const sliderTime = isFocused && isPlaying ? heldTime : currentTime;

  // Mode A: Instant deterministic energy envelope (0ms, no network, runs everywhere)
  const fallbackBars = useMemo(() => {
    const bars: number[] = [];
    const totalDuration = Number.isFinite(duration) && duration > 0 ? duration : 100;

    for (let i = 0; i < BAR_COUNT; i++) {
      const centerTime = ((i + 0.5) / BAR_COUNT) * totalDuration;
      const windowWidth = totalDuration / BAR_COUNT;

      // Check vocal line activity
      const hasVocal = lines?.some((l) => {
        const lStart = (typeof l.start_time === 'number' ? l.start_time : l.start) ?? 0;
        const lEnd = (typeof l.end_time === 'number' ? l.end_time : l.end) ?? 0;
        return lStart <= centerTime + windowWidth && lEnd >= centerTime - windowWidth;
      });

      const baseEnergy = hasVocal ? 0.72 : 0.24;
      // Deterministic harmonics to create natural waveform peaks and valleys
      const harmonic = 0.18 * Math.sin(i * 0.42) + 0.08 * Math.cos(i * 0.85);
      const height = Math.min(1.0, Math.max(0.12, baseEnergy + harmonic));
      bars.push(height);
    }
    return bars;
  }, [duration, lines]);

  // Mode B: Web Audio API peak extraction if AudioContext is available. It downloads the
  // whole master (about 40 MB for a 4-minute WAV), so it only runs once the server's peaks
  // are known to be unavailable.
  useEffect(() => {
    const targetUrl = audioUrl;
    if (deferDecode || (peaks && peaks.length > 0)) return;
    if (!targetUrl || typeof window === 'undefined') return;
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    let isCancelled = false;
    const abortController = new AbortController();

    async function extractPeaks() {
      if (!targetUrl) return;
      let audioCtx: AudioContext | undefined;
      try {
        const response = await fetch(targetUrl, {
          signal: abortController.signal,
          credentials: 'same-origin',
        });
        if (!response.ok) return;
        const arrayBuffer = await response.arrayBuffer();
        if (isCancelled) return;

        audioCtx = new AudioContextClass();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        if (isCancelled) return;

        const channelData = audioBuffer.getChannelData(0);
        const step = Math.floor(channelData.length / BAR_COUNT);
        const peaks: number[] = [];

        for (let i = 0; i < BAR_COUNT; i++) {
          const start = i * step;
          const end = Math.min(start + step, channelData.length);
          let sum = 0;
          for (let j = start; j < end; j++) {
            sum += Math.abs(channelData[j]);
          }
          const avg = end > start ? sum / (end - start) : 0;
          peaks.push(Math.min(1.0, Math.max(0.12, avg * 3.5)));
        }

        if (!isCancelled) {
          setDecodedPeaks(peaks);
        }
      } catch {
        // Fallback gracefully to Mode A
      } finally {
        // Also when the audio could not be decoded: a browser allows a page only a few
        // contexts, and one was left open for every song whose file it could not read
        void audioCtx?.close().catch(() => {});
      }
    }

    extractPeaks();

    return () => {
      isCancelled = true;
      abortController.abort();
    };
  }, [audioUrl, peaks, deferDecode]);

  const providedBars = useMemo(() => {
    if (!peaks || peaks.length === 0) return null;
    if (peaks.length === BAR_COUNT) return peaks.map((p) => Math.min(1, Math.max(0.12, p)));
    // Resample arbitrary-length peaks to BAR_COUNT buckets (max per bucket)
    const out: number[] = [];
    for (let i = 0; i < BAR_COUNT; i++) {
      const start = Math.floor((i / BAR_COUNT) * peaks.length);
      const end = Math.max(start + 1, Math.floor(((i + 1) / BAR_COUNT) * peaks.length));
      let m = 0;
      for (let j = start; j < end && j < peaks.length; j++) m = Math.max(m, peaks[j] || 0);
      out.push(Math.min(1, Math.max(0.12, m)));
    }
    return out;
  }, [peaks]);

  const bars = providedBars || decodedPeaks || fallbackBars;

  const markerPercents = useMemo(() => {
    if (!showMarkers || !lines || !Number.isFinite(duration) || duration <= 0) return [];
    return lines
      .map((l) => (typeof l.start_time === 'number' ? l.start_time : l.start) ?? -1)
      .filter((t) => t >= 0 && t <= duration)
      .map((t) => (t / duration) * 100);
  }, [showMarkers, lines, duration]);
  const rangeStart = range?.start;
  const rangeEnd = range?.end;
  const rangeSpan = useMemo(() => {
    if (rangeStart === undefined || rangeEnd === undefined) return null;
    if (!Number.isFinite(duration) || duration <= 0 || !(rangeEnd > rangeStart)) return null;
    const left = Math.min(100, Math.max(0, (rangeStart / duration) * 100));
    const right = Math.min(100, Math.max(0, (rangeEnd / duration) * 100));
    return right > left ? { left, width: right - left } : null;
  }, [rangeStart, rangeEnd, duration]);
  const progressPercent =
    Number.isFinite(duration) && duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0;
  // A bar counts as played once the playhead passes its centre
  const playedCount = Math.max(
    0,
    Math.min(bars.length, Math.floor((progressPercent / 100) * bars.length + 0.5))
  );

  const seekFromClientX = useCallback(
    (clientX: number) => {
      if (!containerRef.current || !Number.isFinite(duration) || duration <= 0 || isNaN(clientX))
        return;
      const rect = containerRef.current.getBoundingClientRect();
      const inputEl = containerRef.current.querySelector('input');
      const inputRect = inputEl ? inputEl.getBoundingClientRect() : null;
      const activeRect =
        rect && rect.width > 0 ? rect : inputRect && inputRect.width > 0 ? inputRect : rect;
      const width =
        activeRect && activeRect.width > 0
          ? activeRect.width
          : containerRef.current.clientWidth || 300;
      if (!width || isNaN(width)) return;
      const left = activeRect ? activeRect.left : 0;
      const ratio = Math.max(0, Math.min(1, (clientX - left) / width));
      if (!isNaN(ratio)) {
        const targetTime = ratio * duration;
        if (Number.isFinite(targetTime)) {
          setHeldTime(targetTime);
          onSeek(targetTime);
        }
      }
    },
    [duration, onSeek]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only the primary button scrubs: a right or middle press opens a menu or scrolls, and
    // its release often never arrives, which left the scrubber dragging on every hover
    if (e.button > 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_err) {
      void _err;
    }
    setIsDragging(true);
    const clientX = e.clientX ?? (e.nativeEvent as unknown as MouseEvent)?.clientX;
    if (clientX !== undefined && !isNaN(clientX)) {
      seekFromClientX(clientX);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (containerRef.current && e.pointerType !== 'touch') {
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width > 0 && Number.isFinite(e.clientX)) {
        setHoverRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)));
      }
    }
    if (isDragging) {
      const clientX = e.clientX ?? (e.nativeEvent as unknown as MouseEvent)?.clientX;
      if (clientX !== undefined && !isNaN(clientX)) {
        seekFromClientX(clientX);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      const clientX = e.clientX ?? (e.nativeEvent as unknown as MouseEvent)?.clientX;
      if (clientX !== undefined && !isNaN(clientX)) {
        seekFromClientX(clientX);
      }
      setIsDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch (_err) {
        void _err;
      }
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid="waveform-scrubber"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      // The capture can end without a pointerup (another element takes it, the tab loses
      // the pointer): the drag is over then too
      onLostPointerCapture={() => setIsDragging(false)}
      onPointerLeave={() => setHoverRatio(null)}
      // The real control is the invisible range input below, so the focus ring goes here
      className={`group relative flex h-14 w-full cursor-pointer select-none items-center gap-[2px] overflow-hidden px-0.5 touch-none has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-theme-focus ${className}`}
    >
      <WaveformBars bars={bars} playedCount={playedCount} />

      {/* Lyric line markers */}
      {markerPercents.map((pct, i) => (
        <span
          key={`m-${i}`}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 h-1.5 w-px bg-theme-text-muted"
          style={{ left: `${pct}%` }}
        />
      ))}

      {/* The stretch that repeats */}
      {rangeSpan && (
        <span
          aria-hidden="true"
          data-testid="waveform-range"
          className="pointer-events-none absolute top-0 h-0.5 bg-theme-accent"
          style={{ left: `${rangeSpan.left}%`, width: `${rangeSpan.width}%` }}
        />
      )}

      {/* Hover position indicator */}
      {hoverRatio !== null && Number.isFinite(duration) && duration > 0 && !isDragging && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1 z-10 w-px bg-theme-text/50"
            style={{ left: `${hoverRatio * 100}%` }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 z-30 -translate-x-1/2 bg-theme-surface-raised px-1.5 py-0.5 tabular-nums text-xs text-theme-text"
            style={{ left: `${Math.min(96, Math.max(4, hoverRatio * 100))}%` }}
          >
            {formatTime(hoverRatio * duration)}
          </span>
        </>
      )}

      {/* Playhead Progress Needle */}
      <div
        data-testid="waveform-playhead"
        className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-theme-text"
        style={{ left: `${progressPercent}%` }}
      />

      {/* Accessible Range Input Overlay (Preserves Keyboard Navigation & A11y Tests) */}
      <Tooltip
        content="Scrub audio timeline (±5s seek)"
        hotkey={['←', '→']}
        position="top"
        className="w-full absolute inset-0 cursor-pointer z-20"
      >
        <input
          type="range"
          min={0}
          max={Number.isFinite(duration) && duration > 0 ? duration : 100}
          step={0.1}
          value={sliderTime}
          onChange={(e) => {
            const val = parseFloat(e.target.value);
            if (Number.isFinite(val) && Number.isFinite(duration) && duration > 0) {
              setHeldTime(val);
              onSeek(val);
            }
          }}
          onKeyDown={(e) => {
            if (!Number.isFinite(duration) || duration <= 0) return;
            const target = seekTargetForKey(e, currentTime, duration);
            if (target === null) return;
            e.preventDefault();
            setHeldTime(target);
            onSeek(target);
          }}
          onFocus={() => {
            setHeldTime(currentTime);
            setIsFocused(true);
          }}
          onBlur={() => setIsFocused(false)}
          aria-label="Audio timeline position"
          aria-valuemin={0}
          aria-valuemax={Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 100}
          aria-valuenow={Math.round(sliderTime)}
          aria-valuetext={`${formatTime(sliderTime)} of ${formatTime(duration)}`}
          className="w-full h-full min-h-[44px] opacity-0 cursor-pointer z-20 touch-none py-2"
        />
      </Tooltip>
    </div>
  );
};
