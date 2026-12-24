/* eslint-disable react-refresh/only-export-components */
/**
 * Processing View Component
 *
 * The screen a song is made on: its name, or the link it was started from while it has
 * none (`ProcessingSong`, on the end states too), how far along it is as one large numeral over a
 * bar, the step it is on in plain words with the server's detail under it, the time so far
 * and the time left of the whole song (both counted on between the server's updates; the
 * time left to the nearest few seconds, see `utils/timeLeft`), the four steps as a numbered line, what to
 * expect of the result, a tip for the wait, what happens when it is ready
 * (`ReadyNoticeControl`) with the demo song to open meanwhile, and a two-step cancel. Nothing
 * is said while things work; a notice appears only when the server has gone quiet or the
 * connection is lost (with Retry). Also renders the
 * cancelled and failed end states: what happened in plain words (`utils/processingErrors`),
 * the raw error under "Technical details", and a button that starts the song again, where
 * starting it again can work (the reason says, `ErrorExplanation.retry`). One button is lit:
 * the one most likely to get the song made. A song
 * whose separation failed is started again with Fast, and a failed song also offers an audio
 * file of it instead (`offersUpload`) and the demo song.
 */

import React from 'react';
import { AlertTriangle, Check, Info } from 'lucide-react';
import { ProjectState } from '../types';
import { Button } from './ui/Button';
import { ProgressBar } from './ui/Progress';
import { InlineConfirm } from './ui/InlineConfirm';
import { ProcessingExpectations } from './ProcessingExpectations';
import { ProcessingSong } from './ProcessingSong';
import { ProcessingTips } from './ProcessingTips';
import { FeedbackButton } from './feedback/FeedbackButton';
import { ReadyNoticeControl } from './ReadyNoticeControl';
import { focusRing } from './ui/variants';
import { cn } from '../utils/cn';
import { formatTimer } from '../utils/format';
import {
  explainProcessingError,
  fastItselfFailed,
  isSeparationFailure,
  isUploadedSong,
  offersUpload,
} from '../utils/processingErrors';
import { presetInfo, stemsLabel } from '../utils/quality';
import { useSecondsSince } from '../hooks/useSecondsSince';
import { useTimeLeft } from '../hooks/useTimeLeft';
import { timeLeftLabel } from '../utils/timeLeft';

export interface PipelineStage {
  id: string;
  label: string;
}

export const PIPELINE_STAGES: PipelineStage[] = [
  { id: 'intake', label: 'Get the audio' },
  { id: 'demucs', label: 'Remove the vocals' },
  { id: 'lyrics', label: 'Find and time the lyrics' },
  { id: 'mixing', label: 'Mix' },
];

// Vocal range and chords are no longer a step: they are analysed while the studio opens
export const getActivePipelineStage = (status?: string): number => {
  const s = (status || 'queued').toLowerCase();
  if (s === 'mixing') return 3;
  if (s === 'fetching_lyrics' || s === 'aligning') return 2;
  if (s === 'separating') return 1;
  return 0; // 'queued', 'processing', 'downloading', or initial intake
};

/** What the song is doing now, as the screen's heading. */
const STATUS_HEADING: Record<string, string> = {
  queued: 'Waiting to start',
  processing: 'Getting ready',
  downloading: 'Getting the audio',
  separating: 'Removing the vocals',
  fetching_lyrics: 'Finding the lyrics',
  aligning: 'Timing the words',
  mixing: 'Mixing',
};

/** Shown under the heading until the server sends a detail of its own. */
const DEFAULT_DETAIL: Record<string, string> = {
  // A song that has to wait for other songs says so itself, with a time (intake_queue)
  queued: 'Starting in a moment.',
  processing: 'Preparing the audio.',
  downloading: 'Downloading the audio and cover art.',
  separating: 'Separating the vocals from the backing track.',
  fetching_lyrics: 'Looking for lyrics with timings.',
  aligning: 'Matching each word to the moment it is sung.',
  mixing: 'Making the first mix.',
};

/** No new heartbeat from the server for this long, by this page's clock, counts as quiet. */
const QUIET_AFTER_MS = 15000;

export interface ProcessingViewProps {
  project: ProjectState;
  onCancelProcess: () => void;
  onResetProject: () => void;
  onRetryPolling?: () => void;
  /** Polling has failed repeatedly; when omitted it is inferred from the status detail. */
  isReconnecting?: boolean;
  /** Starts a failed or cancelled song again: a link from its link, an upload from the file
   * the server kept. */
  onRetry?: () => void;
  /** The retry request is on its way. */
  isRetrying?: boolean;
  /** Why the server refused to start this song again, in its own sentence. Said under the
   * buttons until the next try: a notice in a corner was gone in eight seconds. */
  retryRefusal?: string | null;
  /** Starts a failed song again with the Fast preset, after its separation failed. */
  onRetryFast?: () => void;
  /** Opens the home screen's search on this song with its YouTube uploads listed, for a
   * failure another upload can get past. Left out for a song with no name to search by. */
  onFindAnother?: () => void;
  /** Opens the home screen on Local Audio File, to add the song from a file instead. */
  onUploadFile?: () => void;
  /** Opens the demo song, something to try while this one is made (or after it failed). */
  onTryDemo?: () => void;
  isOpeningDemo?: boolean;
  /** Opens Help on "Fix a problem", for a failed song whose reason here is not enough. */
  onOpenHelpFix?: () => void;
}

const endHeadingCls =
  'ks-display text-[44px] font-black leading-[0.9] focus:outline-none sm:text-[72px]';

export const ProcessingView: React.FC<ProcessingViewProps> = ({
  project,
  onCancelProcess,
  onResetProject,
  onRetryPolling,
  isReconnecting: isReconnectingProp,
  onRetry,
  isRetrying = false,
  retryRefusal = null,
  onRetryFast,
  onFindAnother,
  onUploadFile,
  onTryDemo,
  isOpeningDemo = false,
  onOpenHelpFix,
}) => {
  const isRunning = project.status !== 'cancelled' && project.status !== 'error';
  // The server's times are as of its last update, and some steps send none for a minute:
  // both are counted on from when this page got them
  const sinceUpdate = useSecondsSince(
    `${project.id}|${project.heartbeat ?? ''}|${project.eta_seconds ?? ''}|${project.elapsed_seconds ?? ''}`,
    isRunning
  );
  const timeLeft = useTimeLeft(project.eta_seconds, sinceUpdate);
  // How long the server has said nothing is counted on this page's clock, from when the
  // page got the heartbeat it holds. The heartbeat is a time of the server's clock: set
  // beside the browser's, a browser a minute ahead warned through a whole healthy song,
  // and one a minute behind never warned at all
  const sinceHeartbeat = useSecondsSince(`${project.id}|${project.heartbeat ?? ''}`, isRunning);
  const isServerQuiet = Boolean(project.heartbeat) && sinceHeartbeat * 1000 > QUIET_AFTER_MS;
  const isReconnecting =
    isReconnectingProp ?? Boolean(project?.status_detail?.toLowerCase().includes('reconnecting'));
  const currentStageIndex = getActivePipelineStage(project?.status);
  const progress = Math.max(0, Math.min(100, project?.progress ?? 0));
  const stemsEngine = project.separation
    ? stemsLabel(project.separation)
    : project.separation_quality
      ? presetInfo(project.separation_quality).label
      : null;
  const isDownloadingModel =
    /download/i.test(project?.status_detail ?? '') &&
    /model|weights/i.test(project?.status_detail ?? '');

  // After a failed separation, starting again means starting again with Fast
  const failed = project?.status === 'error';
  const explanation = failed
    ? explainProcessingError(project.error, { uploaded: isUploadedSong(project) })
    : null;
  const retryFast =
    failed &&
    onRetryFast &&
    isSeparationFailure(project.error) &&
    !fastItselfFailed(project.error) &&
    project.separation_quality !== 'fast'
      ? onRetryFast
      : undefined;
  // Starting the same song again is offered only where it can work: a private video is as
  // private the second time, and a button that cannot succeed is a wasted wait
  const retry = explanation?.retry === 'no' ? undefined : (retryFast ?? onRetry);
  const uploadFile = failed && onUploadFile && offersUpload(project) ? onUploadFile : undefined;
  // A song from a file is started again from the file the server kept; where it cannot be
  // (the file itself could not be read), the file has to be sent again
  const uploadAgain = isUploadedSong(project) && !retry && offersUpload(project) && (
    <p className="text-base text-theme-text-muted">
      This song came from a file:{' '}
      {onUploadFile ? 'upload it again.' : 'choose New Song and upload it again.'}
    </p>
  );
  // Another upload of the song: only a linked song has other uploads to look among
  const findAnother =
    explanation && explanation.another !== 'no' && !project.album_track ? onFindAnother : undefined;
  // One button is lit, the one most likely to get the song made: Try again where that is
  // the thing to do, else another upload where one can work, else the audio file, else
  // whichever of the first two may work
  const lit: 'retry' | 'another' | 'upload' | 'new' =
    retry && explanation?.retry !== 'also'
      ? 'retry'
      : findAnother && explanation?.another === 'first'
        ? 'another'
        : uploadFile
          ? 'upload'
          : retry
            ? 'retry'
            : findAnother
              ? 'another'
              : 'new';
  const endActions = (retryLabel: string) => {
    const retryButton = retry && (
      <Button
        key="retry"
        variant={lit === 'retry' ? 'primary' : 'secondary'}
        size="lg"
        onClick={retry}
        disabled={isRetrying}
        data-testid="retry-song"
      >
        {isRetrying ? 'Starting…' : retryFast ? 'Try again with Fast' : retryLabel}
      </Button>
    );
    const anotherButton = findAnother && (
      <Button
        key="another"
        variant={lit === 'another' ? 'primary' : 'secondary'}
        size="lg"
        onClick={findAnother}
        data-testid="find-another-upload"
      >
        Find another upload
      </Button>
    );
    const uploadButton = uploadFile && (
      <Button
        key="upload"
        variant={lit === 'upload' ? 'primary' : 'secondary'}
        size="lg"
        onClick={uploadFile}
        data-testid="upload-song-file"
      >
        Upload the song file
      </Button>
    );
    return (
      <>
        <div className="flex flex-wrap items-center gap-3">
          {/* The lit button comes first */}
          {[
            ['retry', retryButton] as const,
            ['another', anotherButton] as const,
            ['upload', uploadButton] as const,
          ]
            .sort(([a], [b]) => Number(b === lit) - Number(a === lit))
            .map(([, button]) => button)}
          <Button
            variant={lit === 'new' ? 'primary' : 'secondary'}
            size="lg"
            onClick={onResetProject}
          >
            New Song
          </Button>
          {failed && onTryDemo && (
            <Button
              variant="ghost"
              size="lg"
              onClick={onTryDemo}
              loading={isOpeningDemo}
              data-testid="failed-try-demo"
            >
              Try the demo song
            </Button>
          )}
        </div>
        {retryRefusal && !isRetrying && (
          <p
            role="alert"
            data-testid="retry-refused"
            className="flex items-start gap-2 text-base font-semibold text-theme-warning"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>The song was not started again. {retryRefusal}</span>
          </p>
        )}
      </>
    );
  };

  if (project?.status === 'cancelled') {
    return (
      <div className="max-w-3xl space-y-5 pb-10 font-theme-body">
        <ProcessingSong project={project} compact />
        <h1 tabIndex={-1} data-view-heading className={cn(endHeadingCls, 'text-theme-text')}>
          Track Processing Cancelled
        </h1>
        <p className="border-t-2 border-theme-border pt-4 text-[19px] text-theme-text">
          Processing was stopped before the song was finished, so there is nothing to open yet.
          {onRetry ? ' Start it again, or pick another song.' : ''}
        </p>
        {uploadAgain}
        {endActions('Start again')}
      </div>
    );
  }

  if (explanation) {
    return (
      <div className="max-w-3xl space-y-5 pb-10 font-theme-body">
        <ProcessingSong project={project} compact />
        <h1 tabIndex={-1} data-view-heading className={cn(endHeadingCls, 'text-theme-danger')}>
          Track Processing Failed
        </h1>
        <div
          role="alert"
          className="space-y-1.5 text-pretty border-t-2 border-theme-border pt-4"
          data-testid="failure-reason"
        >
          <p className="text-[19px] font-semibold text-theme-text">{explanation.summary}</p>
          <p className="text-base text-theme-text-muted">
            {retryFast
              ? 'Fast is the lightest way to separate the voice, and it works when the others do not. Try again with it.'
              : explanation.advice}
          </p>
        </div>
        {uploadAgain}
        {endActions('Try again')}
        {/* Help's list of problems and what to do about each was a guess away from here */}
        {onOpenHelpFix && (
          <Button variant="ghost" size="sm" onClick={onOpenHelpFix} data-testid="failed-fix-help">
            Fix a problem: open Help
          </Button>
        )}
        <FeedbackButton kind="problem" note={explanation.summary} size="sm" />
        <details>
          <summary
            className={cn(
              'inline-flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-theme-text-muted hover:text-theme-text mouse:min-h-[32px]',
              focusRing
            )}
          >
            Technical details
          </summary>
          {/* The server's own words, set apart from ours by the monospace face */}
          <p className="mt-1 break-words border-l-2 border-theme-danger pl-3 font-mono text-xs text-theme-text-muted">
            {project?.error || 'An unexpected error occurred during processing.'}
          </p>
        </details>
      </div>
    );
  }

  const status = project?.status || 'queued';
  return (
    <div className="space-y-6 pb-10 font-theme-body">
      <ProcessingSong project={project} />

      <div className="space-y-4 border-t-2 border-theme-border pt-5">
        <div className="flex flex-col gap-x-10 gap-y-3 sm:flex-row sm:items-end">
          {/* The bar below carries the value for screen readers */}
          <p
            aria-hidden="true"
            data-testid="processing-percent"
            className="ks-display shrink-0 text-[clamp(96px,18vw,180px)] font-black leading-[0.8] tabular-nums text-theme-text"
          >
            {Math.round(progress)}%
          </p>
          <div className="min-w-0 flex-1 space-y-1.5 sm:pb-1">
            {/* Only the step is announced: the detail below changes with every separation
                chunk, which would keep a screen reader talking for minutes */}
            <div role="status" aria-live="polite">
              <h1
                tabIndex={-1}
                data-view-heading
                className="ks-display text-[36px] font-black text-theme-text focus:outline-none sm:text-[56px]"
              >
                {STATUS_HEADING[status] ?? status.replace(/_/g, ' ')}
              </h1>
            </div>
            <p className="max-w-2xl break-words text-base text-theme-text-muted">
              {project?.status_detail || DEFAULT_DETAIL[status] || 'Working on the song.'}
            </p>
            <div className="flex flex-col justify-between gap-x-8 gap-y-1 text-sm tabular-nums text-theme-text sm:flex-row sm:items-center sm:justify-start">
              <span>
                {formatTimer(
                  typeof project.elapsed_seconds === 'number'
                    ? project.elapsed_seconds + sinceUpdate
                    : undefined
                )}{' '}
                so far
              </span>
              <span>
                {timeLeft === null ? 'Working out the time left' : timeLeftLabel(timeLeft)}
              </span>
              {stemsEngine && (
                <span className="text-theme-text-muted" data-testid="processing-stems-engine">
                  Stems: <span className="text-theme-text">{stemsEngine}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <ProgressBar value={progress} label="Processing progress" className="h-3" />

        <ol
          aria-label="Processing Stages"
          className="flex flex-col gap-x-10 gap-y-1 sm:flex-row sm:flex-wrap"
        >
          {PIPELINE_STAGES.map((stage, idx) => {
            const isCompleted = idx < currentStageIndex;
            const isActive = idx === currentStageIndex;
            return (
              <li
                key={stage.id}
                aria-current={isActive ? 'step' : undefined}
                className={cn(
                  'ks-display flex items-center gap-2 text-[22px] sm:text-[26px]',
                  isActive
                    ? 'text-theme-accent'
                    : isCompleted
                      ? 'text-theme-text'
                      : 'text-theme-text-muted'
                )}
              >
                <span aria-hidden="true" className="tabular-nums">
                  {idx + 1}.
                </span>
                <span>{stage.label}</span>
                {isCompleted && (
                  <Check className="h-5 w-5 shrink-0" aria-label={`Completed: ${stage.label}`} />
                )}
              </li>
            );
          })}
        </ol>

        {isDownloadingModel && (
          <p
            data-testid="processing-model-download"
            className="flex max-w-2xl items-start gap-2 text-sm text-theme-text-muted"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            First run on this server: the model is being downloaded once and kept for later songs.
            This can take a few minutes.
          </p>
        )}
        {isServerQuiet && (
          <p
            // Said when it appears; not role="status", which is the step's own on this screen
            aria-live="polite"
            data-testid="processing-server-quiet"
            className="flex items-start gap-2 text-sm font-semibold text-theme-warning"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>No update from the server for a while. It may be busy with another song.</span>
          </p>
        )}
        {isReconnecting && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold text-theme-warning"
          >
            <span className="flex min-w-0 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Network connection interrupted. Reconnecting to server...</span>
            </span>
            {onRetryPolling && (
              <Button variant="secondary" size="sm" onClick={onRetryPolling}>
                Retry
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-x-12 gap-y-6 border-t border-theme-border-subtle pt-5 lg:grid-cols-2">
        <ProcessingExpectations />
        <div className="space-y-4">
          <ProcessingTips />
          <div className="space-y-3 border-t border-theme-border-subtle pt-4">
            <ReadyNoticeControl />
            {onTryDemo && (
              <Button
                variant="secondary"
                size="sm"
                data-testid="processing-try-demo-song"
                onClick={onTryDemo}
                loading={isOpeningDemo}
                className="min-h-[44px]"
              >
                Try the demo song while you wait
              </Button>
            )}
          </div>
          <InlineConfirm
            message="Cancel separation? In-progress work will be lost."
            confirmLabel="Confirm Cancel"
            keepLabel="Keep Processing"
            onConfirm={onCancelProcess}
            renderTrigger={(trigger) => (
              <button
                ref={trigger.ref}
                type="button"
                onClick={trigger.onClick}
                className={cn(
                  'ks-display inline-flex min-h-[44px] items-center text-[22px] text-theme-text-muted underline decoration-1 underline-offset-4 transition-colors hover:text-theme-danger',
                  focusRing
                )}
              >
                Cancel &amp; Return to Search
              </button>
            )}
          />
        </div>
      </div>
    </div>
  );
};
