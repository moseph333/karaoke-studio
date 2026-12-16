/**
 * A show's "Now singing": who is on stage, the controls for their song, and what stands in
 * the way when it is not playing. With nobody on, it calls the next singer in the queue;
 * one whose song the roulette drew is called by spinning the wheel (`ShowRouletteCall`).
 * A library song's stage is shown here as well (it is the one the stage window follows),
 * to watch and not to press: its words take no click. A video plays on the stage window,
 * and here once more without sound, following that one (`ShowStageMonitor`); the host
 * likes or dislikes it here, while it is being sung to (`ShowVideoVerdict`).
 *
 * The singer called is shown with what the stage window says of them (`nextNote`: "First
 * time here"), so the host knows what the room is reading. Under the start button is the
 * switch for counting singers in; while the stage window counts one in, this says so.
 *
 * A singer the host picked a walk-up song for (`show/ShowWalkUps`) is called up before
 * their song is started: "Call up" plays that song while they come to the microphone, and
 * "Start the song" takes it down under the count-in (`hooks/useHouseMusic`).
 *
 * A press that swaps this panel for the other (Start the song, Song is over, Skip) takes its
 * own button away: the focus then goes to the panel's heading (`hooks/useFocusKept`), so
 * the keyboard stays here and a screen reader says who is on now. With a stage window open
 * the picture of the stage is a monitor and sits small beside the controls on a wide
 * screen, which keeps the queue in sight under them; without one it is the only stage
 * there is and stays large.
 */

import React, { useEffect, useState } from 'react';
import {
  Check,
  Megaphone,
  MonitorUp,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Volume2,
} from 'lucide-react';
import { LyricDisplay } from '../LyricDisplay';
import { useFocusKept } from '../../hooks/useFocusKept';
import { useSongEnded } from '../../hooks/useSongEnded';
import { PlaybackClockContext, usePlaybackValue } from '../../hooks/usePlaybackClock';
import { useProjectStageInputs } from '../../hooks/useProjectStageInputs';
import { StageLeaderIdContext } from '../../hooks/useStageLeader';
import type { ShowTrouble, UseShowPlayer } from '../../hooks/useShowPlayer';
import type { UseShowRoulette } from '../../hooks/useShowRoulette';
import type { UseVisualThemeReturn } from '../../hooks/useVisualTheme';
import type { ProjectState } from '../../types';
import { cn } from '../../utils/cn';
import { formatTime } from '../../utils/format';
import { billedName, type ShowEntry } from '../../utils/showQueue';
import { Button, ProgressBar, Slider, Switch } from '../ui';
import { ShowRouletteCall } from './ShowRouletteCall';
import { ShowStageMonitor } from './ShowStageMonitor';
import { ShowVideoVerdict } from './ShowVideoVerdict';
import { songKey } from '../../utils/songKey';

export interface ShowNowSingingProps {
  player: UseShowPlayer;
  /** The first singer waiting, called when nobody is on. */
  next: ShowEntry | null;
  /** How many waiting singers are on hold: said when they are all that is left. */
  held?: number;
  theme: UseVisualThemeReturn;
  onOpenStage: () => void;
  /** Opens the search for another video for a singer whose video cannot be played. */
  onPickVideo?: (entry: ShowEntry) => void;
  /** "Song is over" and "Skip", when the screen wraps them (to offer an undo); the
   *  player's own otherwise. */
  onFinish?: () => void;
  onSkip?: () => void;
  /** What the stage window's card says of the singer called, from the room's history. */
  nextNote?: string | null;
  /** Whether the stage window counts singers in; without `onWalkOnChange` the switch for
   *  it is not shown. */
  walkOn?: boolean;
  onWalkOnChange?: (on: boolean) => void;
  /** The roulette's wheel: with it, a singer whose song the wheel drew is called by
   *  spinning it (`ShowRouletteCall`). */
  roulette?: UseShowRoulette;
  /** The walk-up song of the singer called, when the host picked one for them. */
  walkUp?: ShowWalkUpCall | null;
}

export interface ShowWalkUpCall {
  /** "Eye of the Tiger by Survivor". */
  song: string;
  /** Its copy is there to play; `standing` says where it is when not. */
  ready: boolean;
  standing: string | null;
  /** It has the room now. */
  playing: boolean;
  onCall: () => void;
  onStop: () => void;
}

/** The id of the panel's heading, whichever of its three views is up. */
export const NOW_HEADING_ID = 'show-now-heading';

const label = 'text-sm font-semibold uppercase tracking-wide focus:outline-none';
/** The panel beside its picture, from the width where both fit. */
const beside = 'xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] xl:items-start xl:gap-x-6';

function songOf(entry: ShowEntry): string {
  const { source } = entry;
  return source.kind === 'library' && source.artist
    ? `${source.title} · ${source.artist}`
    : source.title;
}

/** A library song's position, read off the playback clock a whole second at a time. */
const SongSecond: React.FC<{ children: (second: number) => React.ReactNode }> = ({ children }) => {
  const second = usePlaybackValue((time) => Math.floor(time));
  return <>{children(second)}</>;
};

const Position: React.FC<{
  time: number;
  duration: number;
  onSeek: (time: number) => void;
}> = ({ time, duration, onSeek }) => {
  // While the thumb is held the slider shows where it is, not where the song is
  const [held, setHeld] = useState<number | null>(null);
  useEffect(() => {
    setHeld(null);
  }, [duration]);
  const max = Math.max(1, Math.floor(duration));
  return (
    <div className="flex items-center gap-3">
      <span className="w-12 text-right text-sm tabular-nums text-theme-text-muted">
        {formatTime(held ?? time)}
      </span>
      <Slider
        label="Song position"
        testId="show-position"
        className="min-w-0 flex-1"
        min={0}
        max={max}
        step={1}
        value={Math.min(max, Math.floor(held ?? time))}
        valueText={(value) => `${formatTime(value)} of ${formatTime(duration)}`}
        disabled={duration <= 0}
        onChange={setHeld}
        onChangeEnd={(value) => {
          setHeld(null);
          onSeek(value);
        }}
      />
      <span className="w-12 text-sm tabular-nums text-theme-text-muted">
        {formatTime(duration)}
      </span>
    </div>
  );
};

export const ShowTroubleNote: React.FC<{
  trouble: ShowTrouble;
  onOpenStage: () => void;
  onRetry: () => void;
  /** Opens the search for another video; left out for a library song, which has none. */
  onPickVideo?: () => void;
}> = ({ trouble, onOpenStage, onRetry, onPickVideo }) => {
  if (trouble.kind === 'fetching') {
    return (
      <div role="status" className="flex flex-col gap-2 text-sm text-theme-text">
        <p>
          This video only plays on YouTube itself, so the server is fetching a copy. It starts when
          the copy is ready, which takes about a minute.
        </p>
        <ProgressBar value={trouble.progress} label="Fetching a copy of the video" />
        {/* Not the lit action: waiting is the plan. But a singer is at the microphone, and
            Skip must not be the only way out */}
        {onPickVideo && (
          <Button variant="secondary" className="min-h-[44px] self-start" onClick={onPickVideo}>
            Pick another video
          </Button>
        )}
      </div>
    );
  }
  if (trouble.kind === 'no-stage') {
    return (
      <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-theme-text">
        <p>A video plays on the stage window, and none is open.</p>
        <Button variant="primary" className="min-h-[44px]" onClick={onOpenStage}>
          Open it for this video
        </Button>
      </div>
    );
  }
  if (trouble.kind === 'blocked') {
    return (
      <p role="alert" className="text-sm text-theme-warning">
        The browser is holding the sound back. Click once in the stage window, then press Play.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm text-theme-warning">
        {trouble.message}
      </p>
      <Button variant="secondary" className="min-h-[44px]" onClick={onRetry}>
        Try again
      </Button>
      {/* What the message tells the host to do, with the singer at the microphone */}
      {onPickVideo && (
        <Button variant="primary" className="min-h-[44px]" onClick={onPickVideo}>
          Pick another video
        </Button>
      )}
    </div>
  );
};

const SongStage: React.FC<{
  project: ProjectState;
  player: UseShowPlayer;
  theme: UseVisualThemeReturn;
}> = ({ project, player, theme }) => {
  const { audio } = player;
  const stage = useProjectStageInputs(project, theme);
  return (
    <LyricDisplay
      lines={project.lines}
      duration={audio.duration}
      isPlaying={audio.isPlaying}
      playbackRate={audio.playbackRate}
      audioRef={audio.audioRef}
      onSeek={audio.handleSeek}
      onTogglePlay={player.toggle}
      // A picture of what the room sees, as the video's monitor is: a click on a word here
      // would move the singer's song. The song is moved with "Song position" above it
      watchOnly
      albumArtUrl={project.thumbnail_url}
      artworkUrl={stage.artworkUrl}
      backgroundMedia={stage.backgroundMedia}
      backgroundStyle={stage.backgroundStyle}
      backgroundPalette={theme.backgroundPalette}
      selectedTheme={theme.selectedTheme}
      themeSungColor={theme.activeSungColor}
      themeUnsungColor={theme.activeUnsungColor}
      singer2SungColor={theme.activeSinger2Color}
      bothSungColor={theme.activeBothColor}
      partNames={project.part_names}
      aspectRatio={theme.aspectRatio}
      fontSizeScale={theme.fontSizeScale}
      trackTitle={project.title}
      trackArtist={project.artist}
      showVisualizer={theme.showVisualizer}
      onToggleVisualizer={theme.toggleVisualizer}
      chords={project.chords}
      showChordBar={theme.showChordBar}
      onToggleChordBar={theme.toggleChordBar}
      keyHint={songKey(project)?.name}
      syncMode={theme.syncMode}
      onSyncModeChange={theme.setSyncMode}
    />
  );
};

/** With no stage window open the room sees nothing of a song: said where the song is
 *  started and while it plays, with the button that opens one. A video says so itself
 *  (`ShowTroubleNote`), since it cannot play at all without. */
const NoStageHint: React.FC<{ words: string; button: string; onOpenStage: () => void }> = ({
  words,
  button,
  onOpenStage,
}) => (
  <div
    data-testid="show-no-stage-hint"
    className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-theme-text"
  >
    <p>{words}</p>
    <Button variant="secondary" className="min-h-[44px]" onClick={onOpenStage}>
      {button}
    </Button>
  </div>
);

const NowSingingPanel: React.FC<ShowNowSingingProps> = ({
  player,
  next,
  held = 0,
  theme,
  onOpenStage,
  onPickVideo,
  onFinish = player.finish,
  onSkip = player.skip,
  nextNote = null,
  walkOn = false,
  onWalkOnChange,
  roulette,
  walkUp = null,
}) => {
  const { current, project, trouble } = player;
  // This computer could show the room the song, and no window does
  const noStage = player.stage.canOpen && !player.stage.isOpen;
  const keepFocus = useFocusKept();
  // The button pressed is about to go: the heading of what replaces it takes the focus
  const here = <Args extends unknown[]>(act: (...args: Args) => void) => {
    return (...args: Args) => {
      keepFocus(() => document.getElementById(NOW_HEADING_ID));
      act(...args);
    };
  };

  if (!current) {
    // The singer called was on when the song was cut off: it can go on from there
    const place = next ? player.resumeFor(next) : null;
    if (next?.roulette && roulette && place === null) {
      return (
        <ShowRouletteCall
          next={next}
          roulette={roulette}
          onStart={here(() => player.start(next))}
        />
      );
    }
    return (
      <section
        aria-labelledby="show-now-heading"
        data-guide="show-now"
        className="flex flex-col gap-3"
      >
        <h2 id={NOW_HEADING_ID} tabIndex={-1} className={`${label} text-theme-text-muted`}>
          {next ? 'Up next' : 'Nobody is on'}
        </h2>
        {next ? (
          <>
            <p className="ks-display break-words text-[48px] font-black text-theme-text sm:text-[72px]">
              {billedName(next)}
            </p>
            <p className="text-lg text-theme-text">{songOf(next)}</p>
            {nextNote && (
              <p data-testid="show-next-note" className="text-sm text-theme-text-muted">
                The stage window says: {nextNote}
              </p>
            )}
            {walkUp && (
              <p data-testid="show-walk-up" className="break-words text-sm text-theme-text">
                {walkUp.playing
                  ? `${billedName(next)} is walking up to ${walkUp.song}. It plays until you start the song.`
                  : walkUp.ready
                    ? `Walks up to ${walkUp.song}.`
                    : `Walks up to ${walkUp.song}, once it is here. ${walkUp.standing ?? ''}`}
              </p>
            )}
            {place === null ? (
              <div className="flex flex-wrap items-center gap-2">
                {walkUp?.playing && (
                  <Button
                    variant="secondary"
                    size="lg"
                    className="min-h-[44px]"
                    onClick={walkUp.onStop}
                  >
                    Stop the walk-up
                  </Button>
                )}
                {walkUp?.ready && !walkUp.playing && (
                  <Button
                    variant="secondary"
                    size="lg"
                    className="min-h-[44px]"
                    leftIcon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
                    aria-label={`Call up ${billedName(next)}`}
                    onClick={walkUp.onCall}
                  >
                    Call up
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="lg"
                  className="min-h-[44px]"
                  leftIcon={<Play className="h-5 w-5" aria-hidden="true" />}
                  onClick={here(() => player.start(next))}
                >
                  Start the song
                </Button>
              </div>
            ) : (
              <>
                <p className="text-sm text-theme-text-muted">
                  This song was cut off at {formatTime(place)}.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="lg"
                    className="min-h-[44px]"
                    leftIcon={<Play className="h-5 w-5" aria-hidden="true" />}
                    onClick={here(() => player.start(next, place))}
                  >
                    Resume at {formatTime(place)}
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    className="min-h-[44px]"
                    leftIcon={<RotateCcw className="h-5 w-5" aria-hidden="true" />}
                    onClick={here(() => player.start(next))}
                  >
                    Start from the top
                  </Button>
                </div>
              </>
            )}
          </>
        ) : held > 0 ? (
          <p className="text-lg text-theme-text-muted">
            Everybody waiting is on hold. End a hold in the queue when its singer is back, or add a
            singer.
          </p>
        ) : noStage ? (
          // The first thing a night needs, said before anybody is at the microphone
          <>
            <p className="max-w-2xl text-lg text-theme-text-muted">
              First open the stage window and move it to the TV, which has to be this
              computer&rsquo;s second screen. Then add a singer and their song, and start them from
              here.
            </p>
            <Button
              variant="primary"
              size="lg"
              className="min-h-[44px] self-start"
              leftIcon={<MonitorUp className="h-5 w-5" aria-hidden="true" />}
              onClick={onOpenStage}
            >
              Open the stage window
            </Button>
          </>
        ) : (
          <p className="text-lg text-theme-text-muted">
            Add a singer and their song, then start them from here.
          </p>
        )}
        {next && noStage && (
          <NoStageHint
            words="No stage window is open: the room would see nothing on the TV."
            button="Open it first"
            onOpenStage={onOpenStage}
          />
        )}
        {onWalkOnChange && (
          <Switch
            checked={walkOn}
            onChange={onWalkOnChange}
            label="Count singers in"
            description="The stage window counts 3, 2, 1 before a song starts"
            testId="show-walk-on"
            className="max-w-md"
          />
        )}
      </section>
    );
  }

  const ready = !trouble || trouble.kind === 'blocked';
  const { scene } = player;
  const videoScene = scene.kind === 'youtube' || scene.kind === 'file' ? scene : null;
  const video = !project && player.isVideo && ready;
  // With a stage window open this picture is a monitor; without one, a library song's
  // stage here is the one the room reads
  const monitor = video || player.stage.isOpen;
  return (
    <PlaybackClockContext.Provider value={player.audio.clock}>
      <section
        aria-labelledby={NOW_HEADING_ID}
        data-guide="show-now"
        className={cn('flex flex-col gap-4', (project || video) && monitor && beside)}
      >
        <div className="flex min-w-0 flex-col gap-4">
          <h2 id={NOW_HEADING_ID} tabIndex={-1} className={`${label} text-theme-accent`}>
            Now singing
          </h2>
          <div>
            <p className="ks-display break-words text-[48px] font-black text-theme-text sm:text-[72px]">
              {billedName(current)}
            </p>
            <p className="text-lg text-theme-text">{songOf(current)}</p>
          </div>

          {current.source.kind === 'youtube' && (
            <ShowVideoVerdict
              key={current.source.videoId}
              videoId={current.source.videoId}
              title={current.source.title}
              channel={current.source.artist ?? ''}
            />
          )}

          {trouble && (
            <ShowTroubleNote
              trouble={trouble}
              onOpenStage={onOpenStage}
              onRetry={player.retry}
              onPickVideo={
                onPickVideo && current.source.kind === 'youtube'
                  ? () => onPickVideo(current)
                  : undefined
              }
            />
          )}
          {project && noStage && (
            <NoStageHint
              words="No stage window is open: the room sees the lyrics on this screen only."
              button="Open it now"
              onOpenStage={onOpenStage}
            />
          )}
          {player.countingIn && (
            <p role="status" data-testid="show-counting-in" className="text-sm text-theme-text">
              The stage window is counting {billedName(current)} in. The song starts with it.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              className="min-h-[44px] min-w-[7rem]"
              leftIcon={
                player.isPlaying ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )
              }
              disabled={!ready}
              loading={player.isLoading}
              loadingLabel="Starting"
              onClick={player.toggle}
            >
              {player.isPlaying ? 'Pause' : 'Play'}
            </Button>
            <Button
              variant="secondary"
              className="min-h-[44px]"
              leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
              disabled={!ready || player.countingIn}
              onClick={player.restart}
            >
              From the top
            </Button>
            <Button
              variant="secondary"
              className="min-h-[44px]"
              leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}
              onClick={here(onFinish)}
            >
              Song is over
            </Button>
            <Button
              variant="ghost"
              className="min-h-[44px]"
              leftIcon={<SkipForward className="h-4 w-4" aria-hidden="true" />}
              onClick={here(onSkip)}
            >
              Skip
            </Button>
            {/* In the buttons' row, so the sliders take one line of the screen, not two */}
            <div className="flex min-w-[10rem] max-w-sm flex-1 items-center gap-3">
              <Volume2 className="h-4 w-4 shrink-0 text-theme-text-muted" aria-hidden="true" />
              <Slider
                label="Volume"
                testId="show-volume"
                className="min-w-0 flex-1"
                min={0}
                max={1}
                step={0.05}
                value={player.volume}
                valueText={(value) => `${Math.round(value * 100)}%`}
                onChange={player.setVolume}
              />
            </div>
          </div>
        </div>

        {/* Where the song is goes under the picture of it, as under any player: beside the
            controls on a wide screen, that keeps their column short and the queue in sight */}
        {project ? (
          <div
            className={cn('flex flex-col gap-2', monitor ? 'max-w-md xl:max-w-none' : 'max-w-3xl')}
            data-testid="show-song-stage"
          >
            {/* Signed as the host's, so the stage window draws it and no studio tab's */}
            <StageLeaderIdContext.Provider value={player.stage.hostId}>
              <SongStage project={project} player={player} theme={theme} />
            </StageLeaderIdContext.Provider>
            <SongSecond>
              {(second) => (
                <Position time={second} duration={player.duration} onSeek={player.seek} />
              )}
            </SongSecond>
          </div>
        ) : (
          video && (
            <div
              className="flex max-w-md flex-col gap-2 xl:max-w-none"
              data-testid="show-video-stage"
            >
              {videoScene ? (
                // A new playing is a new monitor, as it is a new player on the stage window
                <ShowStageMonitor
                  key={`${videoScene.kind === 'youtube' ? videoScene.videoId : videoScene.url}:${videoScene.play}`}
                  scene={videoScene}
                  playing={player.isPlaying}
                  time={player.videoTime}
                />
              ) : (
                <p className="text-sm text-theme-text-muted">
                  The video plays on the stage window.
                </p>
              )}
              <Position time={player.videoTime} duration={player.duration} onSeek={player.seek} />
            </div>
          )
        )}
      </section>
    </PlaybackClockContext.Provider>
  );
};

/**
 * The panel, and what it says when a song leaves the stage (`useSongEnded`): most songs
 * end by themselves, and the panel changed under the keyboard without a word.
 */
export const ShowNowSinging: React.FC<ShowNowSingingProps> = (props) => {
  const said = useSongEnded(props.player.current, props.next, NOW_HEADING_ID);
  return (
    <>
      <NowSingingPanel {...props} />
      <p role="status" className="sr-only" data-testid="show-song-ended">
        {said}
      </p>
    </>
  );
};
