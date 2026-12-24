/**
 * Studio Workspace
 *
 * The one-screen studio: song header, stage preview and timeline editor in the main
 * column, and the Audio Mix / Stage Look inspector on the right. On phones the three
 * areas become tabs (Stage / Timeline / Mix & Look) and the page scrolls normally.
 */

import React, { useCallback, useMemo } from 'react';
import { StudioMetaHeader } from '../StudioMetaHeader';
import { MobileStudioWorkspaceTabs } from '../MobileStudioWorkspaceTabs';
import { LyricTimelineEditor } from '../LyricTimelineEditor';
import { AudioControls } from '../AudioControls';
import { VisualThemePicker } from '../VisualThemePicker';
import { LyricLine, ProjectState, StudioWorkspaceTab } from '../../types';
import type { UseStudioAudioReturn } from '../../hooks/useStudioAudio';
import type { UseMixControllerReturn } from '../../hooks/useMixController';
import type { UseVisualThemeReturn } from '../../hooks/useVisualTheme';
import type { UseQualityJobsReturn } from '../../hooks/useQualityJobs';
import type { UsePracticeReturn } from '../../hooks/usePractice';
import { useCapabilities } from '../../hooks/useCapabilities';
import { useProjectStageInputs } from '../../hooks/useProjectStageInputs';
import type { GuideAction } from '../../utils/guideActions';
import { checkupFixCount } from '../../utils/songCheckup';
import { normalizeSingerRole } from '../stage/singers';
import { FirstSongCard } from './FirstSongCard';
import { PracticePanel } from '../practice/PracticePanel';
import { PracticePitchLane } from '../practice/PracticePitchLane';
import { useWorkspaceTabs, workspacePanelProps } from './workspacePanels';
import { cn } from '../../utils/cn';
import { isJobActive, vocalSplitBusyReason } from '../../utils/jobs';
import { singerPartsInLines } from '../../utils/vocalLevels';
import { songKey as keyOfSong } from '../../utils/songKey';
import { OPEN_SHEET_COMMAND } from '../../utils/sheetLink';
import { useCommandPalette } from '../commandPalette/context';
import { ErrorBoundary } from '../ErrorBoundary';

export interface StudioWorkspaceProps {
  project: ProjectState;
  activeTab: StudioWorkspaceTab;
  onSelectTab: (tab: StudioWorkspaceTab) => void;
  hasUnsavedChanges: boolean;
  onLyricsDirtyChange: (isDirty: boolean) => void;
  onSaveLines: (lines: LyricLine[]) => Promise<void>;
  onAdoptSavedLines?: (lines: LyricLine[], lyricsRev?: number) => void;
  onSaveReady?: (save: () => Promise<void>) => void;
  onEditChord: (index: number, chord: string) => void;
  /** Sets the song's key by hand (null takes the choice back). */
  onChooseKey?: (key: string | null) => void;
  /** Detects the song's chords again. */
  onDetectChords?: () => void;
  detectingChords?: boolean;
  onOpenEditModal: () => void;
  /** Left out for somebody else's song: only its maker and the owner delete it. */
  onOpenDeleteModal?: () => void;
  /** Opens the song check-up from the header's status badges. */
  onOpenCheckup?: () => void;
  /** The song is one of the current nickname's favourites, and the heart that changes it. */
  favorite?: boolean;
  onToggleFavorite?: () => void;
  onCustomInstrumentalUploaded: (url: string) => void;
  audio: UseStudioAudioReturn;
  mix: UseMixControllerReturn;
  theme: UseVisualThemeReturn;
  showVisualizer: boolean;
  onToggleVisualizer: () => void;
  showChordBar: boolean;
  onToggleChordBar: () => void;
  /** Stem re-separation, lyric re-alignment, vocal split and song loop jobs. */
  quality?: UseQualityJobsReturn;
  /** The getting-started card for a first-time user, and where its steps go. */
  showFirstSongCard?: boolean;
  onDismissFirstSongCard?: () => void;
  onGuideAction?: (action: GuideAction) => void;
  /** Practice: its panel takes the timeline's place while it is on. */
  practice?: UsePracticeReturn;
}

/** Mobile tab visibility; every panel is visible from `md` up. */
const panelVisibility = (active: StudioWorkspaceTab, ...tabs: StudioWorkspaceTab[]) =>
  tabs.includes(active) ? 'block' : 'hidden md:block';

const StudioWorkspaceView: React.FC<StudioWorkspaceProps> = ({
  project,
  activeTab,
  onSelectTab,
  hasUnsavedChanges,
  onLyricsDirtyChange,
  onSaveLines,
  onAdoptSavedLines,
  onSaveReady,
  onEditChord,
  onChooseKey,
  onDetectChords,
  detectingChords,
  onOpenEditModal,
  onOpenDeleteModal,
  onOpenCheckup,
  favorite,
  onToggleFavorite,
  onCustomInstrumentalUploaded,
  audio,
  mix,
  theme,
  showVisualizer,
  onToggleVisualizer,
  showChordBar,
  onToggleChordBar,
  quality,
  showFirstSongCard = false,
  onDismissFirstSongCard,
  onGuideAction,
  practice,
}) => {
  const asTabs = useWorkspaceTabs();
  const firstSongCard = showFirstSongCard && onDismissFirstSongCard && onGuideAction;
  const toCheck = useMemo(
    () => (firstSongCard ? checkupFixCount(project) : 0),
    [firstSongCard, project]
  );
  const syncJobActive = isJobActive(project.sync_job);
  const vocalSplitActive = isJobActive(project.vocal_split_job);
  // What this server can run (vocal splits, song loops), asked only where one can be started
  const capabilities = useCapabilities(Boolean(quality));
  const splitCapabilities = capabilities?.separation.vocal_parts;
  const splitBusyReason = vocalSplitBusyReason(project);
  // The sheet is opened by the palette's command, which asks about unsaved lyric edits
  const palette = useCommandPalette();
  const openSheet = useCallback(() => {
    palette?.runCommand(OPEN_SHEET_COMMAND);
  }, [palette]);
  const singerParts = useMemo(() => singerPartsInLines(project.lines), [project.lines]);
  // The song's key: chosen by hand, else read from its chords, else the melody's guess
  const { chosen_key: chosenKey, chords: songChords, vocal_range: songRange } = project;
  const songKey = useMemo(
    () => keyOfSong({ chosen_key: chosenKey, chords: songChords, vocal_range: songRange }),
    [chosenKey, songChords, songRange]
  );
  const vocalParts = useMemo(
    () => ({
      levels: mix.vocalLevels,
      guideVolume: mix.guideVolume,
      onLevelsChange: mix.setVocalLevels,
      onLevelsCommit: mix.commitVocalLevels,
      singerParts,
      partNames: project.part_names,
      // One split runs at a time: each row shows its own job and waits for the other's
      ...(quality
        ? Object.fromEntries(
            (
              [
                ['split', 'lead_backing'],
                ['voiceSplit', 'male_female'],
              ] as const
            ).map(([prop, kind]) => {
              const job = project.vocal_split_job;
              const other = job && job.kind !== kind && isJobActive(job);
              return [
                prop,
                {
                  split: project.vocal_splits?.[kind],
                  job: job?.kind === kind ? job : null,
                  capability: splitCapabilities?.find((split) => split.id === kind),
                  onSplit: () => void quality.startVocalSplit(kind),
                  onCancel: () => void quality.cancelVocalSplit(),
                  busyReason:
                    splitBusyReason ??
                    (other ? 'Wait for the other vocal split to finish first' : null),
                },
              ];
            })
          )
        : {}),
    }),
    [
      mix.vocalLevels,
      mix.guideVolume,
      mix.setVocalLevels,
      mix.commitVocalLevels,
      singerParts,
      project.part_names,
      quality,
      project.vocal_splits,
      project.vocal_split_job,
      splitCapabilities,
      splitBusyReason,
    ]
  );
  const songLoopCapability = capabilities?.song_loop;
  const songLoop = useMemo(
    () =>
      quality
        ? {
            loop: project.song_loop,
            job: project.song_loop_job,
            capability: songLoopCapability,
            onMake: (prompt: string, model?: string) => void quality.startSongLoop(prompt, model),
            onCancel: () => void quality.cancelSongLoop(),
            onRemove: () => void quality.removeSongLoop(),
          }
        : undefined,
    [quality, project.song_loop, project.song_loop_job, songLoopCapability]
  );
  const { backgroundMedia, backgroundStyle, artworkUrl } = useProjectStageInputs(project, theme);
  const practicePanel = useMemo(
    () =>
      practice?.on ? (
        <PracticePanel
          practice={practice}
          lines={project.lines}
          mix={mix}
          className={cn(
            panelVisibility(activeTab, 'stage'),
            'studio:min-h-0 studio:flex-1 studio:overflow-y-auto'
          )}
        />
      ) : undefined,
    [practice, project.lines, mix, activeTab]
  );
  // The singer's pitch against the melody, under the stage's screen once the microphone is
  // asked for (whatever came of it: without one the melody is still drawn)
  const practiceOn = Boolean(practice?.on);
  const practiceMic = practice?.mic;
  const practiceMelody = practice?.melody.melody ?? null;
  const pitchLane = useMemo(
    () =>
      practiceOn && practiceMic?.wanted ? (
        <PracticePitchLane
          melody={practiceMelody}
          semitones={mix.appliedSemitones}
          playbackRate={audio.playbackRate}
          subscribe={practiceMic.subscribe}
        />
      ) : undefined,
    [practiceOn, practiceMic, practiceMelody, mix.appliedSemitones, audio.playbackRate]
  );
  const hasDuetLines = project.lines.some((l) => normalizeSingerRole(l.singer) !== 'singer1');

  const firstSongSteps = firstSongCard ? (
    <FirstSongCard toCheck={toCheck} onAction={onGuideAction} onDismiss={onDismissFirstSongCard} />
  ) : null;

  return (
    <div
      data-testid="studio-workspace"
      data-stage-size={theme.stageSize}
      className={cn(
        'flex flex-col gap-3 px-3 pt-3 sm:px-4',
        'md:grid md:grid-cols-[minmax(0,1fr)_minmax(300px,340px)] md:items-start md:gap-4 md:pb-3',
        'lg:grid-cols-[minmax(0,1fr)_360px] lg:px-6',
        'studio:h-full studio:min-h-0 studio:items-stretch'
      )}
    >
      <section
        aria-label="Stage and timeline"
        // On a phone its parts lie straight in the workspace's column (`contents`), so the
        // tab list stays pinned down the whole page, the Mix & Look panels included: a
        // pinned bar lets go where its own box ends, and this one ends above them
        className="contents min-w-0 flex-col gap-3 md:flex studio:min-h-0"
      >
        <StudioMetaHeader
          project={project}
          onOpenEditModal={onOpenEditModal}
          onOpenDeleteModal={onOpenDeleteModal}
          onOpenCheckup={onOpenCheckup}
          favorite={favorite}
          onToggleFavorite={onToggleFavorite}
          practiceOn={practice?.on}
          onTogglePractice={practice?.toggle}
        />

        {/* Beside a stage there is room for the first-song steps above it. On a phone they
            come after it (below): above, they pushed the stage of a song just opened under
            the player on a screen as short as an iPhone's */}
        {!asTabs && firstSongSteps}

        <MobileStudioWorkspaceTabs
          activeTab={activeTab}
          onSelectTab={onSelectTab}
          hasUnsavedChanges={hasUnsavedChanges}
        />

        <div
          data-testid="workspace-stage-timeline-container"
          className={cn(
            panelVisibility(activeTab, 'stage', 'timeline'),
            'studio:min-h-0 studio:flex-1'
          )}
        >
          <LyricTimelineEditor
            lines={project.lines}
            getCurrentTime={audio.getCurrentTime}
            duration={audio.duration}
            isPlaying={audio.isPlaying}
            playbackRate={audio.playbackRate}
            audioRef={audio.audioRef}
            onTogglePlay={audio.handleTogglePlay}
            onSeek={audio.handleSeek}
            onSaveLines={onSaveLines}
            onAdoptSavedLines={onAdoptSavedLines}
            lyricsRev={project.lyrics_rev ?? 0}
            onSaveReady={onSaveReady}
            albumArtUrl={project.thumbnail_url}
            artworkUrl={artworkUrl}
            backgroundMedia={backgroundMedia}
            backgroundStyle={backgroundStyle}
            backgroundPalette={theme.backgroundPalette}
            selectedTheme={theme.selectedTheme}
            themeSungColor={theme.activeSungColor}
            themeUnsungColor={theme.activeUnsungColor}
            singer2SungColor={theme.activeSinger2Color}
            bothSungColor={theme.activeBothColor}
            partNames={project.part_names}
            syncReport={project.sync_report}
            onDirtyChange={onLyricsDirtyChange}
            aspectRatio={theme.aspectRatio}
            fontSizeScale={theme.fontSizeScale}
            projectId={project.id}
            trackTitle={project.title}
            trackArtist={project.artist}
            showVisualizer={showVisualizer}
            onToggleVisualizer={onToggleVisualizer}
            analyserNode={audio.analyserNode}
            chords={project.chords}
            showChordBar={showChordBar}
            onToggleChordBar={onToggleChordBar}
            semitones={mix.semitones}
            onSemitonesChange={mix.setSemitones}
            keyHint={songKey?.name}
            onEditChord={onEditChord}
            onOpenSheet={openSheet}
            syncMode={theme.syncMode}
            onSyncModeChange={theme.setSyncMode}
            activeWorkspaceTab={activeTab}
            syncJob={project.sync_job}
            onStartBackgroundRealign={quality?.startBackgroundRealign}
            onCancelRealign={quality ? () => void quality.cancelRealign() : undefined}
            practicePanel={practicePanel}
            underScreen={pitchLane}
          />
        </div>

        {asTabs && firstSongSteps}
      </section>

      <aside
        aria-label="Inspector"
        // Beside the stage and timeline on desktop, divided from them by a rule
        className="flex min-w-0 flex-col gap-1 studio:-mr-1 studio:min-h-0 studio:overflow-y-auto studio:border-l-2 studio:border-theme-border studio:pl-5 studio:pr-1"
      >
        <div
          id="workspace-panel-mix-audio"
          {...workspacePanelProps('mix', asTabs)}
          data-testid="studio-panel-audio"
          className={cn(panelVisibility(activeTab, 'mix'), 'scroll-mt-3')}
        >
          <ErrorBoundary isolate>
            <AudioControls
              projectId={project.id}
              instrumentalUrl={project.instrumental_url}
              vocalsUrl={project.vocals_url}
              semitones={mix.semitones}
              guideVolume={mix.guideVolume}
              onSemitonesChange={mix.setSemitones}
              onGuideVolumeChange={mix.setGuideVolume}
              onGuideVolumeCommit={mix.commitGuideVolume}
              isRemixing={mix.isRemixing}
              // A change that failed is not on its way: the panel says so in its place
              isMixPending={mix.isPending && !mix.isRemixing && !mix.failed}
              mixFailed={mix.failed}
              onRequestRemix={() => void mix.applyNow()}
              onCustomInstrumentalUploaded={onCustomInstrumentalUploaded}
              vocalRange={project.vocal_range}
              songKey={songKey}
              onChooseKey={onChooseKey}
              onDetectChords={onDetectChords}
              detectingChords={detectingChords}
              separation={project.separation}
              separationJob={project.separation_job}
              onImproveStems={quality?.openReseparate}
              onCancelReseparation={quality ? () => void quality.cancelReseparation() : undefined}
              stemsBusyReason={
                syncJobActive
                  ? 'Wait for the lyric re-alignment to finish first'
                  : vocalSplitActive
                    ? 'Wait for the vocal split to finish first'
                    : null
              }
              vocalParts={vocalParts}
            />
          </ErrorBoundary>
        </div>

        <div
          id="workspace-panel-mix-theme"
          {...workspacePanelProps('mix', asTabs)}
          data-testid="studio-panel-theme"
          className={cn(panelVisibility(activeTab, 'mix'), '')}
        >
          <VisualThemePicker
            selectedTheme={theme.selectedTheme}
            onSelectTheme={theme.setSelectedTheme}
            aspectRatio={theme.aspectRatio}
            onChangeAspectRatio={theme.setAspectRatio}
            onCustomBgUploaded={theme.setCustomBgId}
            customBgId={theme.customBgId}
            backgroundStyle={theme.backgroundStyle}
            onBackgroundStyleChange={theme.setBackgroundStyle}
            hasArtwork={Boolean(project.thumbnail_url)}
            songLoop={songLoop}
            customSungColor={theme.customSungColor}
            onCustomSungColorChange={theme.setCustomSungColor}
            customUnsungColor={theme.customUnsungColor}
            onCustomUnsungColorChange={theme.setCustomUnsungColor}
            fontSizeScale={theme.fontSizeScale}
            onFontSizeScaleChange={theme.setFontSizeScale}
            onResetThemeDefaults={theme.resetThemeDefaults}
            showDuetColors={hasDuetLines}
            customSinger2Color={theme.customSinger2Color}
            onCustomSinger2ColorChange={theme.setCustomSinger2Color}
            customBothColor={theme.customBothColor}
            onCustomBothColorChange={theme.setCustomBothColor}
            stageSize={theme.stageSize}
            onStageSizeChange={theme.setStageSize}
          />
        </div>
      </aside>
    </div>
  );
};

// Memoized: the app re-renders for dialogs, toasts and the header; the workspace only
// when its own inputs change
export const StudioWorkspace = React.memo(StudioWorkspaceView);
