/**
 * The applause meter on the stage window: a song has just ended, and the room is asked to
 * make some noise for its singer. A row of blocks lights up as far as the room is loud (the
 * host screen measures it and sends the level, `utils/showApplause`), with one block left
 * standing at the loudest it has been. The seconds left count down beside it, to the moment
 * the host screen stops listening (`until`, read off the one clock both windows share).
 *
 * Then the result takes the meter's place: the score out of 100, a few words for it, and
 * whether it is the loudest of the night. The blocks stay lit as far as the score.
 *
 * Yellow is what is lit, as everywhere in the app; nothing here moves but the blocks.
 */

import React, { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import type { StageApplauseResult, StageBilling } from '../../utils/stageLink';
import { METER_BLOCKS, litBlocks } from '../../utils/showApplause';
import { cn } from '../../utils/cn';

export interface StageApplauseHandle {
  /** What the meter shows now, 0 to 1. */
  level: (level: number) => void;
}

export interface ApplauseCardProps {
  title: string;
  now: StageBilling;
  /** When the listening ends, on the host's clock. */
  until: number;
  /** The night's loudest so far: the score to beat. */
  best?: number;
  result?: StageApplauseResult;
}

const TICK_MS = 200;
const secondsLeft = (until: number): number => Math.max(0, Math.ceil((until - Date.now()) / 1000));

export const ApplauseCard = forwardRef<StageApplauseHandle, ApplauseCardProps>(
  function ApplauseCard({ title, now, until, best, result }, ref) {
    const [level, setLevel] = useState(0);
    const [peak, setPeak] = useState(0);
    const [left, setLeft] = useState(() => secondsLeft(until));

    useImperativeHandle(
      ref,
      () => ({
        level: (value) => {
          const next = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
          setLevel(next);
          setPeak((before) => Math.max(before, next));
        },
      }),
      []
    );

    useEffect(() => {
      const tick = () => setLeft(secondsLeft(until));
      tick();
      const timer = setInterval(tick, TICK_MS);
      return () => clearInterval(timer);
    }, [until]);

    const lit = result ? litBlocks(result.score / 100) : litBlocks(level);
    // The block left standing at the loudest moment, while the room is still at it
    const held = result ? -1 : litBlocks(peak) - 1;

    return (
      <div
        data-testid="stage-applause"
        className="flex h-full flex-col items-center justify-center gap-[3vh] px-10 text-center"
      >
        <p className="text-xl font-semibold text-theme-text-muted sm:text-2xl">
          {title} · {result ? 'The room has spoken' : 'Make some noise for'}
        </p>
        <h1 className="ks-display text-balance text-[72px] font-black text-theme-text sm:text-[144px]">
          {now.singer}
        </h1>

        <div
          data-testid="stage-meter"
          data-lit={lit}
          className="flex h-[12vh] w-[86vw] max-w-full items-stretch gap-[0.6vw]"
        >
          {Array.from({ length: METER_BLOCKS }, (_, index) => (
            <span
              key={index}
              className={cn(
                'flex-1',
                index < lit
                  ? 'bg-theme-accent'
                  : index === held
                    ? 'bg-theme-text'
                    : 'bg-theme-surface-raised'
              )}
            />
          ))}
        </div>

        {result ? (
          <>
            <p
              data-testid="stage-applause-score"
              className="ks-display text-[120px] font-black tabular-nums leading-none text-theme-accent sm:text-[22vh]"
            >
              {result.score}
            </p>
            <p
              data-testid="stage-applause-verdict"
              className="ks-display text-[40px] font-black text-theme-text sm:text-[8vh]"
            >
              {result.verdict}
            </p>
            {result.record ? (
              <p className="text-3xl font-semibold text-theme-accent sm:text-5xl">
                Loudest of the night
              </p>
            ) : (
              best !== undefined && (
                <p className="text-2xl text-theme-text-muted sm:text-4xl">
                  Loudest tonight: {best}
                </p>
              )
            )}
          </>
        ) : (
          <>
            <p
              data-testid="stage-applause-left"
              className="ks-display text-[96px] font-black tabular-nums leading-none text-theme-accent sm:text-[18vh]"
            >
              {left}
            </p>
            {best !== undefined && (
              <p className="text-2xl text-theme-text-muted sm:text-4xl">To beat: {best}</p>
            )}
          </>
        )}
      </div>
    );
  }
);
