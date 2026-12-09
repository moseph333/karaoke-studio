/**
 * The room's part in a show, from the host's side: two things the room does that the stage
 * window shows.
 *
 * - **Cheers from phones.** While somebody sings, guests tap a heart, a star, fire or a
 *   note on their phones and it floats up the stage window (`utils/showCheers`). A switch
 *   turns it off; the section counts the cheers of the song that is on.
 * - **The applause meter.** After each song the stage window asks the room to make some
 *   noise and measures it with this computer's microphone (`utils/showApplause`). It is off
 *   until the host turns it on, because the browser has to be allowed the microphone: turning
 *   it on asks, and then shows for a few seconds what the microphone hears, so the host can
 *   set how sensitive the meter is for this room. "Test the microphone" shows it again.
 *
 * The microphone is open only while it is tested and while a round of applause is measured,
 * and what it hears is measured here and goes nowhere.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ApplausePhase } from '../../hooks/useShowApplause';
import { openRoomMic, roomMicMessage, RoomMicError, type RoomMic } from '../../utils/roomMic';
import {
  METER_BLOCKS,
  SENSITIVITY_MAX,
  SENSITIVITY_MIN,
  SENSITIVITY_STEP,
  cleanSensitivity,
  levelOf,
  litBlocks,
  shownLevel,
  verdictOf,
  type ApplauseSettings,
} from '../../utils/showApplause';
import { cn } from '../../utils/cn';
import { Button, Slider, Switch } from '../ui';
import { billedName } from '../../utils/showQueue';

/** How long a test shows what the microphone hears. */
export const MIC_TEST_MS = 8000;

export interface ShowCrowdCheers {
  on: boolean;
  onChange: (on: boolean) => void;
  /** Guests can reach the show from their phones now: sign-up by phone is open. */
  reachable: boolean;
  /** Who is on stage, and how many cheers their song has had. */
  singer: string | null;
  count: number;
}

export interface ShowCrowdApplause {
  settings: ApplauseSettings;
  onChange: (settings: ApplauseSettings) => void;
  /** The round of applause being measured, or the score that is up. */
  phase: ApplausePhase | null;
  onStop: () => void;
  /** Why the last round could not be measured, in words. */
  trouble: string | null;
  /** A stage window is open: the meter has somewhere to show. */
  stageOpen: boolean;
}

export interface ShowCrowdProps {
  /** Without it the show has no phones to hear from (the night is kept in this browser
   *  alone), and the section is about the applause only. */
  cheers?: ShowCrowdCheers;
  applause: ShowCrowdApplause;
}

const sensitivityText = (value: number): string =>
  value === 0 ? 'Normal' : `${value > 0 ? '+' : '−'}${Math.abs(value)} dB`;

export const ShowCrowd: React.FC<ShowCrowdProps> = ({ cheers, applause }) => {
  const { settings, onChange, phase } = applause;
  // What the microphone hears, while it is tested: null when it is not
  const [heard, setHeard] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const mic = useRef<RoomMic | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const run = useRef(0);
  const sensitivity = useRef(settings.sensitivity);
  sensitivity.current = settings.sensitivity;

  const endTest = useCallback(() => {
    run.current += 1;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    mic.current?.stop();
    mic.current = null;
    setHeard(null);
    setAsking(false);
  }, []);
  useEffect(() => endTest, [endTest]);
  // A round of applause needs the microphone: a test gives way to it
  const measuring = phase?.kind === 'listening';
  useEffect(() => {
    if (measuring) endTest();
  }, [measuring, endTest]);

  /** Opens the microphone and shows what it hears for a while. Answers whether it opened. */
  const test = useCallback(async (): Promise<boolean> => {
    endTest();
    const mine = run.current;
    setProblem(null);
    setAsking(true);
    let shown = 0;
    try {
      const opened = await openRoomMic((rms) => {
        if (mine !== run.current) return;
        shown = shownLevel(shown, levelOf(rms, sensitivity.current));
        setHeard(shown);
      });
      if (mine !== run.current) {
        opened.stop();
        return true;
      }
      mic.current = opened;
      setAsking(false);
      setHeard(0);
      timer.current = setTimeout(endTest, MIC_TEST_MS);
      return true;
    } catch (err) {
      if (mine === run.current) {
        setAsking(false);
        setProblem(roomMicMessage(err instanceof RoomMicError ? err.trouble : 'unavailable'));
      }
      return false;
    }
  }, [endTest]);

  const setOn = async (on: boolean) => {
    if (!on) {
      endTest();
      setProblem(null);
      onChange({ ...settings, on: false });
      return;
    }
    // On only once the browser has given the microphone
    if (await test()) onChange({ ...settings, on: true });
  };

  const lit = litBlocks(heard ?? 0);
  const trouble = problem ?? applause.trouble;

  return (
    <section aria-labelledby="show-crowd-heading">
      <h2 id="show-crowd-heading" className="ks-display text-[28px] font-black text-theme-text">
        The room
      </h2>
      <p className="text-sm text-theme-text-muted">What the room does shows on the stage window.</p>

      {cheers && (
        <div className="mt-2 border-b border-theme-border-subtle pb-2">
          <Switch
            checked={cheers.on}
            onChange={cheers.onChange}
            label="Cheers from phones"
            description="While somebody sings, guests tap a cheer and it floats up the stage window"
            testId="show-cheers-switch"
          />
          {cheers.on && !cheers.reachable && (
            <p className="text-sm text-theme-text-muted">
              Guests cheer from the page they sign up on: open sign-up by phone for them to reach
              it.
            </p>
          )}
          {cheers.on && cheers.reachable && cheers.singer && (
            <p data-testid="show-cheers-count" className="text-sm text-theme-text">
              <span className="font-semibold tabular-nums">{cheers.count}</span>{' '}
              {cheers.count === 1 ? 'cheer' : 'cheers'} for {cheers.singer}
            </p>
          )}
        </div>
      )}

      <div className="mt-2">
        <Switch
          checked={settings.on}
          onChange={(on) => void setOn(on)}
          disabled={asking}
          label="Applause meter"
          description="After each song the stage window asks the room to make some noise and measures it with this computer’s microphone"
          testId="show-applause-switch"
        />
        {trouble && (
          <p role="alert" className="text-sm text-theme-danger">
            {trouble}
          </p>
        )}
        {settings.on && (
          <div className="mt-1 flex flex-col gap-2">
            {!applause.stageOpen && !phase && (
              <p className="text-sm text-theme-text-muted">
                The meter shows on the stage window, and none is open.
              </p>
            )}
            {phase?.kind === 'listening' && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <p
                  role="status"
                  data-testid="show-applause-status"
                  className="min-w-0 flex-1 text-sm text-theme-text"
                >
                  Listening to the room for{' '}
                  <span className="font-semibold">{billedName(phase.entry)}</span>
                </p>
                <Button
                  variant="secondary"
                  className="min-h-[44px] shrink-0"
                  onClick={applause.onStop}
                >
                  Stop listening
                </Button>
              </div>
            )}
            {phase?.kind === 'verdict' && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <p
                  role="status"
                  data-testid="show-applause-status"
                  className="min-w-0 flex-1 text-sm text-theme-text"
                >
                  <span className="font-semibold">{billedName(phase.entry)}</span>:{' '}
                  <span className="font-semibold tabular-nums">{phase.score}</span>.{' '}
                  {verdictOf(phase.score)}
                  {phase.record ? ', the loudest of the night' : ''}
                </p>
                <Button
                  variant="secondary"
                  className="min-h-[44px] shrink-0"
                  onClick={applause.onStop}
                >
                  Take the score down
                </Button>
              </div>
            )}

            <div className="flex flex-col items-start gap-2">
              <Button
                variant="secondary"
                className="min-h-[44px]"
                disabled={asking || measuring || heard !== null}
                onClick={() => void test()}
              >
                Test the microphone
              </Button>
              <div className="w-full">
                <p className="flex items-baseline justify-between gap-2 text-sm text-theme-text">
                  <span className="font-semibold">Microphone sensitivity</span>
                  <span className="tabular-nums text-theme-text-muted">
                    {sensitivityText(settings.sensitivity)}
                  </span>
                </p>
                <Slider
                  label="Microphone sensitivity"
                  min={SENSITIVITY_MIN}
                  max={SENSITIVITY_MAX}
                  step={SENSITIVITY_STEP}
                  value={settings.sensitivity}
                  valueText={sensitivityText}
                  testId="show-applause-sensitivity"
                  onChange={(value) =>
                    onChange({ ...settings, sensitivity: cleanSensitivity(value) })
                  }
                />
              </div>
            </div>

            {heard !== null && (
              <div className="flex flex-col gap-1">
                <div
                  role="meter"
                  aria-label="What the microphone hears"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(heard * 100)}
                  data-testid="show-applause-test"
                  className="flex h-4 items-stretch gap-px"
                >
                  {Array.from({ length: METER_BLOCKS }, (_, index) => (
                    <span
                      key={index}
                      className={cn(
                        'flex-1',
                        index < lit ? 'bg-theme-accent' : 'bg-theme-surface-raised'
                      )}
                    />
                  ))}
                </div>
                <p className="text-sm text-theme-text-muted">
                  Cheer as loudly as the room does: the bar should reach about three quarters. Move
                  the sensitivity until it does.
                </p>
              </div>
            )}
            <p className="text-xs text-theme-text-muted">
              The microphone is on only while the room is measured. Nothing is recorded or sent.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
