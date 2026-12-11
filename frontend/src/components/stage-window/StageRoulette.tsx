/**
 * The stage window's roulette card: the singer who is up, and the wheel that tells the room
 * their song (`utils/showRoulette`). The host screen sends the rows, starts each spin and
 * says when the wheel has stopped; this card only draws that.
 */

import React from 'react';
import { rouletteSongLine, type RouletteSong } from '../../utils/showRoulette';
import { RouletteReel } from '../show-roulette/RouletteReel';
import { cn } from '../../utils/cn';
import { card, cardLabel, cardName, nameFit } from './cardType';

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
    <div className={card} data-testid="stage-roulette">
      <p className={cn(cardLabel, 'max-w-full truncate')}>{title} · Karaoke roulette</p>
      <h1 className={cardName} style={nameFit(singer)}>
        {singer}
      </h1>
      <RouletteReel
        rows={reel}
        spin={spin}
        landed={landed}
        className="w-full max-w-[calc(140*var(--u))] text-[length:calc(5*var(--u))]"
      />
      <p role="status" className="sr-only">
        {landed && song ? `${singer} sings ${rouletteSongLine(song)}` : 'The wheel is spinning'}
      </p>
    </div>
  );
};
