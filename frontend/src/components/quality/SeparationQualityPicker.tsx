/**
 * Separation Quality Picker
 *
 * Fast / Balanced / Best as a radio group of cards: what each preset does, roughly how long
 * it takes on CPU, and whether this server can run it (with the reason when it cannot). A
 * preset the server's owner turned off is not listed.
 */

import React, { useId } from 'react';
import type { SeparationPreset, StudioCapabilities } from '../../types';
import {
  PRESET_NAMES,
  defaultPreset,
  offeredPresets,
  presetBlurb,
  presetInfo,
  separationEstimate,
} from '../../utils/quality';
import { cn } from '../../utils/cn';
import { plainReason } from '../../utils/serverReason';
import { Badge } from '../ui/Badge';

export interface SeparationQualityPickerProps {
  value: SeparationPreset;
  onChange: (preset: SeparationPreset) => void;
  /** Server capabilities; until they arrive every preset is offered with typical timings. */
  capabilities?: StudioCapabilities['separation'] | null;
  /** Song length in seconds, for estimates such as "about 6 min on CPU". */
  durationSeconds?: number | null;
  /** The preset that made the song's current stems (re-separation). */
  currentPreset?: SeparationPreset | 'custom' | null;
  legend: string;
  /** Radio group name; must be unique on the page. */
  name: string;
  disabled?: boolean;
  className?: string;
}

export const SeparationQualityPicker: React.FC<SeparationQualityPickerProps> = ({
  value,
  onChange,
  capabilities,
  durationSeconds,
  currentPreset,
  legend,
  name,
  disabled = false,
  className,
}) => {
  const baseId = useId();
  const serverDefault = defaultPreset(capabilities);

  return (
    <fieldset className={cn('min-w-0 space-y-2', className)} disabled={disabled}>
      <legend className="mb-1 text-sm font-semibold text-theme-text">{legend}</legend>
      {/* The choices side by side under a rule each; the chosen one's rule is lit */}
      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
        {offeredPresets(capabilities).map((preset) => {
          const info = presetInfo(preset, capabilities);
          const unavailable = info.available === false;
          const checked = value === preset;
          const titleId = `${baseId}-${preset}-title`;
          const descId = `${baseId}-${preset}-desc`;
          const needsDownload =
            (info.engine === 'roformer' || info.engine === 'stem_fission') &&
            info.weights_cached === false &&
            !unavailable;
          return (
            <label
              key={preset}
              data-testid={`separation-quality-${preset}`}
              className={cn(
                'relative flex min-h-[44px] cursor-pointer flex-col gap-1.5 border-t-[3px] pt-2 text-left transition-colors',
                checked
                  ? 'border-theme-accent'
                  : 'border-theme-border-subtle hover:border-theme-border',
                'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-theme-focus',
                unavailable && 'cursor-not-allowed opacity-60'
              )}
            >
              <span className="flex flex-wrap items-center gap-2">
                <input
                  type="radio"
                  name={name}
                  value={preset}
                  checked={checked}
                  disabled={unavailable}
                  onChange={() => onChange(preset)}
                  aria-labelledby={titleId}
                  aria-describedby={descId}
                  className="h-4 w-4 shrink-0 cursor-pointer accent-[rgb(var(--theme-accent-rgb))] focus:outline-none"
                />
                <span id={titleId} className="ks-display text-[22px] text-theme-text">
                  {PRESET_NAMES[preset]}
                </span>
                {currentPreset === preset ? (
                  <Badge tone="accent">Current</Badge>
                ) : preset === serverDefault && !currentPreset ? (
                  <Badge tone="neutral">Default</Badge>
                ) : null}
              </span>
              <span id={descId} className="space-y-1 text-sm text-theme-text-muted">
                <span className="block">{presetBlurb(preset, capabilities)}</span>
                <span className="block text-theme-text">
                  {separationEstimate(info.cpu_realtime_factor, durationSeconds, info.runs_on)}
                  {info.gpu_recommended ? ' · GPU recommended' : ''}
                </span>
                {unavailable ? (
                  <span className="block text-theme-warning" title={info.reason ?? undefined}>
                    Not available here{info.reason ? `: ${plainReason(info.reason)}` : ''}
                  </span>
                ) : needsDownload ? (
                  <span className="block">Downloads its model on first use</span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
};
