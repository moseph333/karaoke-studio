/**
 * The roulette's wheel: songs running past a marked row until the wheel stops on one
 * (`utils/showRoulette`). The stage window draws it for the room and the host screen draws
 * it small, from the same rows, so both stop on the same song.
 *
 * It keeps no time of its own. `spin` restarts it, and `landed` (which the host screen
 * decides) is what lights the song: until then the last row is only one more row going by.
 * The marked row is the middle one of three, pointed at from both sides; the pointers light
 * with the song. The rows are sized in em, so the caller sets the wheel's size with a text
 * size.
 *
 * The rows are hidden from assistive technology: what the wheel shows is said in words
 * beside it, once, when it stops. Where motion is reduced nothing runs past: the rows stay
 * out of sight until the wheel has stopped.
 */

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../utils/cn';
import { SPIN_MS, rouletteSongLine, type RouletteSong } from '../../utils/showRoulette';

/** A row's height, in em. Three rows show: the one before, the marked one, the one after. */
const ROW_EM = 1.5;

export interface RouletteReelProps {
  /** What the wheel passes, top to bottom; the last row is the song it stops on. */
  rows: RouletteSong[];
  /** Tells one spin from the next: a new one starts the wheel again. */
  spin: number;
  landed: boolean;
  className?: string;
}

export const RouletteReel: React.FC<RouletteReelProps> = ({ rows, spin, landed, className }) => {
  const end = `${-(rows.length - 1) * ROW_EM}em`;
  const style = landed
    ? { transform: `translateY(${end})` }
    : ({ '--reel-end': end, animationDuration: `${SPIN_MS}ms` } as React.CSSProperties);
  const row = 'h-[1.5em] truncate px-[1.5em] leading-[1.5em]';
  // Once the wheel has stopped, the rows beside the song step back
  const passing = landed ? 'text-theme-text-muted' : 'text-theme-text';
  const mark = cn(
    'absolute top-[1.5em] flex h-[1.5em] items-center',
    landed ? 'text-theme-accent' : 'text-theme-text-muted'
  );
  return (
    <div
      data-testid="roulette-reel"
      data-landed={landed || undefined}
      aria-hidden="true"
      className={cn('relative h-[4.5em] overflow-hidden text-center', className)}
    >
      <span className={cn(mark, 'left-0')}>
        <ChevronRight className="h-[1em] w-[1em]" />
      </span>
      <span className={cn(mark, 'right-0')}>
        <ChevronLeft className="h-[1em] w-[1em]" />
      </span>
      <ul
        key={spin}
        className={cn('pt-[1.5em]', !landed && 'animate-reel-spin motion-reduce:invisible')}
        style={style}
      >
        {rows.map((song, index) => {
          const stoppedOn = landed && index === rows.length - 1;
          return (
            <li
              key={index}
              data-stopped-on={stoppedOn || undefined}
              className={cn(row, stoppedOn ? 'font-semibold text-theme-accent' : passing)}
            >
              {rouletteSongLine(song)}
            </li>
          );
        })}
        {/* The wheel goes on past the song it stops on: the row under it is not empty */}
        {rows.length > 1 && <li className={cn(row, passing)}>{rouletteSongLine(rows[0])}</li>}
      </ul>
    </div>
  );
};
