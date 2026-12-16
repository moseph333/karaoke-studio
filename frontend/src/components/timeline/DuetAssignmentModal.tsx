/**
 * Duet Assignment Modal Component
 *
 * Bulk-assigns lyric lines to singer roles by alternating pattern (1x1, 2x2), a line
 * range, automatic pause clustering (gaps >= the threshold), or by voice (the server tells
 * two voices apart on the vocal stem), with a live preview of the resulting split. While
 * some line has another singer, one button sets every line back to Singer 1.
 */

import React, { useState, useMemo, useEffect } from 'react';
import { Check } from 'lucide-react';
import { LyricLine, SingerRole, BulkAssignOptions, VoicePartsReport } from '../../types';
import { apiFetch, readApiError } from '../../api';
import { Dialog, DialogFooter, DialogHeader } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { SegmentedControl, type SegmentedOption } from '../ui/SegmentedControl';
import { Tabs } from '../ui/Tabs';
import { SINGER_CONFIG } from '../stage/singers';
import { fieldFocus } from '../ui/variants';

export type { BulkAssignOptions };

type DuetMode = 'range' | 'alternating' | 'auto' | 'voice';

/** The server's answer to GET …/voice-parts: each line's part when two voices were found. */
type VoiceAnswer = VoicePartsReport & { parts: { id: number; singer: SingerRole }[] };

const singerOption = (role: SingerRole, label: string): SegmentedOption<SingerRole> => {
  const Icon = SINGER_CONFIG[role].Icon;
  return { value: role, label, icon: <Icon className="h-3.5 w-3.5" aria-hidden="true" /> };
};

const groupLabel = 'text-sm font-semibold text-theme-text';

const numberInput = `w-full min-h-[44px] border border-theme-border bg-transparent px-3 py-2 text-base tabular-nums text-theme-text ${fieldFocus} mouse:text-sm`;

/**
 * A line number typed as a draft. A value inside the range applies as it is typed, so the
 * preview follows; one below the minimum waits, because it may be the first digit of a
 * larger number ("1" of "12" when the range starts at 5), and is clamped when the field
 * loses focus. (Clamping every keystroke turned "12" typed over 5 into 512.)
 */
const LineNumberInput: React.FC<{
  id: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}> = ({ id, min, max, value, onChange }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        const typed = parseInt(e.target.value, 10);
        if (Number.isFinite(typed) && typed >= min) onChange(clamp(typed));
      }}
      onBlur={() => {
        if (draft === null) return;
        const typed = parseInt(draft, 10);
        setDraft(null);
        if (Number.isFinite(typed)) onChange(clamp(typed));
      }}
      className={numberInput}
    />
  );
};

export interface DuetAssignmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  lines: LyricLine[];
  onApply: (options: BulkAssignOptions) => void;
  selectedLineIndex?: number;
  /** The song, for assigning parts by voice (offered only with a project). */
  projectId?: string;
  /** The tab to show when the dialog opens; left out, it opens where it was last. */
  opensOn?: 'voice';
}

export const DuetAssignmentModal: React.FC<DuetAssignmentModalProps> = ({
  isOpen,
  onClose,
  lines,
  onApply,
  selectedLineIndex = 0,
  projectId,
  opensOn,
}) => {
  const [mode, setMode] = useState<DuetMode>('alternating');
  useEffect(() => {
    // By Voice is only offered with a song to listen to
    if (isOpen && opensOn && projectId) setMode(opensOn);
  }, [isOpen, opensOn, projectId]);

  // By-voice options: asked of the server when the tab opens, again on each opening
  const [voice, setVoice] = useState<VoiceAnswer | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceLoading = mode === 'voice' && !voice && !voiceError;
  useEffect(() => {
    if (!isOpen) {
      setVoice(null);
      setVoiceError(null);
      return;
    }
    if (mode !== 'voice' || !projectId || voice || voiceError) return;
    let cancelled = false;
    apiFetch(`/api/project/${projectId}/voice-parts`)
      .then(async (res) => {
        if (!res.ok) throw new Error(await readApiError(res, 'Could not listen for voices'));
        return (await res.json()) as VoiceAnswer;
      })
      .then((answer) => !cancelled && setVoice(answer))
      .catch((err: unknown) => {
        if (!cancelled) setVoiceError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, projectId, voice, voiceError]);
  const voiceParts = useMemo(
    () => Object.fromEntries((voice?.parts ?? []).map((p) => [p.id, p.singer])),
    [voice]
  ) as Record<number, SingerRole>;

  // Range options
  const [rangeScope, setRangeScope] = useState<'all' | 'custom'>('all');
  const [startLineNum, setStartLineNum] = useState<number>(1);
  const [endLineNum, setEndLineNum] = useState<number>(lines.length || 1);
  const [targetSinger, setTargetSinger] = useState<SingerRole>('singer1');

  // Alternating options
  const [pattern, setPattern] = useState<'1x1' | '2x2'>('1x1');
  const [startSinger, setStartSinger] = useState<SingerRole>('singer1');

  // Auto-suggest options
  const [pauseThreshold, setPauseThreshold] = useState<number>(2.5);
  const [autoStartSinger, setAutoStartSinger] = useState<SingerRole>('singer1');

  // Reset range defaults when lines change
  useEffect(() => {
    if (lines.length > 0) {
      setEndLineNum(lines.length);
      if (selectedLineIndex >= 0 && selectedLineIndex < lines.length) {
        setStartLineNum(selectedLineIndex + 1);
      }
    }
  }, [lines.length, selectedLineIndex]);

  // Calculate live preview distribution
  const preview = useMemo(() => {
    const total = lines.length;
    if (total === 0) return { s1: 0, s2: 0, both: 0, s1Pct: 0, s2Pct: 0, bothPct: 0 };

    let s1 = 0;
    let s2 = 0;
    let both = 0;

    if (mode === 'range') {
      const start = rangeScope === 'all' ? 0 : Math.max(0, startLineNum - 1);
      const end = rangeScope === 'all' ? total - 1 : Math.min(total - 1, endLineNum - 1);

      lines.forEach((line, idx) => {
        let assigned: SingerRole = line.singer ?? 'singer1';
        if (idx >= start && idx <= end) {
          assigned = targetSinger;
        }
        if (assigned === 'singer2') s2++;
        else if (assigned === 'both') both++;
        else s1++;
      });
    } else if (mode === 'alternating') {
      const other: SingerRole = startSinger === 'singer1' ? 'singer2' : 'singer1';
      lines.forEach((_, idx) => {
        let assigned: SingerRole;
        if (pattern === '1x1') {
          assigned = idx % 2 === 0 ? startSinger : other;
        } else {
          const block = Math.floor(idx / 2);
          assigned = block % 2 === 0 ? startSinger : other;
        }
        if (assigned === 'singer2') s2++;
        else if (assigned === 'both') both++;
        else s1++;
      });
    } else if (mode === 'auto') {
      let current: SingerRole = autoStartSinger;
      const other: SingerRole = current === 'singer1' ? 'singer2' : 'singer1';

      lines.forEach((line, idx) => {
        if (idx === 0) {
          if (current === 'singer2') s2++;
          else if (current === 'both') both++;
          else s1++;
          return;
        }
        const prev = lines[idx - 1];
        const gap = line.start_time - prev.end_time;
        if (gap < -0.1) {
          both++;
          return;
        }
        if (gap >= pauseThreshold) {
          current = current === 'singer1' ? other : 'singer1';
        }
        if (current === 'singer2') s2++;
        else if (current === 'both') both++;
        else s1++;
      });
    } else if (mode === 'voice') {
      lines.forEach((line) => {
        const assigned = voiceParts[line.id] ?? line.singer ?? 'singer1';
        if (assigned === 'singer2') s2++;
        else if (assigned === 'both') both++;
        else s1++;
      });
    }

    const s1Pct = Math.round((s1 / total) * 100);
    const s2Pct = Math.round((s2 / total) * 100);
    const bothPct = Math.round((both / total) * 100);
    return { s1, s2, both, s1Pct, s2Pct, bothPct };
  }, [
    lines,
    mode,
    rangeScope,
    startLineNum,
    endLineNum,
    targetSinger,
    pattern,
    startSinger,
    pauseThreshold,
    autoStartSinger,
    voiceParts,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) return;

    if (mode === 'range') {
      const start = rangeScope === 'all' ? 0 : Math.max(0, startLineNum - 1);
      const end =
        rangeScope === 'all' ? lines.length - 1 : Math.min(lines.length - 1, endLineNum - 1);
      onApply({
        mode: 'range',
        startLineIndex: start,
        endLineIndex: end,
        singer: targetSinger,
      });
    } else if (mode === 'alternating') {
      onApply({
        mode: 'alternating',
        pattern,
        startSinger,
      });
    } else if (mode === 'auto') {
      onApply({
        mode: 'auto',
        pauseThreshold,
        startSinger: autoStartSinger,
      });
    } else if (mode === 'voice') {
      if (!voice?.detected) return;
      onApply({ mode: 'voice', parts: voiceParts });
    }
    onClose();
  };

  const thresholdPct = ((pauseThreshold - 1.5) / (5.0 - 1.5)) * 100;

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      titleId="duet-assign-title"
      descriptionId="duet-assign-desc"
      size="lg"
      showDragHandle
    >
      <DialogHeader
        title="Duet parts"
        titleId="duet-assign-title"
        description="Assign lines to Singer 1, Singer 2, or Both"
        descriptionId="duet-assign-desc"
        onClose={onClose}
      />

      <Tabs<DuetMode>
        ariaLabel="Assignment mode"
        value={mode}
        onChange={setMode}
        getTabId={(id) => `duet-mode-${id}`}
        items={[
          {
            id: 'alternating',
            label: 'Alternating',
            controls: 'duet-mode-panel',
          },
          {
            id: 'range',
            label: 'Range',
            controls: 'duet-mode-panel',
          },
          {
            id: 'auto',
            label: 'By pauses',
            controls: 'duet-mode-panel',
          },
          ...(projectId
            ? [
                {
                  id: 'voice' as const,
                  label: 'By Voice',
                  controls: 'duet-mode-panel',
                },
              ]
            : []),
        ]}
      />

      <form onSubmit={handleSubmit} className="mt-4">
        <div
          id="duet-mode-panel"
          role="tabpanel"
          aria-labelledby={`duet-mode-${mode}`}
          className="space-y-4"
        >
          {mode === 'alternating' && (
            <>
              <div className="space-y-1.5">
                <span className={groupLabel}>Pattern</span>
                <SegmentedControl<'1x1' | '2x2'>
                  ariaLabel="Alternation pattern"
                  value={pattern}
                  onChange={setPattern}
                  fullWidth
                  tone="neutral"
                  size="sm"
                  options={[
                    { value: '1x1', label: '1-by-1 (S1, S2, S1...)' },
                    { value: '2x2', label: '2-by-2 (S1, S1, S2, S2...)' },
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <span className={groupLabel}>Starts with</span>
                <SegmentedControl<SingerRole>
                  ariaLabel="Starting singer"
                  value={startSinger}
                  onChange={setStartSinger}
                  fullWidth
                  tone="neutral"
                  size="sm"
                  options={[
                    singerOption('singer1', 'Start with Singer 1'),
                    singerOption('singer2', 'Start with Singer 2'),
                  ]}
                />
              </div>
            </>
          )}

          {mode === 'range' && (
            <>
              <div className="space-y-1.5">
                <span className={groupLabel}>Target Range</span>
                <SegmentedControl<'all' | 'custom'>
                  ariaLabel="Target range"
                  value={rangeScope}
                  onChange={setRangeScope}
                  fullWidth
                  tone="neutral"
                  size="sm"
                  options={[
                    { value: 'all', label: `All Lines (${lines.length})` },
                    { value: 'custom', label: 'Custom Range' },
                  ]}
                />
              </div>

              {rangeScope === 'custom' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="range-start-input"
                      className="mb-1 block text-xs text-theme-text-muted"
                    >
                      From Line #
                    </label>
                    <LineNumberInput
                      id="range-start-input"
                      min={1}
                      max={lines.length || 1}
                      value={startLineNum}
                      onChange={setStartLineNum}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="range-end-input"
                      className="mb-1 block text-xs text-theme-text-muted"
                    >
                      To Line #
                    </label>
                    <LineNumberInput
                      id="range-end-input"
                      min={startLineNum}
                      max={Math.max(startLineNum, lines.length || 1)}
                      value={endLineNum}
                      onChange={setEndLineNum}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <span className={groupLabel}>Assign Role</span>
                <SegmentedControl<SingerRole>
                  ariaLabel="Assign role"
                  value={targetSinger}
                  onChange={setTargetSinger}
                  fullWidth
                  tone="neutral"
                  size="sm"
                  options={[
                    singerOption('singer1', 'Singer 1'),
                    singerOption('singer2', 'Singer 2'),
                    singerOption('both', 'Both'),
                  ]}
                />
              </div>
            </>
          )}

          {mode === 'auto' && (
            <>
              <div className="text-sm leading-relaxed text-theme-text-muted">
                The singer changes at each pause of {pauseThreshold.toFixed(1)}s or more between
                lines. Lines that overlap go to Both.
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="pause-threshold-input" className={groupLabel}>
                    Pause between lines
                  </label>
                  <span className="tabular-nums text-xs font-bold text-theme-text">
                    {pauseThreshold.toFixed(1)}s
                  </span>
                </div>
                <input
                  id="pause-threshold-input"
                  type="range"
                  min="1.5"
                  max="5.0"
                  step="0.5"
                  value={pauseThreshold}
                  onChange={(e) => setPauseThreshold(parseFloat(e.target.value))}
                  className="ks-range min-h-[44px]"
                  style={{ '--ks-range-fill': `${thresholdPct}%` } as React.CSSProperties}
                />
                <div className="flex justify-between tabular-nums text-xs text-theme-text-muted">
                  <span>1.5s (frequent turns)</span>
                  <span>2.5s (standard)</span>
                  <span>5.0s (stanza breaks only)</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className={groupLabel}>Initial Singer</span>
                <SegmentedControl<SingerRole>
                  ariaLabel="Initial singer"
                  value={autoStartSinger}
                  onChange={setAutoStartSinger}
                  fullWidth
                  tone="neutral"
                  size="sm"
                  options={[
                    singerOption('singer1', 'Singer 1 Starts'),
                    singerOption('singer2', 'Singer 2 Starts'),
                  ]}
                />
              </div>
            </>
          )}
          {mode === 'voice' && (
            <div
              data-testid="duet-voice-status"
              role="status"
              className="text-sm leading-relaxed text-theme-text-muted"
            >
              {voiceLoading ? (
                'Listening to the vocal stem for separate voices…'
              ) : voiceError ? (
                <span className="text-theme-warning">{voiceError}</span>
              ) : voice?.detected ? (
                <>
                  <span className="font-semibold text-theme-text">Two voices found.</span> The voice
                  that sings most stays Singer 1; {voice.lines_singer2}{' '}
                  {voice.lines_singer2 === 1 ? 'line goes' : 'lines go'} to Singer 2, judged by
                  pitch and tone.
                </>
              ) : (
                <>
                  <span className="font-semibold text-theme-text">No second voice stands out.</span>{' '}
                  The lines sound like one singer, voices too alike to tell apart, or a second voice
                  on only a few lines. Try Alternating or Range, or set those lines with the singer
                  chip.
                </>
              )}
            </div>
          )}
        </div>

        <div
          data-testid="duet-preview-summary"
          className="mt-5 space-y-1 border-t border-theme-border-subtle pt-3 text-sm"
        >
          <div className="flex items-center justify-between font-semibold text-theme-text">
            <span>Preview</span>
            <span className="tabular-nums text-sm font-normal text-theme-text-muted">
              {lines.length} lines total
            </span>
          </div>
          <div className="grid grid-cols-3 gap-4">
            {(
              [
                ['singer1', 'Singer 1', preview.s1, preview.s1Pct],
                ['singer2', 'Singer 2', preview.s2, preview.s2Pct],
                ['both', 'Both', preview.both, preview.bothPct],
              ] as const
            ).map(([role, label, count, pct]) => {
              const Icon = SINGER_CONFIG[role].Icon;
              return (
                <div key={role} data-role={role}>
                  <div className="flex items-center gap-1.5 text-sm text-theme-text-muted">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {label}
                  </div>
                  <div className="ks-display text-[28px] tabular-nums text-theme-text">
                    {count}{' '}
                    <span className="font-theme-body text-sm font-normal normal-case text-theme-text-muted">
                      ({pct}%)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {lines.some((line) => (line.singer ?? 'singer1') !== 'singer1') && (
          <div
            data-testid="duet-one-singer"
            className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-theme-border-subtle pt-3 text-sm text-theme-text-muted"
          >
            <span>Not a duet? Every line can go back to Singer 1.</span>
            <Button
              variant="secondary"
              onClick={() => {
                onApply({
                  mode: 'range',
                  startLineIndex: 0,
                  endLineIndex: lines.length - 1,
                  singer: 'singer1',
                });
                onClose();
              }}
            >
              Make it one singer
            </Button>
          </div>
        )}

        <DialogFooter>
          <Button variant="secondary" fullWidth="mobile" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            fullWidth="mobile"
            disabled={lines.length === 0 || (mode === 'voice' && !voice?.detected)}
            data-testid="apply-duet-btn"
            leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}
          >
            Apply Assignment
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};
