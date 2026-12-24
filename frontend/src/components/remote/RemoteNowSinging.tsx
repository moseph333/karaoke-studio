/**
 * The remote's "Now singing": who is on the stage of the karaoke computer, and the controls
 * for their song. With nobody on it calls the next singer, as the host screen does.
 *
 * Nothing plays here. What is shown is what the host screen last said of its player
 * (`HostStatus`), a second or two old, with the song's position carried forward by this
 * phone's clock while it plays; a press is sent to the host screen (`onCommand`) and shown
 * at once. What only the karaoke computer can put right (a stage window that is not open,
 * a browser holding the sound back) is said as that.
 *
 * While a song is on, Play or Pause and "Song is over" stay at the top of the screen as the
 * queue under them is scrolled: they are the two presses that cannot wait. The section is
 * `contents` for that, so the row is pinned for the whole page and not only for as long as
 * this panel is in sight. A press that swaps the panel (Start the song, Song is over, Skip)
 * hands the focus to its heading (`hooks/useFocusKept`).
 */

import React, { useEffect, useState } from 'react';
import { Check, Megaphone, Pause, Play, RotateCcw, SkipForward, Volume2 } from 'lucide-react';
import { useFocusKept } from '../../hooks/useFocusKept';
import { formatTime } from '../../utils/format';
import { billedName, type ShowEntry } from '../../utils/showQueue';
import type { HostStatus, HostTrouble, HostWalkUp, RemoteCommand } from '../../utils/showRemote';
import { ROULETTE_NAME, isRouletteHidden } from '../../utils/showRoulette';
import { Button, ProgressBar, Slider } from '../ui';

export interface RemoteNowSingingProps {
  /** The entry on stage, as the queue has it. */
  current: ShowEntry | null;
  /** The first singer waiting, called when nobody is on. */
  next: ShowEntry | null;
  /** How many waiting singers are on hold: said when they are all that is left. */
  held?: number;
  /** What the host screen says of its player; null when it has said nothing lately. */
  status: HostStatus | null;
  /** When it said so, by this phone's clock (milliseconds). */
  statusAt: number;
  onCommand: (command: RemoteCommand) => void;
  /** Opens the search for another video for the singer on stage. */
  onPickVideo?: () => void;
  /** The walk-up song of the singer who is up, as the host screen has it. */
  walkUp?: HostWalkUp | null;
  /** "Song is over" and "Skip": the screen wraps them to offer an undo. */
  onFinish: (entry: ShowEntry) => void;
  onSkip: (entry: ShowEntry) => void;
  /** No host screen has answered lately: what is shown is what was last known, and a
   *  button that waits for the host screen would wait for ever. */
  hostAway?: boolean;
}

const HEADING_ID = 'remote-now-heading';
const label = 'text-sm font-semibold uppercase tracking-wide focus:outline-none';
const name = 'ks-display break-words text-[44px] font-black leading-[0.95] text-theme-text';

function songOf(entry: ShowEntry): string {
  // The wheel's secret until it is spun, on this screen too
  if (isRouletteHidden(entry)) return ROULETTE_NAME;
  const { source } = entry;
  return source.kind === 'library' && source.artist
    ? `${source.title} · ${source.artist}`
    : source.title;
}

/** Where the song is now: where the host screen said it was, plus the time since, while it
 *  plays. Drawn again twice a second. */
function useSongTime(status: HostStatus | null, statusAt: number): number {
  const [, redraw] = useState(0);
  const playing = status?.playing === true;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => redraw((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, [playing]);
  if (!status) return 0;
  const time = playing ? status.time + (Date.now() - statusAt) / 1000 : status.time;
  return Math.max(0, status.duration > 0 ? Math.min(time, status.duration) : time);
}

const Trouble: React.FC<{
  trouble: HostTrouble;
  onRetry: () => void;
  onPickVideo?: () => void;
}> = ({ trouble, onRetry, onPickVideo }) => {
  if (trouble.kind === 'fetching') {
    return (
      <div role="status" className="flex flex-col gap-2 text-sm text-theme-text">
        <p>
          This video only plays on YouTube itself, so the server is fetching a copy. It starts when
          the copy is ready, which takes about a minute.
        </p>
        <ProgressBar value={trouble.progress} label="Fetching a copy of the video" />
      </div>
    );
  }
  if (trouble.kind === 'no-stage') {
    return (
      <p role="alert" className="text-sm text-theme-warning">
        A video plays on the stage window, and none is open. Open it on the karaoke computer.
      </p>
    );
  }
  if (trouble.kind === 'blocked') {
    return (
      <p role="alert" className="text-sm text-theme-warning">
        The browser on the karaoke computer is holding the sound back until somebody clicks there.
        Click once in the window that plays the song, then press Play.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm text-theme-warning">
        {trouble.message || 'That song could not be played.'}
      </p>
      <Button variant="secondary" className="min-h-[44px]" onClick={onRetry}>
        Try again
      </Button>
      {onPickVideo && (
        <Button variant="secondary" className="min-h-[44px]" onClick={onPickVideo}>
          Pick another video
        </Button>
      )}
    </div>
  );
};

const Volume: React.FC<{ volume: number; onSet: (volume: number) => void }> = ({
  volume,
  onSet,
}) => {
  // While the thumb is held the slider shows where it is, not what the room hears yet
  const [held, setHeld] = useState<number | null>(null);
  return (
    <div className="flex items-center gap-3">
      <Volume2 className="h-4 w-4 shrink-0 text-theme-text-muted" aria-hidden="true" />
      <Slider
        label="Volume in the room"
        testId="remote-volume"
        className="min-w-0 flex-1"
        min={0}
        max={1}
        step={0.05}
        value={held ?? volume}
        valueText={(value) => `${Math.round(value * 100)}%`}
        onChange={setHeld}
        onChangeEnd={(value) => {
          setHeld(null);
          if (Math.abs(value - volume) > 0.001) onSet(value);
        }}
      />
    </div>
  );
};

export const RemoteNowSinging: React.FC<RemoteNowSingingProps> = ({
  current,
  next,
  held = 0,
  status,
  statusAt,
  onCommand,
  onPickVideo,
  walkUp = null,
  onFinish,
  onSkip,
  hostAway = false,
}) => {
  // What the host screen says of the song on stage; of another one it says nothing yet
  const mine = status && current && status.entry === current.id ? status : null;
  const time = useSongTime(mine, statusAt);
  const keepFocus = useFocusKept();
  // The button pressed is about to go: the heading of what replaces it takes the focus
  const toHeading = () => keepFocus(() => document.getElementById(HEADING_ID));
  const start = (command: RemoteCommand) => {
    toHeading();
    onCommand(command);
  };

  if (!current) {
    const place = next && status?.resume?.entry === next.id ? status.resume.at : null;
    const hidden = next ? isRouletteHidden(next) : false;
    // The walk-up song is for the singer who is up, and for nobody else
    const called = next && walkUp?.entry === next.id ? walkUp : null;
    return (
      <section aria-labelledby="remote-now-heading" className="flex flex-col gap-3">
        <h2 id={HEADING_ID} tabIndex={-1} className={`${label} text-theme-text-muted`}>
          {next ? 'Up next' : 'Nobody is on'}
        </h2>
        {!next ? (
          <p className="text-lg text-theme-text-muted">
            {held > 0
              ? 'Everybody waiting is on hold. End a hold in the queue when its singer is back, or add a singer.'
              : 'Add a singer and their song, then start them from here.'}
          </p>
        ) : (
          <>
            <p className={name}>{billedName(next)}</p>
            <p className="text-lg text-theme-text">{songOf(next)}</p>
            {place !== null ? (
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
                    onClick={() => start({ name: 'start', entry: next.id, resume: true })}
                  >
                    Resume at {formatTime(place)}
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    className="min-h-[44px]"
                    leftIcon={<RotateCcw className="h-5 w-5" aria-hidden="true" />}
                    onClick={() => start({ name: 'start', entry: next.id })}
                  >
                    Start from the top
                  </Button>
                </div>
              </>
            ) : hidden ? (
              <>
                <p className="text-sm text-theme-text-muted">
                  The wheel picked this song. Spin it on the TV to tell the room which.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="lg"
                    className="min-h-[44px]"
                    onClick={() => onCommand({ name: 'spin', entry: next.id })}
                  >
                    Spin the wheel
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    className="min-h-[44px]"
                    leftIcon={<Play className="h-5 w-5" aria-hidden="true" />}
                    onClick={() => start({ name: 'start', entry: next.id })}
                  >
                    Start the song
                  </Button>
                </div>
              </>
            ) : (
              <>
                {called && (
                  <p data-testid="remote-walk-up" className="break-words text-sm text-theme-text">
                    {called.playing
                      ? `${billedName(next)} is walking up to ${called.song}. It plays until you start the song.`
                      : called.ready
                        ? `Walks up to ${called.song}.`
                        : `Walks up to ${called.song}, once the karaoke computer has it.`}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {called?.playing && (
                    <Button
                      variant="secondary"
                      size="lg"
                      className="min-h-[44px]"
                      onClick={() => onCommand({ name: 'call-up-stop' })}
                    >
                      Stop the walk-up
                    </Button>
                  )}
                  {called?.ready && !called.playing && (
                    <Button
                      variant="secondary"
                      size="lg"
                      className="min-h-[44px]"
                      leftIcon={<Megaphone className="h-5 w-5" aria-hidden="true" />}
                      aria-label={`Call up ${billedName(next)}`}
                      onClick={() => onCommand({ name: 'call-up', entry: next.id })}
                    >
                      Call up
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    size="lg"
                    className="min-h-[44px]"
                    leftIcon={<Play className="h-5 w-5" aria-hidden="true" />}
                    onClick={() => start({ name: 'start', entry: next.id })}
                  >
                    Start the song
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </section>
    );
  }

  const trouble = mine?.trouble ?? null;
  const ready = mine !== null && (!trouble || trouble.kind === 'blocked');
  const playing = mine?.playing === true;
  const duration = mine?.duration ?? 0;
  return (
    <section aria-labelledby={HEADING_ID} className="contents">
      <div className="flex flex-col gap-4">
        <h2 id={HEADING_ID} tabIndex={-1} className={`${label} text-theme-accent`}>
          Now singing
        </h2>
        <div>
          <p className={name}>{billedName(current)}</p>
          <p className="text-lg text-theme-text">{songOf(current)}</p>
        </div>

        {hostAway && (
          <p role="status" data-testid="remote-last-known" className="text-sm text-theme-text">
            This is what the karaoke computer last said: {billedName(current)} was on. Whether the
            song still plays can only be seen in the room.
          </p>
        )}
        {trouble && (
          <Trouble
            trouble={trouble}
            onRetry={() => onCommand({ name: 'retry' })}
            onPickVideo={onPickVideo}
          />
        )}
        {mine?.counting && (
          <p role="status" data-testid="remote-counting-in" className="text-sm text-theme-text">
            The stage window is counting {billedName(current)} in. The song starts with it.
          </p>
        )}
      </div>

      {/* Pinned: the page's gap above and below is taken back, so it rests where it was */}
      <div
        data-testid="remote-song-controls"
        className="sticky top-[env(safe-area-inset-top,0px)] z-20 -my-4 flex items-center gap-2 border-b border-theme-border bg-theme-bg py-2"
      >
        <Button
          variant="primary"
          size="lg"
          className="min-h-[44px] min-w-[8rem]"
          leftIcon={
            playing ? (
              <Pause className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Play className="h-5 w-5" aria-hidden="true" />
            )
          }
          disabled={!ready}
          loading={!hostAway && (mine === null || mine.loading)}
          loadingLabel="Starting"
          onClick={() => onCommand({ name: playing ? 'pause' : 'play' })}
        >
          {playing ? 'Pause' : 'Play'}
        </Button>
        <Button
          variant="secondary"
          size="lg"
          className="min-h-[44px]"
          leftIcon={<Check className="h-5 w-5" aria-hidden="true" />}
          onClick={() => {
            toHeading();
            onFinish(current);
          }}
        >
          Song is over
        </Button>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            className="min-h-[44px]"
            leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
            disabled={!ready || mine?.counting === true}
            onClick={() => onCommand({ name: 'restart' })}
          >
            From the top
          </Button>
          <Button
            variant="ghost"
            className="min-h-[44px]"
            leftIcon={<SkipForward className="h-4 w-4" aria-hidden="true" />}
            onClick={() => {
              toHeading();
              onSkip(current);
            }}
          >
            Skip
          </Button>
        </div>

        {ready && duration > 0 && (
          <div className="flex items-center gap-3">
            <span
              data-testid="remote-time"
              className="w-12 text-right text-sm tabular-nums text-theme-text-muted"
            >
              {formatTime(time)}
            </span>
            <ProgressBar
              value={time}
              max={duration}
              label="Song position"
              size="sm"
              className="min-w-0 flex-1"
            />
            <span className="w-12 text-sm tabular-nums text-theme-text-muted">
              {formatTime(duration)}
            </span>
          </div>
        )}

        {mine && (
          <Volume volume={mine.volume} onSet={(volume) => onCommand({ name: 'volume', volume })} />
        )}
      </div>
    </section>
  );
};
