/**
 * Playback Speed Control Component
 *
 * Compact speed selector (0.5x – 1.5x) with radiogroup semantics and roving focus.
 */

import React, { useRef } from 'react';
import { Gauge } from 'lucide-react';
import { Tooltip } from '../Tooltip';
import { cn } from '../../utils/cn';
import { focusRing } from '../ui/variants';

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1.0, 1.25, 1.5] as const;

export interface PlaybackSpeedControlProps {
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  className?: string;
}

export const PlaybackSpeedControl: React.FC<PlaybackSpeedControlProps> = ({
  playbackRate,
  onPlaybackRateChange,
  className = '',
}) => {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = PLAYBACK_SPEEDS.findIndex((r) => Math.abs(playbackRate - r) < 0.01);

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const last = PLAYBACK_SPEEDS.length - 1;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(last, index + 1);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = Math.max(0, index - 1);
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = last;
    if (next < 0) return;
    // The key is this group's even at either end, where there is no further speed to go
    // to: left unclaimed, the arrow went on to the song and moved it five seconds
    e.preventDefault();
    e.stopPropagation();
    if (next !== index) {
      onPlaybackRateChange(PLAYBACK_SPEEDS[next]);
      refs.current[next]?.focus();
    }
  };

  return (
    <div className={cn('flex items-center gap-1', className)} data-guide="speed">
      <span className="flex items-center pl-1.5 pr-0.5 text-theme-text-muted" aria-hidden="true">
        <Gauge className="h-3.5 w-3.5" />
      </span>
      <div role="radiogroup" aria-label="Playback speed" className="flex items-center gap-0.5">
        {PLAYBACK_SPEEDS.map((rate, index) => {
          const isSelected = index === selectedIndex;
          const label = rate === 1.0 ? '1.0x (Normal)' : `${rate}x`;
          return (
            <Tooltip key={rate} content={`Playback speed: ${label}`} position="top">
              <button
                ref={(el) => {
                  refs.current[index] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={`Playback speed ${rate}x`}
                tabIndex={isSelected || (selectedIndex < 0 && rate === 1.0) ? 0 : -1}
                onClick={() => onPlaybackRateChange(rate)}
                onKeyDown={(e) => onKeyDown(e, index)}
                className={cn(
                  // The chosen speed is underlined in the text colour: yellow in this band
                  // belongs to Play and the played part of the waveform
                  'min-h-[44px] min-w-[44px] mouse:min-h-[30px] mouse:min-w-[36px] border-b-[3px] px-1.5 text-sm font-semibold tabular-nums transition-colors',
                  isSelected
                    ? 'border-theme-text text-theme-text'
                    : 'border-transparent text-theme-text-muted hover:text-theme-text',
                  focusRing
                )}
              >
                {rate}x
              </button>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
};
