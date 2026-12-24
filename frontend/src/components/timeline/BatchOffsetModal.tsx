/**
 * Batch Offset Modal Component
 *
 * Shifts timestamps for every lyric line, or from the selected line onward, by a typed
 * or preset number of seconds.
 */

import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Dialog, DialogFooter, DialogHeader } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { SegmentedControl } from '../ui/SegmentedControl';
import { focusRing, fieldFocus } from '../ui/variants';
import { cn } from '../../utils/cn';

export interface BatchOffsetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyOffset: (deltaSeconds: number, fromLineIndex: number, toLineIndex?: number) => void;
  selectedLineIndex?: number;
  totalLines: number;
}

const PRESET_OFFSETS = [-1.0, -0.5, -0.1, 0.1, 0.5, 1.0];

export const BatchOffsetModal: React.FC<BatchOffsetModalProps> = ({
  isOpen,
  onClose,
  onApplyOffset,
  selectedLineIndex = 0,
  totalLines,
}) => {
  const [deltaInput, setDeltaInput] = useState<string>('0.5');
  const [scope, setScope] = useState<'all' | 'selected' | 'range'>('all');
  const [endLine, setEndLine] = useState(String(Math.max(1, totalLines)));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const delta = parseFloat(deltaInput);
    if (!Number.isFinite(delta) || isNaN(delta) || delta === 0) return;

    const fromIndex = scope === 'all' ? 0 : selectedLineIndex;
    const parsedEnd = parseInt(endLine, 10);
    const toIndex =
      scope === 'range' && Number.isFinite(parsedEnd)
        ? Math.max(fromIndex, Math.min(totalLines - 1, parsedEnd - 1))
        : totalLines - 1;
    onApplyOffset(delta, fromIndex, toIndex);
    onClose();
  };

  const parsedDelta = parseFloat(deltaInput);
  const isValidDelta = Number.isFinite(parsedDelta) && !isNaN(parsedDelta) && parsedDelta !== 0;

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      titleId="batch-offset-title"
      descriptionId="batch-offset-desc"
      size="md"
      showDragHandle
    >
      <DialogHeader
        title="Batch Timestamp Offset"
        titleId="batch-offset-title"
        description="Shift line and word timings forward or backward"
        descriptionId="batch-offset-desc"
        onClose={onClose}
      />

      <form onSubmit={handleSubmit}>
        <div className="space-y-5">
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-theme-text">Apply Scope</span>
            <SegmentedControl<'all' | 'selected' | 'range'>
              ariaLabel="Apply scope"
              value={scope}
              onChange={setScope}
              fullWidth
              tone="neutral"
              size="sm"
              options={[
                { value: 'all', label: `All Lines (${totalLines})` },
                { value: 'selected', label: `From Line #${selectedLineIndex + 1} Onward` },
                { value: 'range', label: 'Through a line' },
              ]}
            />
            {scope === 'range' && (
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-theme-text">
                  Last line to shift (from #{selectedLineIndex + 1})
                </span>
                <input
                  type="number"
                  min={selectedLineIndex + 1}
                  max={totalLines}
                  value={endLine}
                  onChange={(e) => setEndLine(e.target.value)}
                  className={`min-h-[44px] w-full border border-theme-border bg-transparent px-3.5 py-2.5 text-base tabular-nums text-theme-text ${fieldFocus} mouse:text-sm`}
                />
              </label>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="delta-offset-input" className="text-xs font-semibold text-theme-text">
              Offset Delta (seconds)
            </label>
            <div className="relative">
              <input
                id="delta-offset-input"
                type="number"
                step="0.05"
                value={deltaInput}
                onChange={(e) => setDeltaInput(e.target.value)}
                placeholder="+0.5 or -1.0"
                className={`min-h-[44px] w-full border border-theme-border bg-transparent px-3.5 py-2.5 pr-12 text-base tabular-nums text-theme-text placeholder:text-theme-text-muted ${fieldFocus} mouse:text-sm`}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 tabular-nums text-xs text-theme-text-muted">
                sec
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {PRESET_OFFSETS.map((preset) => {
                const label = preset > 0 ? `+${preset}s` : `${preset}s`;
                const active = parseFloat(deltaInput) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDeltaInput(preset.toString())}
                    aria-pressed={active}
                    className={cn(
                      'min-h-[44px] border px-2.5 py-1 tabular-nums text-xs font-medium transition-colors mouse:min-h-[36px]',
                      active
                        ? 'border-theme-accent text-theme-text'
                        : 'border-theme-border-subtle bg-theme-surface-raised text-theme-text-muted hover:text-theme-text',
                      focusRing
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1 text-sm text-theme-text-muted">
            <p className="flex items-center gap-1.5 font-medium text-theme-text">
              <ShieldCheck className="h-3.5 w-3.5 text-theme-success" aria-hidden="true" />
              Automatic Safeguards:
            </p>
            <p>• Timestamps are strictly clamped at 0.0s (no negative times).</p>
            <p>• Word boundary monotonicity and minimum 10ms token durations are preserved.</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="secondary" fullWidth="mobile" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" fullWidth="mobile" disabled={!isValidDelta}>
            Apply Offset
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};
