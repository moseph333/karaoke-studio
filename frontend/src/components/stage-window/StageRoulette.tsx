/**
 * The stage window's roulette card: the singer who is up, and the wheel that tells the room
 * their song (`utils/showRoulette`). The host screen sends the rows, starts each spin and
 * says when the wheel has stopped; this card only draws that.
 */

import React from 'react';
import { rouletteSongLine, type RouletteSong } from '../../utils/showRoulette';
import { RouletteReel } from '../show-roulette/RouletteReel';

export interface StageRouletteProps {
  /** The night's name. */
  title: string;
  singer: string;
  reel: RouletteSong[];
  spin: number;
  landed: boolean;
}

export const StageRoulette: React.FC<StageRouletteProps> = ({
  title,
  singer,
  reel,
  spin,
  landed,
}) => {
  const song = reel[reel.length - 1];
  return (
    <div
      className="flex h-full flex-col items-center justify-center gap-6 px-10 text-center"
      data-testid="stage-roulette"
    >
      <p className="text-xl font-semibold text-theme-text-muted sm:text-2xl">
        {title} · Karaoke roulette
      </p>
      <h1 className="ks-display text-balance text-[72px] font-black text-theme-text sm:text-[144px]">
        {singer}
      </h1>
      <RouletteReel
        rows={reel}
        spin={spin}
        landed={landed}
        className="w-full max-w-5xl text-3xl sm:text-5xl"
      />
      <p role="status" className="sr-only">
        {landed && song ? `${singer} sings ${rouletteSongLine(song)}` : 'The wheel is spinning'}
      </p>
    </div>
  );
};
