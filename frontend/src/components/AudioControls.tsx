/**
 * Audio Controls Component (Mix inspector)
 *
 * Key transposition with the Smart Key Recommender, guide vocal blend, the instrumental
 * source and, when the app wires them, which vocal parts and singers stay in the mix (with
 * splitting the vocals into lead and backing) and which model made the stems (with a way to
 * re-make them). Playback itself lives in the TransportDock.
 *
 * Works controlled (App passes `semitones` / `guideVolume` from useMixController) or
 * standalone, where it keeps its own state and applies changes through `onMixChange`
 * after a short debounce.
 */

import React, { useRef, useState, useEffect, useCallback } from 'react';
import { apiFetch, readApiError } from '../api';
import { useToast } from '../hooks/useToast';
import { MASTER_VOLUME_STORAGE_KEY, MASTER_MUTED_STORAGE_KEY } from '../utils/volumeStorage';
import { parseMediaError, type AudioPlaybackError } from '../utils/audioErrors';
import { PitchTranspositionControl } from './audio/PitchTranspositionControl';
import { GuideVocalControl } from './audio/GuideVocalControl';
import { AudioMixActionsBar } from './audio/AudioMixActionsBar';
import { VocalPartsControl, type VocalPartsControlProps } from './audio/VocalPartsControl';
import { VocalRangeRecommenderModal } from './audio/VocalRangeRecommenderModal';
import { StemQualityControl } from './quality/StemQualityControl';
import { Panel } from './ui/Panel';
import { SeparationInfo, SeparationJob, VocalRangeData } from '../types';
import { formatSemitones } from '../utils/format';
import type { SongKey } from '../utils/songKey';
import { instrumentalTooLarge } from '../utils/uploadLimits';
import { Button } from './ui/Button';

export { MASTER_VOLUME_STORAGE_KEY, MASTER_MUTED_STORAGE_KEY };
export { parseMediaError, type AudioPlaybackError };

const SEMITONE_LIMIT = 12;
const GUIDE_LIMIT = 0.5;
const STANDALONE_DEBOUNCE_MS = 500;

const clampSemitones = (n: number) =>
  Math.max(-SEMITONE_LIMIT, Math.min(SEMITONE_LIMIT, Math.round(Number.isFinite(n) ? n : 0)));

export interface AudioControlsProps {
  projectId: string;
  instrumentalUrl?: string;
  vocalsUrl?: string;
  /** Controlled key offset (requested, not necessarily applied yet). */
  semitones?: number;
  /** Controlled guide vocal level (0-0.5). */
  guideVolume?: number;
  onSemitonesChange?: (semitones: number) => void;
  onGuideVolumeChange?: (volume: number) => void;
  /** Fires when the guide slider is released. */
  onGuideVolumeCommit?: (volume: number) => void;
  /** True while the master mix is being re-rendered. */
  isRemixing?: boolean;
  /** True while a requested change waits for its debounced apply. */
  isMixPending?: boolean;
  /** The last change did not reach the song: what is shown is not what is heard. */
  mixFailed?: boolean;
  /** Re-render the master mix now (used after replacing the instrumental). */
  onRequestRemix?: () => void;
  /** Standalone mode: initial values and the debounced apply callback. */
  initialSemitones?: number;
  initialGuideVolume?: number;
  onMixChange?: (semitones: number, guideVolume: number) => void | Promise<void>;
  mixDebounceMs?: number;
  onCustomInstrumentalUploaded?: (url: string) => void;
  // Vocal range & Smart key recommender
  vocalRange?: VocalRangeData | null;
  /** The key the song is in (`utils/songKey`). */
  songKey?: SongKey | null;
  /** Sets the song's key by hand (null takes the choice back). */
  onChooseKey?: (key: string | null) => void;
  /** Detects the song's chords again. */
  onDetectChords?: () => void;
  detectingChords?: boolean;
  onAnalyzeVocalRange?: () => void | Promise<void>;
  isAnalyzingRange?: boolean;
  /** Stems: how they were made, and re-making them (shown when onImproveStems is set). */
  separation?: SeparationInfo | null;
  separationJob?: SeparationJob | null;
  onImproveStems?: () => void;
  onCancelReseparation?: () => void;
  /** Why the stems cannot be re-made right now, if another job is busy. */
  stemsBusyReason?: string | null;
  /** Which vocal parts and singers stay in the mix, and splitting the vocals into lead and
   * backing (shown when set). */
  vocalParts?: VocalPartsControlProps;
  className?: string;
}

export const AudioControls: React.FC<AudioControlsProps> = ({
  projectId,
  instrumentalUrl,
  semitones: semitonesProp,
  guideVolume: guideVolumeProp,
  onSemitonesChange,
  onGuideVolumeChange,
  onGuideVolumeCommit,
  isRemixing: isRemixingProp,
  isMixPending,
  mixFailed,
  onRequestRemix,
  initialSemitones = 0,
  initialGuideVolume = 0.0,
  onMixChange,
  mixDebounceMs = STANDALONE_DEBOUNCE_MS,
  onCustomInstrumentalUploaded,
  vocalRange: propVocalRange,
  songKey,
  onChooseKey,
  onDetectChords,
  detectingChords,
  onAnalyzeVocalRange: propOnAnalyze,
  isAnalyzingRange: propIsAnalyzing,
  separation,
  separationJob,
  onImproveStems,
  onCancelReseparation,
  stemsBusyReason,
  vocalParts,
  className,
}) => {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingInst, setUploadingInst] = useState(false);

  // Standalone state (ignored when the matching prop is controlled)
  const [localSemitones, setLocalSemitones] = useState(() => clampSemitones(initialSemitones));
  const [localGuide, setLocalGuide] = useState(initialGuideVolume);
  const [isApplyingLocal, setIsApplyingLocal] = useState(false);
  const isSemitonesControlled = semitonesProp !== undefined;
  const isGuideControlled = guideVolumeProp !== undefined;
  const semitones = isSemitonesControlled ? clampSemitones(semitonesProp) : localSemitones;
  const guideVolume = isGuideControlled ? guideVolumeProp : localGuide;
  const isRemixing = isRemixingProp ?? isApplyingLocal;

  useEffect(() => {
    setLocalSemitones(clampSemitones(initialSemitones));
  }, [initialSemitones, projectId]);

  useEffect(() => {
    setLocalGuide(initialGuideVolume);
  }, [initialGuideVolume, projectId]);

  // Debounced standalone apply through onMixChange
  const latestRef = useRef({ semitones, guideVolume });
  latestRef.current = { semitones, guideVolume };
  const applyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMixChangeRef = useRef(onMixChange);
  onMixChangeRef.current = onMixChange;

  useEffect(
    () => () => {
      if (applyTimerRef.current) clearTimeout(applyTimerRef.current);
    },
    []
  );

  const scheduleStandaloneApply = useCallback(() => {
    if (!onMixChangeRef.current) return;
    if (applyTimerRef.current) clearTimeout(applyTimerRef.current);
    applyTimerRef.current = setTimeout(async () => {
      applyTimerRef.current = null;
      const apply = onMixChangeRef.current;
      if (!apply) return;
      setIsApplyingLocal(true);
      try {
        await apply(latestRef.current.semitones, latestRef.current.guideVolume);
      } catch (err) {
        console.error('Failed to apply audio mix:', err);
        toast.error('Failed to apply audio mix.');
      } finally {
        setIsApplyingLocal(false);
      }
    }, mixDebounceMs);
  }, [mixDebounceMs, toast]);

  const updateSemitones = (next: number) => {
    const clamped = clampSemitones(next);
    if (!isSemitonesControlled) {
      setLocalSemitones(clamped);
      latestRef.current = { ...latestRef.current, semitones: clamped };
      scheduleStandaloneApply();
    }
    onSemitonesChange?.(clamped);
  };

  const updateGuide = (next: number) => {
    const clamped = Math.max(0, Math.min(GUIDE_LIMIT, next));
    if (!isGuideControlled) setLocalGuide(clamped);
    onGuideVolumeChange?.(clamped);
  };

  const commitGuide = (next: number) => {
    const clamped = Math.max(0, Math.min(GUIDE_LIMIT, next));
    if (!isGuideControlled) {
      latestRef.current = { ...latestRef.current, guideVolume: clamped };
      scheduleStandaloneApply();
    }
    onGuideVolumeCommit?.(clamped);
  };

  // Vocal Range Recommender & Analysis State
  const [isRecommenderOpen, setIsRecommenderOpen] = useState(false);
  const [internalVocalRange, setInternalVocalRange] = useState<VocalRangeData | null>(
    propVocalRange ?? null
  );
  const [internalIsAnalyzing, setInternalIsAnalyzing] = useState(false);

  useEffect(() => {
    if (propVocalRange !== undefined) setInternalVocalRange(propVocalRange);
  }, [propVocalRange]);

  const activeVocalRange = propVocalRange !== undefined ? propVocalRange : internalVocalRange;
  const activeIsAnalyzing = propIsAnalyzing !== undefined ? propIsAnalyzing : internalIsAnalyzing;

  const handleAnalyzeVocalRange = useCallback(async () => {
    if (propOnAnalyze) {
      await propOnAnalyze();
      return;
    }
    if (!projectId) return;
    setInternalIsAnalyzing(true);
    try {
      const res = await apiFetch(`/api/project/${projectId}/vocal-range`, { method: 'POST' });
      if (!res.ok) throw new Error('Vocal range analysis failed');
      const data: VocalRangeData = await res.json();
      setInternalVocalRange(data);
      toast.success('Vocal range analysis complete');
    } catch (err) {
      console.error('Error analyzing vocal range:', err);
      toast.error('Could not analyze vocal range.');
    } finally {
      setInternalIsAnalyzing(false);
    }
  }, [propOnAnalyze, projectId, toast]);

  const handleApplyTransposition = (newSemitones: number) => {
    const clamped = clampSemitones(newSemitones);
    updateSemitones(clamped);
    toast.success(`Key set to ${formatSemitones(clamped, 'the original key')}`);
  };

  const leadIsBySinger = Boolean(
    vocalParts &&
    ((vocalParts.levels.by === 'lines' && vocalParts.singerParts.length > 1) ||
      (vocalParts.levels.by === 'voices' && vocalParts.voiceSplit?.split))
  );

  const requestRemix = () => {
    if (onRequestRemix) {
      onRequestRemix();
    } else if (onMixChangeRef.current) {
      scheduleStandaloneApply();
    }
  };

  const handleInstrumentalUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeError = instrumentalTooLarge(file);
    if (sizeError) {
      toast.error(sizeError);
      e.target.value = '';
      return;
    }

    setUploadingInst(true);
    const formData = new FormData();
    formData.append('project_id', projectId);
    formData.append('file', file);

    try {
      const res = await apiFetch('/api/upload-instrumental', {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        // The server's detail says why, such as a rejected file, a busy song or a full disk
        toast.error(await readApiError(res, 'Could not upload instrumental file.'));
        return;
      }
      const data = await res.json();
      if (onCustomInstrumentalUploaded && data.instrumental_url) {
        onCustomInstrumentalUploaded(data.instrumental_url);
        toast.success('Custom instrumental uploaded successfully');
      }
      requestRemix();
    } catch (err) {
      console.error('Error uploading instrumental:', err);
      toast.error('Could not upload instrumental file.');
    } finally {
      setUploadingInst(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <Panel
      headingLevel={2}
      title="Audio mix"
      description="Changes apply automatically"
      className={className}
      data-testid="audio-mix-panel"
      data-guide="audio-mix"
    >
      <div className="flex flex-col gap-5">
        {mixFailed && (
          <div
            role="alert"
            data-testid="mix-not-applied"
            className="flex flex-wrap items-center justify-between gap-2 border-2 border-theme-danger p-3 text-sm text-theme-danger"
          >
            <span>The last change was not applied. The song still plays as it was.</span>
            {onRequestRemix && (
              <Button size="sm" variant="secondary" onClick={onRequestRemix}>
                Apply it again
              </Button>
            )}
          </div>
        )}
        <PitchTranspositionControl
          semitones={semitones}
          onSemitoneChange={(delta) => updateSemitones(semitones + delta)}
          onResetPitch={() => updateSemitones(0)}
          vocalRange={activeVocalRange}
          songKey={songKey}
          onChooseKey={onChooseKey}
          onDetectChords={onDetectChords}
          detectingChords={detectingChords}
          onOpenRecommender={() => setIsRecommenderOpen(true)}
          onAnalyzeVocalRange={handleAnalyzeVocalRange}
          isAnalyzingRange={activeIsAnalyzing}
          isMixPending={isMixPending ?? false}
          isRemixing={isRemixing}
        />

        <GuideVocalControl
          guideVolume={guideVolume}
          onGuideVolumeChange={updateGuide}
          onGuideVolumeCommit={commitGuide}
          // The lead is set per singer below: the one guide level has nothing left to set
          disabled={leadIsBySinger}
        />

        {vocalParts && <VocalPartsControl {...vocalParts} />}

        <AudioMixActionsBar
          uploadingInst={uploadingInst}
          fileInputRef={fileInputRef}
          onInstrumentalUpload={handleInstrumentalUpload}
          isCustomInstrumental={Boolean(instrumentalUrl && instrumentalUrl.includes('custom_inst'))}
        />

        {onImproveStems && (
          <StemQualityControl
            separation={separation}
            job={separationJob}
            onImprove={onImproveStems}
            onCancel={onCancelReseparation}
            busyReason={stemsBusyReason}
          />
        )}
      </div>

      <VocalRangeRecommenderModal
        isOpen={isRecommenderOpen}
        onClose={() => setIsRecommenderOpen(false)}
        vocalRange={activeVocalRange}
        songKey={songKey}
        currentSemitones={semitones}
        onApplyTransposition={handleApplyTransposition}
        onAnalyzeVocalRange={handleAnalyzeVocalRange}
        isAnalyzing={activeIsAnalyzing}
      />
    </Panel>
  );
};
